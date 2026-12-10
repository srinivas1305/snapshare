"""Tests covering health, JWT/bcrypt auth, occasions, branding, QR, and collaborators."""

import io
from datetime import UTC, datetime, timedelta

import bcrypt
from PIL import Image

from app.core.config import Settings
from app.core.database import build_engine
from app.core.security import generate_id
from app.models.db_models import User
from tests.conftest import make_facenet_vector, make_test_image_bytes, register_and_auth_headers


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


def test_qr_resolves_trusted_frontend_origin_over_localhost_default(client, monkeypatch) -> None:
    from app.core.config import get_settings

    headers, _ = register_and_auth_headers(client, "QR Studio", "qr@snap.io")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "QR Event", "date": "2026-12-25T18:00:00Z"},
    ).json()
    occ_id, code = occ["id"], occ["accessCode"]

    monkeypatch.setenv("APP_BASE_URL", "http://localhost:3000")
    monkeypatch.setenv("CORS_ORIGINS", "https://snapshare-v2-web.vercel.app,http://localhost:5173")
    monkeypatch.setenv("CORS_ORIGIN_REGEX", r"^https://.*\.vercel\.app$")
    get_settings.cache_clear()
    try:
        # Allowed Vercel origin via Origin / baseUrl wins over localhost:3000 default
        qr_from_vercel = client.get(
            f"/api/v1/occasions/{occ_id}/qr",
            headers={**headers, "Origin": "https://preview-snap.vercel.app"},
        )
        assert qr_from_vercel.status_code == 200
        assert (
            qr_from_vercel.json()["guestUrl"] == f"https://preview-snap.vercel.app/gallery/{code}"
        )

        # Spoofed/untrusted origin is ignored and falls back to configured production CORS origin
        qr_spoofed = client.get(
            f"/api/v1/occasions/{occ_id}/qr?baseUrl=https://evil.example",
            headers={**headers, "Origin": "https://evil.example"},
        )
        assert qr_spoofed.status_code == 200
        assert (
            qr_spoofed.json()["guestUrl"] == f"https://snapshare-v2-web.vercel.app/gallery/{code}"
        )
    finally:
        get_settings.cache_clear()


def test_occasion_duration_expiry_lifecycle(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Expiry Studio", "expiry@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Second Shooter", "collab@snap.io")

    # Occasion started 1 day ago with 4-day validity -> expires 3 days from now
    occ_date = (datetime.now(UTC) - timedelta(days=1)).replace(microsecond=0)
    create_resp = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Diwali Reception",
            "date": occ_date.isoformat(),
            "durationDays": 4,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    occ = create_resp.json()
    occ_id = occ["id"]
    code = occ["accessCode"]
    assert occ["durationDays"] == 4
    assert occ["isExpired"] is False
    expected_exp = (occ_date + timedelta(days=4)).isoformat().replace("+00:00", "Z")
    assert occ["expiresAt"] == expected_exp

    # Invite editor
    inv = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "collab@snap.io", "role": "EDITOR"},
    ).json()
    assert (
        client.patch(
            f"/api/v1/collaborations/{inv['id']}",
            headers=editor_headers,
            json={"action": "accept"},
        ).status_code
        == 200
    )

    # Upload photo and save face descriptor while active
    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=owner_headers,
        files=[("files", ("crowd.jpg", make_test_image_bytes(400, 300), "image/jpeg"))],
    )
    assert up.status_code == 201
    photo_id = up.json()["uploaded"][0]["id"]
    studio_token = up.json()["mediaToken"]

    vec = make_facenet_vector(seed=7)
    assert (
        client.post(
            f"/api/v1/photos/{photo_id}/faces",
            headers=owner_headers,
            json={"faces": [{"descriptor": vec, "x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2}]},
        ).status_code
        == 200
    )

    # Guest can fetch gallery, face-match, serve photo, and create a delivery pack while active
    pub = client.get(f"/api/v1/gallery/{code}")
    assert pub.status_code == 200
    assert pub.json()["durationDays"] == 4
    assert pub.json()["expiresAt"] == expected_exp

    match_resp = client.post(
        "/api/v1/face/match",
        json={"accessCode": code, "descriptor": vec, "sensitivity": "balanced"},
    )
    assert match_resp.status_code == 200
    match_token = match_resp.json()["matchToken"]

    assert client.get(f"/api/v1/photos/{photo_id}/serve?token={match_token}").status_code == 200
    deliver_resp = client.post(
        f"/api/v1/gallery/{code}/deliver",
        json={
            "channel": "WHATSAPP",
            "recipientPhone": "+919999999999",
            "photoIds": [photo_id],
            "token": match_token,
        },
    )
    assert deliver_resp.status_code == 201
    delivery_id = deliver_resp.json()["deliveryId"]

    # Collaborator (EDITOR) cannot alter occasion expiry duration
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}",
            headers=editor_headers,
            json={"durationDays": 30},
        ).status_code
        == 403
    )

    # Move date 5 days back keeping 4-day duration -> expired 1 day ago (counted from event date)
    expired_date = (datetime.now(UTC) - timedelta(days=5)).replace(microsecond=0)
    patch_expired = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={"date": expired_date.isoformat()},
    )
    assert patch_expired.status_code == 200
    assert patch_expired.json()["isExpired"] is True

    # Owner still sees expired occasion and can view/download catalog photos
    assert client.get(f"/api/v1/occasions/{occ_id}", headers=owner_headers).status_code == 200
    assert client.get(f"/api/v1/photos/{photo_id}/serve?token={studio_token}").status_code == 200
    assert (
        client.post(
            f"/api/v1/gallery/{code}/download",
            headers=owner_headers,
            json={"photoIds": [photo_id]},
        ).status_code
        == 200
    )

    # Public guest endpoints enforce 410 Gone after expiry (including cached matchToken)
    assert client.get(f"/api/v1/gallery/{code}").status_code == 410
    assert (
        client.post(
            "/api/v1/face/match",
            json={"accessCode": code, "descriptor": vec, "sensitivity": "balanced"},
        ).status_code
        == 410
    )
    assert (
        client.post(
            "/api/v1/face/match-image",
            data={"accessCode": code, "sensitivity": "balanced"},
            files={"file": ("selfie.jpg", make_test_image_bytes(200, 200), "image/jpeg")},
        ).status_code
        == 410
    )
    assert (
        client.post(
            f"/api/v1/gallery/{code}/download",
            json={"photoIds": [photo_id], "token": match_token},
        ).status_code
        == 410
    )
    assert (
        client.post(
            f"/api/v1/gallery/{code}/deliver",
            json={
                "channel": "WHATSAPP",
                "recipientPhone": "+919999999999",
                "photoIds": [photo_id],
                "token": match_token,
            },
        ).status_code
        == 410
    )
    assert client.get(f"/api/v1/delivery/{delivery_id}").status_code == 410
    assert (
        client.post(
            f"/api/v1/gallery/{code}/events",
            json={"eventType": "GALLERY_VIEW"},
        ).status_code
        == 410
    )
    assert client.get(f"/api/v1/photos/{photo_id}/serve?token={match_token}").status_code == 410

    # Owner extends duration to 10 days -> gallery reopens cleanly
    extended = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={"durationDays": 10},
    )
    assert extended.status_code == 200
    assert extended.json()["durationDays"] == 10
    assert extended.json()["isExpired"] is False
    assert client.get(f"/api/v1/gallery/{code}").status_code == 200
    assert client.get(f"/api/v1/delivery/{delivery_id}").status_code == 200
    assert client.get(f"/api/v1/photos/{photo_id}/serve?token={match_token}").status_code == 200

    # Owner clears expiry completely (null)
    no_exp = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={"durationDays": None},
    )
    assert no_exp.status_code == 200
    assert no_exp.json()["durationDays"] is None
    assert no_exp.json()["expiresAt"] is None
    assert no_exp.json()["isExpired"] is False


def test_venue_location_suggestions_google_and_osm_maps_links(client, monkeypatch) -> None:
    from app.core.config import get_settings
    from app.domains.occasions.locations import clear_location_cache

    clear_location_cache()
    owner_headers, _ = register_and_auth_headers(client, "Venue Host", "venue@snap.io")
    editor_headers, _ = register_and_auth_headers(client, "Venue Editor", "vedit@snap.io")

    # Unauthenticated calls cannot query location proxy
    assert client.get("/api/v1/locations/suggest", params={"q": "Taj"}).status_code == 401

    class FakeHttpResponse:
        def __init__(self, payload: dict) -> None:
            self.status_code = 200
            self._payload = payload

        def json(self) -> dict:
            return self._payload

    def fake_osm_get(url: str, **kwargs):
        assert "photon.komoot.io" in url
        return FakeHttpResponse(
            {
                "features": [
                    {
                        "geometry": {"coordinates": [78.4675, 17.3313]},
                        "properties": {
                            "name": "Taj Falaknuma Palace",
                            "street": "Engine Bowli",
                            "city": "Hyderabad",
                            "state": "Telangana",
                            "country": "India",
                        },
                    }
                ]
            }
        )

    monkeypatch.setattr("app.domains.occasions.locations.httpx.get", fake_osm_get)
    osm_res = client.get(
        "/api/v1/locations/suggest",
        params={"q": "Taj Falaknuma"},
        headers=owner_headers,
    )
    assert osm_res.status_code == 200
    items = osm_res.json()["suggestions"]
    assert len(items) == 1
    assert items[0]["name"] == "Taj Falaknuma Palace"
    assert items[0]["source"] == "openstreetmap"
    assert (
        items[0]["mapsUrl"] == "https://www.google.com/maps/search/?api=1&query=17.331300,78.467500"
    )

    # Google Places mode when GOOGLE_MAPS_API_KEY is configured
    clear_location_cache()
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test_google_maps_key")
    get_settings.cache_clear()

    def fake_google_get(url: str, **kwargs):
        assert "maps.googleapis.com" in url
        assert kwargs["params"]["key"] == "test_google_maps_key"
        return FakeHttpResponse(
            {
                "results": [
                    {
                        "name": "Taj Falaknuma Palace",
                        "formatted_address": "Engine Bowli, Falaknuma, Hyderabad",
                        "place_id": "ChIJ_test_place_123",
                        "geometry": {"location": {"lat": 17.3313, "lng": 78.4675}},
                    }
                ]
            }
        )

    monkeypatch.setattr("app.domains.occasions.locations.httpx.get", fake_google_get)
    try:
        google_res = client.get(
            "/api/v1/locations/suggest",
            params={"q": "Taj Falaknuma"},
            headers=owner_headers,
        )
        assert google_res.status_code == 200
        g_items = google_res.json()["suggestions"]
        assert g_items[0]["source"] == "google_places"
        assert g_items[0]["placeId"] == "ChIJ_test_place_123"
        assert "query_place_id=ChIJ_test_place_123" in g_items[0]["mapsUrl"]
    finally:
        get_settings.cache_clear()
        clear_location_cache()

    # Creating an occasion with picked venue exposes venueMapUrl across studio, guest & invite APIs
    created = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={
            "name": "Falaknuma Reception",
            "date": "2026-12-20T18:30:00Z",
            "venueName": "Taj Falaknuma Palace",
            "venueAddress": "Engine Bowli, Falaknuma, Hyderabad",
            "venueLat": 17.3313,
            "venueLng": 78.4675,
            "venuePlaceId": "ChIJ_test_place_123",
        },
    )
    assert created.status_code == 201, created.text
    occ = created.json()
    occ_id = occ["id"]
    assert occ["venueName"] == "Taj Falaknuma Palace"
    assert "google.com/maps/search/" in (occ["venueMapUrl"] or "")
    assert "query_place_id=ChIJ_test_place_123" in (occ["venueMapUrl"] or "")

    guest_gallery = client.get(f"/api/v1/gallery/{occ['accessCode']}").json()
    assert guest_gallery["venueName"] == "Taj Falaknuma Palace"
    assert guest_gallery["venueMapUrl"] == occ["venueMapUrl"]

    invite_preview = client.get(f"/api/v1/groups/invite/{occ['groupInviteCode']}").json()
    assert invite_preview["venueName"] == "Taj Falaknuma Palace"
    assert invite_preview["venueMapUrl"] == occ["venueMapUrl"]

    # Collaborator cannot alter venue; owner can switch to text-only venue cleanly
    collab = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "vedit@snap.io", "role": "EDITOR"},
    ).json()
    client.patch(
        f"/api/v1/collaborations/{collab['id']}",
        headers=editor_headers,
        json={"action": "accept"},
    )
    assert (
        client.patch(
            f"/api/v1/occasions/{occ_id}",
            headers=editor_headers,
            json={"venueName": "Tampered Hall"},
        ).status_code
        == 403
    )

    updated = client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=owner_headers,
        json={
            "venueName": "Banjara Lawn",
            "venueAddress": "Road No 12, Hyderabad",
            "venueLat": None,
            "venueLng": None,
            "venuePlaceId": None,
        },
    ).json()
    assert updated["venueName"] == "Banjara Lawn"
    assert (
        updated["venueMapUrl"]
        == "https://www.google.com/maps/search/?api=1&query=Banjara+Lawn%2C+Road+No+12%2C+Hyderabad"
    )
