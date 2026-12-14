"""Smart Album face clustering, cover selection, and serialization helpers."""

import json
import re

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.deps import to_iso
from app.domains.faces.schemas import MatchedFaceBox, SmartAlbumPublic
from app.domains.faces.vector import (
    ARCFACE_DIMENSION,
    FACENET_DIMENSION,
    MODEL_ARCFACE_512,
    SMART_ALBUM_ARCFACE_SIMILARITY,
    SMART_ALBUM_ASSIGN_THRESHOLD,
    cosine_similarity,
    distance_to_confidence,
    euclidean_distance,
    l2_normalize,
    parse_descriptor_json,
    similarity_to_confidence,
)
from app.models.db_models import FaceDescriptor, Photo, SmartAlbum


def _parse_any_centroid(raw: str | None) -> list[float] | None:
    vec512 = parse_descriptor_json(raw, expected_dim=ARCFACE_DIMENSION)
    if vec512 is not None:
        return vec512
    return parse_descriptor_json(raw, expected_dim=FACENET_DIMENSION)


def _album_photo_matches(
    album: SmartAlbum,
    indexed_photos: list[Photo],
    face_entries_by_photo: dict[str, list[tuple[list[float], MatchedFaceBox]]],
    face_count_by_photo: dict[str, int],
) -> tuple[list[str], dict[str, MatchedFaceBox], dict[str, int]]:
    """Resolve photo IDs, matched face boxes, and confidence scores for a SmartAlbum."""
    if album.type == "PORTRAITS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) in (1, 2)], {}, {}
    if album.type == "GROUPS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) >= 3], {}, {}
    if album.type == "DETAILS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) == 0], {}, {}

    centroid = _parse_any_centroid(album.centroidDescriptor)
    if centroid is None:
        valid_ids = {p.id for p in indexed_photos}
        return ([album.coverPhotoId] if album.coverPhotoId in valid_ids else []), {}, {}

    matched_pids: list[str] = []
    boxes_by_photo: dict[str, MatchedFaceBox] = {}
    conf_by_photo: dict[str, int] = {}
    is_arcface = len(centroid) == ARCFACE_DIMENSION

    for photo in indexed_photos:
        best_box: MatchedFaceBox | None = None
        best_conf = 0
        best_score = -1.0
        for vec, box in face_entries_by_photo.get(photo.id, []):
            if len(vec) != len(centroid):
                continue
            if is_arcface:
                sim = cosine_similarity(centroid, vec)
                if sim >= SMART_ALBUM_ARCFACE_SIMILARITY and sim > best_score:
                    best_score = sim
                    best_box = box
                    best_conf = similarity_to_confidence(sim)
            else:
                dist = euclidean_distance(centroid, vec)
                if dist <= SMART_ALBUM_ASSIGN_THRESHOLD:
                    inv = 10.0 - dist
                    if inv > best_score:
                        best_score = inv
                        best_box = box
                        best_conf = distance_to_confidence(dist)

        if best_box is not None:
            matched_pids.append(photo.id)
            boxes_by_photo[photo.id] = best_box
            conf_by_photo[photo.id] = best_conf

    return matched_pids, boxes_by_photo, conf_by_photo


def _load_occasion_face_context(
    occasion_id: str, db: Session
) -> tuple[
    list[Photo],
    dict[str, list[tuple[list[float], MatchedFaceBox]]],
    dict[str, int],
]:
    indexed_photos = list(
        db.scalars(
            select(Photo)
            .where(Photo.occasionId == occasion_id, Photo.faceProcessed.is_(True))
            .order_by(Photo.createdAt.asc())
        ).all()
    )
    photo_ids = [p.id for p in indexed_photos]
    face_entries_by_photo: dict[str, list[tuple[list[float], MatchedFaceBox]]] = {
        pid: [] for pid in photo_ids
    }
    face_count_by_photo: dict[str, int] = {pid: 0 for pid in photo_ids}
    if photo_ids:
        rows = db.scalars(select(FaceDescriptor).where(FaceDescriptor.photoId.in_(photo_ids))).all()
        for row in rows:
            face_count_by_photo[row.photoId] = face_count_by_photo.get(row.photoId, 0) + 1
            dim = ARCFACE_DIMENSION if row.modelVersion == MODEL_ARCFACE_512 else FACENET_DIMENSION
            vec = parse_descriptor_json(row.descriptor, expected_dim=dim)
            if vec is not None:
                box = MatchedFaceBox(
                    x=float(row.x),
                    y=float(row.y),
                    width=float(row.width),
                    height=float(row.height),
                )
                face_entries_by_photo.setdefault(row.photoId, []).append((vec, box))
    return indexed_photos, face_entries_by_photo, face_count_by_photo


def _resolve_album_cover_id(
    album_type: str,
    stored_cover_id: str | None,
    pids: list[str],
    boxes_by_photo: dict[str, MatchedFaceBox],
    valid_photo_ids: set[str],
) -> str | None:
    """Resolve a live, non-dangling cover photo ID, preferring the largest face crop for people."""
    pids_set = set(pids)
    if album_type == "PERSON":
        if stored_cover_id and stored_cover_id in pids_set and stored_cover_id in boxes_by_photo:
            return stored_cover_id
        if pids:
            return max(
                pids,
                key=lambda pid: (
                    boxes_by_photo[pid].width * boxes_by_photo[pid].height
                    if pid in boxes_by_photo
                    else 0.0
                ),
            )
        return None

    if (
        stored_cover_id
        and stored_cover_id in valid_photo_ids
        and (not pids_set or stored_cover_id in pids_set)
    ):
        return stored_cover_id
    return pids[0] if pids else None


def _serialize_smart_albums(
    albums: list[SmartAlbum],
    indexed_photos: list[Photo],
    face_entries_by_photo: dict[str, list[tuple[list[float], MatchedFaceBox]]],
    face_count_by_photo: dict[str, int],
) -> list[SmartAlbumPublic]:
    valid_photo_ids = {p.id for p in indexed_photos}
    results: list[SmartAlbumPublic] = []
    for album in albums:
        pids, boxes_by_photo, conf_by_photo = _album_photo_matches(
            album, indexed_photos, face_entries_by_photo, face_count_by_photo
        )
        cover_id = _resolve_album_cover_id(
            album.type,
            album.coverPhotoId,
            pids,
            boxes_by_photo,
            valid_photo_ids,
        )
        cover_box = boxes_by_photo.get(cover_id) if cover_id else None
        if cover_box is None and boxes_by_photo:
            cover_box = next(iter(boxes_by_photo.values()))
        results.append(
            SmartAlbumPublic(
                id=album.id,
                occasionId=album.occasionId,
                name=album.name,
                type=album.type,
                coverPhotoId=cover_id,
                coverUrl=f"/api/v1/photos/{cover_id}/serve?type=thumb" if cover_id else None,
                faceBox=cover_box,
                photoCount=len(pids),
                photoIds=pids,
                faceBoxesByPhoto=boxes_by_photo,
                confidenceByPhoto=conf_by_photo,
                createdAt=to_iso(album.createdAt) or "",
            )
        )
    return results


def _compute_centroid(vectors: list[list[float]], is_arcface: bool) -> list[float]:
    dim = len(vectors[0])
    sum_vec = [0.0] * dim
    for vec in vectors:
        for i, val in enumerate(vec):
            sum_vec[i] += val
    if is_arcface:
        return l2_normalize(sum_vec)
    count = len(vectors)
    return [v / count for v in sum_vec]


def _pick_best_cover_photo_id(
    entries: list[tuple[str, list[float], MatchedFaceBox]],
) -> str:
    best_pid, _, _ = max(entries, key=lambda item: item[2].width * item[2].height)
    return best_pid


def rebuild_occasion_smart_albums(occasion_id: str, db: Session) -> list[SmartAlbumPublic]:
    """Cluster indexed faces (512-d ArcFace or 128-d FaceNet) into Smart Albums."""
    indexed_photos, face_entries_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )

    has_arcface = any(
        len(v) == ARCFACE_DIMENSION
        for entries in face_entries_by_photo.values()
        for v, _ in entries
    )
    target_dim = ARCFACE_DIMENSION if has_arcface else FACENET_DIMENSION
    is_arcface = target_dim == ARCFACE_DIMENSION

    previous_custom_names: list[tuple[list[float], str]] = []
    for prev in db.scalars(select(SmartAlbum).where(SmartAlbum.occasionId == occasion_id)).all():
        if prev.type == "PERSON" and not re.match(r"^Person \d+$", prev.name):
            vec = parse_descriptor_json(prev.centroidDescriptor, expected_dim=target_dim)
            if vec is not None:
                previous_custom_names.append((vec, prev.name))

    # Process largest crispest portraits first so anchor centroids stay stable regardless of order.
    ordered_faces: list[tuple[str, list[float], MatchedFaceBox]] = [
        (photo.id, vec, box)
        for photo in indexed_photos
        for vec, box in face_entries_by_photo.get(photo.id, [])
        if len(vec) == target_dim
    ]
    ordered_faces.sort(key=lambda item: item[2].width * item[2].height, reverse=True)

    clusters: list[dict] = []
    for photo_id, vec, box in ordered_faces:
        best_cluster = None
        if is_arcface:
            best_score = SMART_ALBUM_ARCFACE_SIMILARITY
            for cluster in clusters:
                sim = cosine_similarity(vec, cluster["centroid"])
                if sim >= best_score:
                    best_score = sim
                    best_cluster = cluster
        else:
            best_dist = SMART_ALBUM_ASSIGN_THRESHOLD
            for cluster in clusters:
                dist = euclidean_distance(vec, cluster["centroid"])
                if dist <= best_dist:
                    best_dist = dist
                    best_cluster = cluster

        if best_cluster is None:
            clusters.append(
                {
                    "centroid": list(vec),
                    "entries": [(photo_id, vec, box)],
                }
            )
        else:
            best_cluster["entries"].append((photo_id, vec, box))
            best_cluster["centroid"] = _compute_centroid(
                [item[1] for item in best_cluster["entries"]], is_arcface=is_arcface
            )

    # Merge closely aligned centroids caused by split angles before finalizing albums.
    merge_idx = 0
    while merge_idx < len(clusters):
        base = clusters[merge_idx]
        other_idx = merge_idx + 1
        while other_idx < len(clusters):
            other = clusters[other_idx]
            same_person = (
                cosine_similarity(base["centroid"], other["centroid"]) >= 0.56
                if is_arcface
                else euclidean_distance(base["centroid"], other["centroid"]) <= 0.44
            )
            if same_person:
                base["entries"].extend(other["entries"])
                base["centroid"] = _compute_centroid(
                    [item[1] for item in base["entries"]], is_arcface=is_arcface
                )
                clusters.pop(other_idx)
            else:
                other_idx += 1
        merge_idx += 1

    for cluster in clusters:
        cluster["photo_ids"] = {item[0] for item in cluster["entries"]}
        cluster["cover_photo_id"] = _pick_best_cover_photo_id(cluster["entries"])

    db.execute(delete(SmartAlbum).where(SmartAlbum.occasionId == occasion_id))

    created: list[SmartAlbum] = []
    clusters.sort(key=lambda c: len(c["photo_ids"]), reverse=True)
    for idx, cluster in enumerate(clusters, start=1):
        name = f"Person {idx}"
        for prev_vec, prev_name in previous_custom_names:
            same = (
                cosine_similarity(cluster["centroid"], prev_vec) >= 0.60
                if is_arcface
                else euclidean_distance(cluster["centroid"], prev_vec) <= 0.45
            )
            if same:
                name = prev_name
                break
        album = SmartAlbum(
            occasionId=occasion_id,
            name=name,
            type="PERSON",
            centroidDescriptor=json.dumps(cluster["centroid"]),
            coverPhotoId=cluster["cover_photo_id"],
        )
        db.add(album)
        created.append(album)

    category_specs = [
        ("Portraits & Couples", "PORTRAITS", lambda c: c in (1, 2)),
        ("Group Moments", "GROUPS", lambda c: c >= 3),
        ("Details & Decor", "DETAILS", lambda c: c == 0),
    ]
    for label, cat_type, predicate in category_specs:
        matching_photos = [p for p in indexed_photos if predicate(face_count_by_photo.get(p.id, 0))]
        if matching_photos:
            album = SmartAlbum(
                occasionId=occasion_id,
                name=label,
                type=cat_type,
                coverPhotoId=matching_photos[0].id,
            )
            db.add(album)
            created.append(album)

    db.commit()
    for album in created:
        db.refresh(album)

    return _serialize_smart_albums(
        created, indexed_photos, face_entries_by_photo, face_count_by_photo
    )


def list_occasion_smart_albums_public(
    occasion_id: str, db: Session, auto_build: bool = True
) -> list[SmartAlbumPublic]:
    """Return Smart Albums for an occasion, auto-generating once if faces exist without albums."""
    albums = list(
        db.scalars(
            select(SmartAlbum)
            .where(SmartAlbum.occasionId == occasion_id)
            .order_by(SmartAlbum.createdAt.asc())
        ).all()
    )
    indexed_photos, face_entries_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )
    if not albums and auto_build and indexed_photos:
        return rebuild_occasion_smart_albums(occasion_id, db)
    return _serialize_smart_albums(
        albums, indexed_photos, face_entries_by_photo, face_count_by_photo
    )
