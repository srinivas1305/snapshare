"""Tests covering health, JWT/bcrypt auth, occasions, branding, QR, and collaborators."""

import io

import bcrypt
from PIL import Image

from app.core.config import Settings
from app.core.database import build_engine
from app.core.security import generate_id
from app.models.db_models import User
from tests.conftest import make_test_image_bytes, register_and_auth_headers


def test_health_endpoint(client) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"
    assert body["storage"] == "local"


def test_neon_pooler_engine_config() -> None:
    settings = Settings(
        database_url="postgresql://neondb_owner:pass@ep-cool-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require"
    )
    assert settings.normalized_database_url.startswith("postgresql+psycopg://")
    pg_engine = build_engine(settings.normalized_database_url)
    assert pg_engine.dialect.name == "postgresql"
    pg_engine.dispose()


def test_auth_lifecycle_and_legacy_2a_bcrypt_compat(client, db_session_factory) -> None:
    # Seed a legacy NextAuth ($2a$) user directly in DB
    legacy_hash = bcrypt.hashpw(b"legacyPass99", bcrypt.gensalt(prefix=b"2a", rounds=10)).decode()
    with db_session_factory() as db:
        db.add(
            User(
                id=generate_id(),
                email="legacy@studio.dev",
                name="Legacy User",
                passwordHash=legacy_hash,
            )
        )
        db.commit()

    # Legacy user logs in seamlessly with Python API
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "LEGACY@STUDIO.DEV", "password": "legacyPass99"},
    )
    assert login_resp.status_code == 200
    tokens = login_resp.json()
    assert tokens["user"]["email"] == "legacy@studio.dev"

    # Access token cannot be used on /refresh
    bad_refresh = client.post(
        "/api/v1/auth/refresh",
        json={"refreshToken": tokens["accessToken"]},
    )
    assert bad_refresh.status_code == 401

    # Valid refresh token mints new token pair
    ok_refresh = client.post(
        "/api/v1/auth/refresh",
        json={"refreshToken": tokens["refreshToken"]},
    )
    assert ok_refresh.status_code == 200
    new_access = ok_refresh.json()["accessToken"]

    me_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_access}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "legacy@studio.dev"

    # Duplicate register fails with 409
    dup_resp = client.post(
        "/api/v1/auth/register",
        json={"name": "Dup", "email": "legacy@studio.dev", "password": "password123"},
    )
    assert dup_resp.status_code == 409


def test_occasions_branding_logo_qr_and_collaborators(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Owner", "owner@snap.io")

    # Create occasion
    create_resp = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Meera & Rohan Wedding",
            "description": "Sangeet & Reception",
            "date": "2026-12-10T18:00:00Z",
            "brandName": "Atelier Frame",
            "accentColor": "#8b5cf6",
            "slideshowEnabled": True,
            "slideshowInterval": 6,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    occ = create_resp.json()
    occ_id = occ["id"]
    assert occ["brandName"] == "Atelier Frame"
    assert occ["accentColor"] == "#8b5cf6"
    assert occ["isOwner"] is True

    # Invalid color validation fails
    bad_color = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={"accentColor": "red"},
    )
    assert bad_color.status_code == 422

    # Upload oversize non-square logo -> resized to <=256px PNG and served cleanly
    logo_bytes = make_test_image_bytes(width=640, height=320, fmt="PNG", color=(20, 30, 40, 255))
    logo_resp = client.post(
        f"/api/v1/occasions/{occ_id}/logo",
        headers=owner_headers,
        files={"file": ("studio.png", logo_bytes, "image/png")},
    )
    assert logo_resp.status_code == 200
    logo_url = logo_resp.json()["logoUrl"]
    assert logo_url.startswith("/api/v1/logos/")

    served_logo = client.get(logo_url)
    assert served_logo.status_code == 200
    assert served_logo.headers["content-type"] == "image/png"
    with Image.open(io.BytesIO(served_logo.content)) as out_logo:
        assert out_logo.size == (256, 128)

    # QR code JSON & PNG modes
    qr_json = client.get(f"/api/v1/occasions/{occ_id}/qr", headers=owner_headers)
    assert qr_json.status_code == 200
    assert qr_json.json()["qrDataUrl"].startswith("data:image/png;base64,")

    qr_png = client.get(f"/api/v1/occasions/{occ_id}/qr?format=png", headers=owner_headers)
    assert qr_png.status_code == 200
    assert qr_png.headers["content-type"] == "image/png"

    # Invite second photographer BEFORE they register
    invite_resp = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "second@shooter.io", "role": "EDITOR"},
    )
    assert invite_resp.status_code == 201
    collab_id = invite_resp.json()["id"]
    assert invite_resp.json()["status"] == "PENDING"

    # Invitee registers -> pending invitation automatically links and appears in /collaborations
    editor_headers, _ = register_and_auth_headers(client, "Second Shooter", "second@shooter.io")
    invites = client.get("/api/v1/collaborations", headers=editor_headers)
    assert invites.status_code == 200
    assert len(invites.json()) == 1
    assert invites.json()[0]["id"] == collab_id

    # Before accepting, editor gets 403 on occasion
    assert client.get(f"/api/v1/occasions/{occ_id}", headers=editor_headers).status_code == 403

    # Accept invitation
    accept = client.patch(
        f"/api/v1/collaborations/{collab_id}",
        headers=editor_headers,
        json={"action": "accept"},
    )
    assert accept.status_code == 200
    assert accept.json()["status"] == "ACCEPTED"

    # Accepted editor can read occasion but cannot mutate owner-only settings or delete
    editor_occ = client.get(f"/api/v1/occasions/{occ_id}", headers=editor_headers)
    assert editor_occ.status_code == 200
    assert editor_occ.json()["role"] == "EDITOR"
    assert editor_occ.json()["isOwner"] is False

    forbidden_patch = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=editor_headers,
        json={"brandName": "Hijacked Studio"},
    )
    assert forbidden_patch.status_code == 403
    assert client.delete(f"/api/v1/occasions/{occ_id}", headers=editor_headers).status_code == 403

    # Owner deletes logo & deletes occasion cleanly
    assert (
        client.delete(f"/api/v1/occasions/{occ_id}/logo", headers=owner_headers).status_code == 200
    )
    assert client.delete(f"/api/v1/occasions/{occ_id}", headers=owner_headers).status_code == 200
    assert client.get(f"/api/v1/occasions/{occ_id}", headers=owner_headers).status_code == 404
