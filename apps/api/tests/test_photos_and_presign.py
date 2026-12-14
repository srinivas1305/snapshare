"""Tests for direct bulk uploads, presigned R2 workflow, and single/bulk deletion."""

import io
from unittest.mock import MagicMock

import pillow_heif
from PIL import Image

from app.core.config import get_settings
from app.core.storage import storage
from tests.conftest import make_test_image_bytes, register_and_auth_headers


def test_bulk_direct_upload_no_face_gate_and_deletes(client) -> None:
    headers, _ = register_and_auth_headers(client)
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "Corporate Gala", "date": "2026-11-28T19:00:00Z"},
    ).json()
    occ_id = occ["id"]

    # Upload 3 valid images (e.g., decor/landscape without faces) + 1 invalid text file
    img1 = make_test_image_bytes(1000, 800, "JPEG", (180, 90, 50))
    img2 = make_test_image_bytes(600, 900, "JPEG", (40, 120, 200))
    img3 = make_test_image_bytes(500, 500, "PNG", (220, 220, 220, 255))

    upload_resp = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=headers,
        files=[
            ("files", ("decor.jpg", img1, "image/jpeg")),
            ("files", ("stage.jpg", img2, "image/jpeg")),
            ("files", ("cake.png", img3, "image/png")),
            ("files", ("notes.txt", b"not an image", "text/plain")),
        ],
    )
    assert upload_resp.status_code == 201, upload_resp.text
    body = upload_resp.json()
    assert len(body["uploaded"]) == 3
    assert len(body["errors"]) == 1
    assert body["errors"][0]["fileName"] == "notes.txt"
    assert all(item["faceProcessed"] is False for item in body["uploaded"])
    assert body["uploaded"][0]["width"] == 1000
    assert body["uploaded"][0]["height"] == 800

    # Verify list endpoint counts & thumbnail serving
    list_resp = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=headers)
    assert list_resp.status_code == 200
    listed = list_resp.json()
    assert listed["total"] == 3
    assert listed["unindexedCount"] == 3

    first_id = body["uploaded"][0]["id"]
    thumb_resp = client.get(f"/api/v1/photos/{first_id}/serve?type=thumb", headers=headers)
    assert thumb_resp.status_code == 200

    # Single photo delete
    del_single = client.delete(f"/api/v1/photos/{first_id}", headers=headers)
    assert del_single.status_code == 200
    assert client.get(f"/api/v1/photos/{first_id}/serve", headers=headers).status_code == 404

    # Bulk delete remaining 2 photos
    remaining_ids = [p["id"] for p in body["uploaded"][1:]]
    bulk_del = client.post(
        "/api/v1/photos/bulk-delete",
        headers=headers,
        json={"photoIds": remaining_ids},
    )
    assert bulk_del.status_code == 200
    assert bulk_del.json()["deletedCount"] == 2

    final_list = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=headers).json()
    assert final_list["total"] == 0


def test_heic_display_transcoding_and_original_preservation(client) -> None:
    pillow_heif.register_heif_opener()
    headers, _ = register_and_auth_headers(client, email="heic@snap.io")
    occ_id = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "HEIC Test", "date": "2026-12-20T18:00:00Z"},
    ).json()["id"]

    buf = io.BytesIO()
    Image.new("RGB", (640, 480), color=(210, 100, 60)).save(buf, format="HEIF")
    heic_bytes = buf.getvalue()

    upload = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=headers,
        files=[("files", ("IMG_4898.heic", heic_bytes, "image/heic"))],
    )
    assert upload.status_code == 201, upload.text
    photo_id = upload.json()["uploaded"][0]["id"]

    display_resp = client.get(f"/api/v1/photos/{photo_id}/serve?type=display", headers=headers)
    assert display_resp.status_code == 200
    assert display_resp.headers["content-type"].startswith("image/jpeg")
    with Image.open(io.BytesIO(display_resp.content)) as rendered:
        assert rendered.format == "JPEG"
        assert rendered.size == (640, 480)

    orig_resp = client.get(f"/api/v1/photos/{photo_id}/serve", headers=headers)
    assert orig_resp.status_code == 200
    assert orig_resp.content == heic_bytes


def test_presigned_r2_upload_flow(client, monkeypatch) -> None:
    headers, _ = register_and_auth_headers(client, email="r2studio@snap.io")
    occ_id = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "R2 Shoot", "date": "2026-12-01T10:00:00Z"},
    ).json()["id"]

    # Local storage mode clearly signals presign requires S3/R2
    unconfigured = client.post(
        f"/api/v1/occasions/{occ_id}/uploads/presign",
        headers=headers,
        json={"files": [{"fileName": "a.jpg", "contentType": "image/jpeg", "fileSize": 1024}]},
    )
    assert unconfigured.status_code == 501

    # Simulate R2 configuration with a mock boto3 S3 client
    monkeypatch.setenv("S3_BUCKET_NAME", "snapshare-r2-test")
    monkeypatch.setenv("S3_ACCESS_KEY_ID", "test-key")
    monkeypatch.setenv("S3_SECRET_ACCESS_KEY", "test-secret")
    monkeypatch.setenv("S3_ENDPOINT", "https://r2.example.invalid")
    get_settings.cache_clear()

    img_bytes = make_test_image_bytes(1200, 900, "JPEG", (10, 140, 90))
    mock_s3 = MagicMock()
    mock_s3.generate_presigned_url.return_value = "https://r2.example.invalid/presigned-put"
    mock_s3.get_object.return_value = {"Body": io.BytesIO(img_bytes)}
    storage._s3_client = mock_s3

    presign_resp = client.post(
        f"/api/v1/occasions/{occ_id}/uploads/presign",
        headers=headers,
        json={
            "files": [
                {"fileName": "hero.jpg", "contentType": "image/jpeg", "fileSize": len(img_bytes)}
            ]
        },
    )
    assert presign_resp.status_code == 200, presign_resp.text
    target = presign_resp.json()["targets"][0]
    assert target["key"].startswith("originals/")
    assert target["uploadUrl"] == "https://r2.example.invalid/presigned-put"

    complete_resp = client.post(
        f"/api/v1/occasions/{occ_id}/uploads/complete",
        headers=headers,
        json={
            "items": [{"key": target["key"], "fileName": "hero.jpg", "contentType": "image/jpeg"}]
        },
    )
    assert complete_resp.status_code == 201, complete_resp.text
    photo = complete_resp.json()["uploaded"][0]
    assert photo["width"] == 1200
    assert photo["height"] == 900
    # Verify thumbnail write was pushed to S3 mock
    assert mock_s3.put_object.called


def test_editor_can_only_delete_own_photos(client) -> None:
    owner_headers, _ = register_and_auth_headers(client, "Owner", "own@snap.dev")
    editor_headers, _ = register_and_auth_headers(client, "Editor", "ed@snap.dev")

    occ_id = client.post(
        "/api/v1/occasions",
        headers=owner_headers,
        json={"name": "Shared Wedding", "date": "2026-12-12T10:00:00Z"},
    ).json()["id"]

    collab_id = client.post(
        f"/api/v1/occasions/{occ_id}/collaborators",
        headers=owner_headers,
        json={"email": "ed@snap.dev", "role": "EDITOR"},
    ).json()["id"]
    client.patch(
        f"/api/v1/collaborations/{collab_id}",
        headers=editor_headers,
        json={"action": "accept"},
    )

    owner_photo_id = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=owner_headers,
        files=[("files", ("owner.jpg", make_test_image_bytes(), "image/jpeg"))],
    ).json()["uploaded"][0]["id"]
    editor_photo_id = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=editor_headers,
        files=[("files", ("editor.jpg", make_test_image_bytes(), "image/jpeg"))],
    ).json()["uploaded"][0]["id"]

    # Editor cannot single- or bulk-delete owner's photo
    assert (
        client.delete(f"/api/v1/photos/{owner_photo_id}", headers=editor_headers).status_code == 403
    )
    assert (
        client.post(
            "/api/v1/photos/bulk-delete",
            headers=editor_headers,
            json={"photoIds": [owner_photo_id, editor_photo_id]},
        ).status_code
        == 403
    )

    # Editor CAN delete their own photo
    assert (
        client.delete(f"/api/v1/photos/{editor_photo_id}", headers=editor_headers).status_code
        == 200
    )

    # Studio mediaToken lets <img> render owner_photo without Bearer header,
    # and revoking the collaborator immediately invalidates their studio mediaToken.
    ed_list = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=editor_headers).json()
    ed_media_token = ed_list["mediaToken"]
    assert (
        client.get(f"/api/v1/photos/{owner_photo_id}/serve?token={ed_media_token}").status_code
        == 200
    )

    assert (
        client.delete(
            f"/api/v1/occasions/{occ_id}/collaborators/{collab_id}",
            headers=owner_headers,
        ).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/photos/{owner_photo_id}/serve?token={ed_media_token}").status_code
        == 403
    )
