"""Tests for Phase 3 server-side Face AI jobs, SSE progress, 512-d matching, and Smart Albums."""

import io
import math
import time

import numpy as np
import pytest
from PIL import Image

from app.core.storage import storage
from app.domains.faces.ai_engine import ExtractedFace, _decode_image_bgr, _nms, face_ai_engine
from tests.conftest import make_test_image_bytes, register_and_auth_headers


def make_arcface_vector(seed: int = 1, noise: float = 0.0) -> list[float]:
    raw = [math.sin((i + 1) * (seed + 0.37)) + noise * math.cos(i * 0.5) for i in range(512)]
    norm = math.sqrt(sum(v * v for v in raw))
    return [v / norm for v in raw]


def _make_heif_or_avif_bytes(fmt: str, width: int = 320, height: int = 240) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (140, 180, 220)).save(buf, format=fmt)
    return buf.getvalue()


def test_opencv_decode_heic_avif_and_nms_helpers(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        jpeg = make_test_image_bytes(640, 480, "JPEG", (120, 80, 40))
        bgr = _decode_image_bgr(jpeg)
        assert bgr.shape == (480, 640, 3)

        heif_bytes = _make_heif_or_avif_bytes("HEIF", 320, 240)
        assert _decode_image_bgr(heif_bytes).shape == (240, 320, 3)

        avif_bytes = _make_heif_or_avif_bytes("AVIF", 300, 200)
        assert _decode_image_bgr(avif_bytes).shape == (200, 300, 3)

        with pytest.raises(ValueError, match="magic="):
            _decode_image_bgr(b"not-an-image")

        stored = storage.save_photo(
            data=heif_bytes, filename="IMG_001.HEIC", content_type="image/heic"
        )
        assert stored.thumbnail_path is not None
        assert stored.thumbnail_path.endswith(".jpg")
        assert stored.width == 320 and stored.height == 240
    finally:
        get_settings.cache_clear()

    boxes = np.array([[10, 10, 50, 50], [12, 12, 52, 52], [200, 200, 260, 260]], dtype=np.float32)
    scores = np.array([0.95, 0.80, 0.90], dtype=np.float32)
    kept = _nms(boxes, scores, iou_thresh=0.4)
    assert kept == [0, 2]


def test_server_background_indexing_sse_match_image_and_arcface_albums(client, monkeypatch) -> None:
    alice_512 = make_arcface_vector(seed=1)
    alice_near_512 = make_arcface_vector(seed=1, noise=0.15)
    bob_512 = make_arcface_vector(seed=9)

    def fake_extract_faces(data: bytes, max_faces: int = 50) -> list[ExtractedFace]:
        # Distinguish uploaded images by file byte marker cleanly
        if b"ALICE_ONE" in data:
            return [ExtractedFace(alice_512, 0.98, 0.2, 0.2, 0.25, 0.25)]
        if b"ALICE_NEAR" in data:
            return [ExtractedFace(alice_near_512, 0.95, 0.3, 0.2, 0.22, 0.24)]
        if b"BOB_ONLY" in data:
            return [ExtractedFace(bob_512, 0.96, 0.1, 0.1, 0.3, 0.3)]
        return []

    def fake_primary_face(data: bytes) -> ExtractedFace | None:
        if b"EMPTY_SELFIE" in data:
            return None
        return ExtractedFace(alice_512, 0.99, 0.2, 0.2, 0.4, 0.4)

    monkeypatch.setattr(face_ai_engine, "extract_faces", fake_extract_faces)
    monkeypatch.setattr(face_ai_engine, "extract_primary_face", fake_primary_face)

    headers, _ = register_and_auth_headers(client, "Phase3 Studio", "p3@snap.dev")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "AI Server Gala", "date": "2026-12-20T18:00:00Z"},
    ).json()
    occ_id, code, media_token = occ["id"], occ["accessCode"], occ["mediaToken"]

    base_jpeg = make_test_image_bytes(400, 400, "JPEG", (180, 120, 90))
    # Upload with autoIndex=true -> server immediately enqueues background InsightFace jobs
    upload_resp = client.post(
        f"/api/v1/occasions/{occ_id}/photos?autoIndex=true",
        headers=headers,
        files=[
            ("files", ("alice1.jpg", base_jpeg + b"ALICE_ONE", "image/jpeg")),
            ("files", ("alice2.jpg", base_jpeg + b"ALICE_NEAR", "image/jpeg")),
            ("files", ("bob.jpg", base_jpeg + b"BOB_ONLY", "image/jpeg")),
            ("files", ("decor.jpg", base_jpeg + b"DECOR", "image/jpeg")),
        ],
    )
    assert upload_resp.status_code == 201, upload_resp.text
    p_alice1, p_alice2, p_bob, p_decor = [u["id"] for u in upload_resp.json()["uploaded"]]

    # Wait briefly for local background ThreadPoolExecutor jobs to finish
    status_body = None
    for _ in range(40):
        st = client.get(f"/api/v1/occasions/{occ_id}/index/status", headers=headers)
        assert st.status_code == 200
        status_body = st.json()
        if status_body["queuedJobs"] == 0 and status_body["runningJobs"] == 0:
            break
        time.sleep(0.05)

    assert status_body is not None
    assert status_body["totalPhotos"] == 4
    assert status_body["indexedPhotos"] == 4
    assert status_body["completedJobs"] == 4
    assert status_body["failedJobs"] == 0

    # Check SSE progress snapshot route via studio mediaToken
    with client.stream(
        "GET", f"/api/v1/occasions/{occ_id}/index/stream?token={media_token}"
    ) as sse_resp:
        assert sse_resp.status_code == 200
        first_line = next(sse_resp.iter_lines())
        assert '"type": "snapshot"' in first_line

    # Guest uploads selfie with NO face -> 422
    no_face_resp = client.post(
        "/api/v1/face/match-image",
        data={"accessCode": code, "sensitivity": "balanced"},
        files={"file": ("selfie.jpg", base_jpeg + b"EMPTY_SELFIE", "image/jpeg")},
    )
    assert no_face_resp.status_code == 422

    # Guest uploads valid selfie -> matches Alice1 & Alice2, excludes Bob & Decor
    match_resp = client.post(
        "/api/v1/face/match-image",
        data={"accessCode": code, "sensitivity": "balanced"},
        files={"file": ("selfie.jpg", base_jpeg + b"SELFIE", "image/jpeg")},
    )
    assert match_resp.status_code == 200, match_resp.text
    matches_by_id = {m["id"]: m for m in match_resp.json()["matches"]}
    matched_ids = set(matches_by_id)
    assert matched_ids == {p_alice1, p_alice2}
    assert matches_by_id[p_alice1]["matchedFace"] is not None
    assert matches_by_id[p_alice1]["matchedFace"]["width"] > 0
    assert matches_by_id[p_alice2]["matchedFace"] is not None
    assert p_bob not in matched_ids
    assert p_decor not in matched_ids

    # Re-index explicitly via /index endpoint
    requeue = client.post(
        f"/api/v1/occasions/{occ_id}/index",
        headers=headers,
        json={"reindexAll": True},
    )
    assert requeue.status_code == 200
    assert requeue.json()["queuedCount"] == 4
    for _ in range(40):
        st = client.get(f"/api/v1/occasions/{occ_id}/index/status", headers=headers).json()
        if st["queuedJobs"] == 0 and st["runningJobs"] == 0:
            break
        time.sleep(0.05)

    # Smart Albums clusters 512-d ArcFace faces cleanly into Alice + Bob + Portraits + Details
    albums = client.post(f"/api/v1/occasions/{occ_id}/albums", headers=headers).json()
    person_albums = [a for a in albums if a["type"] == "PERSON"]
    assert len(person_albums) == 2
    assert any(set(a["photoIds"]) == {p_alice1, p_alice2} for a in person_albums)
    assert any(set(a["photoIds"]) == {p_bob} for a in person_albums)
    alice_cluster = next(a for a in person_albums if p_alice1 in a["photoIds"])
    assert alice_cluster["faceBox"] is not None
    assert p_alice1 in alice_cluster["faceBoxesByPhoto"]
    assert p_alice2 in alice_cluster["confidenceByPhoto"]

    # Studio occasion list includes preview thumbnails and photo list includes face boxes
    occ_list = client.get("/api/v1/occasions", headers=headers).json()
    assert len(occ_list[0]["previewThumbnailUrls"]) == 4
    listed_photos = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=headers).json()[
        "photos"
    ]
    alice_item = next(p for p in listed_photos if p["id"] == p_alice1)
    assert alice_item["faceCount"] == 1
    assert len(alice_item["faces"]) == 1
    assert alice_item["faces"][0]["width"] == 0.25


def test_requeue_clears_stale_failed_job_counts(client, monkeypatch) -> None:
    attempt = {"count": 0}

    def flaky_extract(data: bytes, max_faces: int = 50) -> list[ExtractedFace]:
        attempt["count"] += 1
        if attempt["count"] == 1:
            raise ValueError("Transient decode failure")
        return [ExtractedFace(make_arcface_vector(seed=3), 0.99, 0.2, 0.2, 0.2, 0.2)]

    monkeypatch.setattr(face_ai_engine, "extract_faces", flaky_extract)

    headers, _ = register_and_auth_headers(client, "Retry Studio", "retry@snap.dev")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "Retry Check", "date": "2026-12-22T18:00:00Z"},
    ).json()
    occ_id = occ["id"]

    up = client.post(
        f"/api/v1/occasions/{occ_id}/photos?autoIndex=true",
        headers=headers,
        files=[("files", ("shot.jpg", make_test_image_bytes(300, 300), "image/jpeg"))],
    )
    assert up.status_code == 201

    st = None
    for _ in range(40):
        st = client.get(f"/api/v1/occasions/{occ_id}/index/status", headers=headers).json()
        if st["queuedJobs"] == 0 and st["runningJobs"] == 0:
            break
        time.sleep(0.05)
    assert st is not None and st["failedJobs"] == 1 and st["indexedPhotos"] == 0

    retry = client.post(
        f"/api/v1/occasions/{occ_id}/index",
        headers=headers,
        json={"reindexAll": False},
    )
    assert retry.status_code == 200
    assert retry.json()["queuedCount"] == 1

    st_after = None
    for _ in range(40):
        st_after = client.get(f"/api/v1/occasions/{occ_id}/index/status", headers=headers).json()
        if st_after["queuedJobs"] == 0 and st_after["runningJobs"] == 0:
            break
        time.sleep(0.05)
    assert st_after is not None
    assert st_after["failedJobs"] == 0
    assert st_after["indexedPhotos"] == 1
    assert st_after["completedJobs"] == 1
