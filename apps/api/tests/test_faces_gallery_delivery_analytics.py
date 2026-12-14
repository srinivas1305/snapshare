"""End-to-end tests for face matching, smart albums, privacy, ZIPs, delivery, and analytics."""

import io
import zipfile

from app.core.security import verify_photo_access_token
from tests.conftest import (
    make_facenet_vector,
    make_test_image_bytes,
    register_and_auth_headers,
)


def test_face_matching_smart_albums_privacy_download_delivery_analytics(client) -> None:
    headers, _ = register_and_auth_headers(client, "Studio Pro", "studio@pro.io")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={
            "name": "Aarav Anniversary",
            "date": "2026-12-05T18:00:00Z",
            "slideshowEnabled": False,
        },
    ).json()
    occ_id = occ["id"]
    code = occ["accessCode"]

    # Upload 4 photos: p1 (Alice), p2 (Alice close), p3 (3 people), p4 (0 faces decor)
    uploads = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=headers,
        files=[
            (
                "files",
                ("alice1.jpg", make_test_image_bytes(800, 600, color=(200, 10, 10)), "image/jpeg"),
            ),
            (
                "files",
                ("alice2.jpg", make_test_image_bytes(800, 600, color=(10, 200, 10)), "image/jpeg"),
            ),
            (
                "files",
                ("group.jpg", make_test_image_bytes(800, 600, color=(10, 10, 200)), "image/jpeg"),
            ),
            (
                "files",
                ("decor.jpg", make_test_image_bytes(800, 600, color=(90, 90, 90)), "image/jpeg"),
            ),
        ],
    ).json()["uploaded"]
    p1, p2, p3, p4 = [u["id"] for u in uploads]

    # Legacy unsigned (all-positive) face vector must be rejected cleanly
    bad_face = client.post(
        f"/api/v1/photos/{p1}/faces",
        headers=headers,
        json={
            "faces": [{"descriptor": [0.1] * 128, "x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2}]
        },
    )
    assert bad_face.status_code == 400

    alice_vec = make_facenet_vector(seed=1)
    alice_close = make_facenet_vector(
        seed=1, delta=0.52
    )  # matches balanced(0.56)/broad(0.62), misses strict(0.50)
    bob_vec = make_facenet_vector(seed=7)
    carol_vec = make_facenet_vector(seed=15)

    # Index p1 (1 face: Alice), p2 (1 face: Alice close), p3 (3 distinct faces), p4 (0 faces)
    assert (
        client.post(
            f"/api/v1/photos/{p1}/faces",
            headers=headers,
            json={
                "faces": [
                    {"descriptor": alice_vec, "x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}
                ]
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/photos/{p2}/faces",
            headers=headers,
            json={
                "faces": [
                    {"descriptor": alice_close, "x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}
                ]
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/photos/{p3}/faces",
            headers=headers,
            json={
                "faces": [
                    {"descriptor": alice_vec, "x": 0.1, "y": 0.2, "width": 0.1, "height": 0.1},
                    {"descriptor": bob_vec, "x": 0.4, "y": 0.2, "width": 0.1, "height": 0.1},
                    {"descriptor": carol_vec, "x": 0.7, "y": 0.2, "width": 0.1, "height": 0.1},
                ]
            },
        ).status_code
        == 200
    )
    assert (
        client.post(f"/api/v1/photos/{p4}/faces", headers=headers, json={"faces": []}).status_code
        == 200
    )

    # Smart Albums generation -> creates Person, Portraits, Groups, and Details albums
    albums_resp = client.post(f"/api/v1/occasions/{occ_id}/albums", headers=headers)
    assert albums_resp.status_code == 200, albums_resp.text
    albums = albums_resp.json()
    album_types = {a["type"] for a in albums}
    assert {"PERSON", "PORTRAITS", "GROUPS", "DETAILS"}.issubset(album_types)

    # Rename Alice's Person album -> custom name should persist on rebuild
    alice_album = next(a for a in albums if a["type"] == "PERSON" and p1 in a["photoIds"])
    renamed = client.patch(
        f"/api/v1/occasions/{occ_id}/albums",
        headers=headers,
        json={"albumId": alice_album["id"], "name": "Bride Alice"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Bride Alice"

    rebuilt = client.post(f"/api/v1/occasions/{occ_id}/albums", headers=headers).json()
    assert any(a["name"] == "Bride Alice" for a in rebuilt)

    # Guest Privacy Lockdown: default guest gallery NEVER leaks catalog photos
    guest_meta = client.get(f"/api/v1/gallery/{code}")
    assert guest_meta.status_code == 200
    assert guest_meta.json()["photos"] == []
    assert guest_meta.json()["slideshowToken"] is None

    # Even ?mode=slideshow leaks nothing while slideshowEnabled is False
    slideshow_disabled = client.get(f"/api/v1/gallery/{code}?mode=slideshow")
    assert slideshow_disabled.status_code == 200
    assert slideshow_disabled.json()["photos"] == []

    # Enable slideshow -> ?mode=slideshow now returns photos + scoped slideshowToken
    client.patch(
        f"/api/v1/occasions/{occ_id}",
        headers=headers,
        json={"slideshowEnabled": True},
    )
    slideshow_on = client.get(f"/api/v1/gallery/{code}?mode=slideshow").json()
    assert len(slideshow_on["photos"]) == 4
    assert slideshow_on["slideshowToken"]

    # Face match strict (0.50): matches p1 and p3, excludes p2 (distance 0.52)
    strict_match = client.post(
        "/api/v1/face/match",
        json={"accessCode": code, "descriptor": alice_vec, "sensitivity": "strict"},
    )
    assert strict_match.status_code == 200
    strict_ids = {m["id"] for m in strict_match.json()["matches"]}
    assert strict_ids == {p1, p3}

    # Face match balanced (0.56): matches p1, p2, p3 (excludes p4 decor!)
    balanced_match = client.post(
        "/api/v1/face/match",
        json={"accessCode": code, "descriptor": alice_vec, "sensitivity": "balanced"},
    )
    assert balanced_match.status_code == 200
    balanced_body = balanced_match.json()
    balanced_ids = {m["id"] for m in balanced_body["matches"]}
    assert balanced_ids == {p1, p2, p3}
    matched_by_id = {m["id"]: m for m in balanced_body["matches"]}
    assert matched_by_id[p1]["matchedFace"] == {"x": 0.2, "y": 0.2, "width": 0.2, "height": 0.2}
    assert all(m["matchedFace"] is not None for m in balanced_body["matches"])
    assert alice_album["faceBox"] is not None
    assert p1 in alice_album["faceBoxesByPhoto"]
    assert p1 in alice_album["confidenceByPhoto"]

    match_token = balanced_body["matchToken"]
    assert verify_photo_access_token(match_token, occ_id, p1) == [p1, p3, p2] or set(
        verify_photo_access_token(match_token, occ_id, p1) or []
    ) == {p1, p2, p3}

    # Serve gate: unmatched decor photo p4 returns 403 even with match_token!
    assert client.get(f"/api/v1/photos/{p4}/serve").status_code == 403
    assert client.get(f"/api/v1/photos/{p4}/serve?token={match_token}").status_code == 403
    assert client.get(f"/api/v1/photos/{p1}/serve?token={match_token}").status_code == 200

    # Download gate: unauthorized batch including p4 -> 403
    bad_dl = client.post(
        f"/api/v1/gallery/{code}/download",
        json={"photoIds": [p1, p4], "token": match_token},
    )
    assert bad_dl.status_code == 403

    # Single download returns direct JPEG
    single_dl = client.post(
        f"/api/v1/gallery/{code}/download",
        json={"photoIds": [p1], "token": match_token},
    )
    assert single_dl.status_code == 200
    assert single_dl.headers["content-type"] == "image/jpeg"

    # Multi download returns valid uncompressed ZIP archive
    zip_dl = client.post(
        f"/api/v1/gallery/{code}/download",
        json={"photoIds": [p1, p2], "token": match_token},
    )
    assert zip_dl.status_code == 200
    assert zip_dl.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(zip_dl.content)) as zf:
        assert set(zf.namelist()) == {"alice1.jpg", "alice2.jpg"}

    # Delivery Pack (WhatsApp) + Public lookup
    deliver_resp = client.post(
        f"/api/v1/gallery/{code}/deliver",
        json={
            "channel": "WHATSAPP",
            "recipientPhone": "+91 98765 43210",
            "photoIds": [p1, p2],
            "token": match_token,
        },
    )
    assert deliver_resp.status_code == 201, deliver_resp.text
    deliv = deliver_resp.json()
    assert deliv["whatsappUrl"].startswith("https://wa.me/919876543210")

    pack = client.get(f"/api/v1/delivery/{deliv['deliveryId']}").json()
    assert len(pack["photos"]) == 2
    assert verify_photo_access_token(pack["accessToken"], occ_id, p4) is None

    # Analytics event logging & summary
    client.post(f"/api/v1/gallery/{code}/events", json={"eventType": "GALLERY_VIEW"})
    client.post(
        f"/api/v1/gallery/{code}/events",
        json={"eventType": "PHOTO_VIEW", "photoId": p1},
    )

    analytics = client.get(f"/api/v1/occasions/{occ_id}/analytics", headers=headers)
    assert analytics.status_code == 200
    metrics = analytics.json()
    assert metrics["totalPhotos"] == 4
    assert metrics["indexedPhotos"] == 4
    assert metrics["totalFaces"] == 5
    assert metrics["galleryViews"] >= 1
    assert metrics["photoViews"] >= 1
    assert metrics["downloads"] == 3  # 1 from single + 2 from 2-photo ZIP
    assert metrics["faceMatches"] == 2
    assert metrics["deliveryCount"] == 1
    assert len(metrics["dailyActivity"]) == 7
    assert metrics["topPhotos"][0]["photoId"] == p1


def test_openapi_schema_and_slideshow_since_polling(client) -> None:
    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    paths = openapi.json()["paths"]
    assert "/api/v1/auth/login" in paths
    assert "/api/v1/occasions/{occasion_id}/uploads/presign" in paths
    assert "/api/v1/face/match" in paths

    headers, _ = register_and_auth_headers(client, "Host", "host@snap.dev")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={
            "name": "Live Projection",
            "date": "2026-12-15T18:00:00Z",
            "slideshowEnabled": True,
        },
    ).json()
    occ_id, code = occ["id"], occ["accessCode"]

    first = client.post(
        f"/api/v1/occasions/{occ_id}/photos",
        headers=headers,
        files=[("files", ("first.jpg", make_test_image_bytes(), "image/jpeg"))],
    ).json()["uploaded"][0]

    # Poll using timestamp of first photo -> returns 0 items until new upload
    none_new = client.get(
        f"/api/v1/gallery/{code}?mode=slideshow&since={first['createdAt']}"
    ).json()
    assert none_new["photos"] == []
