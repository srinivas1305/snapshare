"""Face descriptor indexing, selfie matching, and Smart Album clustering routes."""

import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user, require_occasion_access, to_iso
from app.core.security import create_photo_access_token, hash_ip
from app.domains.faces.schemas import (
    FaceMatchRequest,
    FaceMatchResponse,
    MatchedPhotoItem,
    RenameAlbumRequest,
    SaveFacesRequest,
    SaveFacesResponse,
    SmartAlbumPublic,
)
from app.domains.faces.vector import (
    FACE_MATCH_THRESHOLDS,
    SMART_ALBUM_ASSIGN_THRESHOLD,
    distance_to_confidence,
    euclidean_distance,
    is_valid_facenet_vector,
    parse_descriptor_json,
)
from app.models.db_models import FaceDescriptor, Occasion, Photo, SmartAlbum, User, ViewEvent

router = APIRouter(tags=["Faces & Smart Albums"])


@router.post("/photos/{photo_id}/faces", response_model=SaveFacesResponse)
def save_photo_faces(
    photo_id: str,
    payload: SaveFacesRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SaveFacesResponse:
    """Persist validated 128-d face descriptors for an uploaded photo."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")
    require_occasion_access(photo.occasionId, current_user, db)

    for face in payload.faces:
        if not is_valid_facenet_vector(face.descriptor):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="All descriptors must be valid signed 128-dimensional FaceNet vectors",
            )

    if payload.replace:
        db.execute(delete(FaceDescriptor).where(FaceDescriptor.photoId == photo_id))

    for face in payload.faces:
        db.add(
            FaceDescriptor(
                photoId=photo_id,
                descriptor=json.dumps([float(v) for v in face.descriptor]),
                x=float(face.x),
                y=float(face.y),
                width=float(face.width),
                height=float(face.height),
            )
        )

    photo.faceProcessed = True
    db.commit()
    return SaveFacesResponse(
        photoId=photo_id,
        faceProcessed=True,
        savedCount=len(payload.faces),
    )


@router.delete("/photos/{photo_id}/faces")
def clear_photo_faces(
    photo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool | str]:
    """Clear extracted faces and reset faceProcessed=False for re-indexing."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")
    require_occasion_access(photo.occasionId, current_user, db)

    db.execute(delete(FaceDescriptor).where(FaceDescriptor.photoId == photo_id))
    photo.faceProcessed = False
    db.commit()
    return {"reset": True, "photoId": photo_id}


@router.post("/face/match", response_model=FaceMatchResponse)
def match_guest_face(
    payload: FaceMatchRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> FaceMatchResponse:
    """Match a guest's selfie descriptor against an occasion's indexed faces and mint matchToken."""
    if not is_valid_facenet_vector(payload.descriptor):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid selfie descriptor: expected 128 finite signed floats",
        )

    occasion = db.scalar(
        select(Occasion).where(Occasion.accessCode == payload.accessCode.strip().upper())
    )
    if occasion is None or not occasion.isActive:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Gallery not found or inactive",
        )

    threshold = FACE_MATCH_THRESHOLDS[payload.sensitivity]
    query_vec = [float(x) for x in payload.descriptor]

    photos = list(
        db.scalars(
            select(Photo).where(Photo.occasionId == occasion.id).order_by(Photo.createdAt.desc())
        ).all()
    )
    total_count = len(photos)
    indexed_photos = [p for p in photos if p.faceProcessed]
    indexed_ids = [p.id for p in indexed_photos]
    photos_by_id = {p.id: p for p in indexed_photos}

    best_distance_by_photo: dict[str, float] = {}
    if indexed_ids:
        descriptors = db.scalars(
            select(FaceDescriptor).where(FaceDescriptor.photoId.in_(indexed_ids))
        ).all()
        for row in descriptors:
            vec = parse_descriptor_json(row.descriptor)
            if vec is None:
                continue
            dist = euclidean_distance(query_vec, vec)
            if dist <= threshold:
                prev = best_distance_by_photo.get(row.photoId)
                if prev is None or dist < prev:
                    best_distance_by_photo[row.photoId] = dist

    matches: list[MatchedPhotoItem] = []
    for photo_id, dist in sorted(best_distance_by_photo.items(), key=lambda kv: kv[1]):
        photo = photos_by_id[photo_id]
        matches.append(
            MatchedPhotoItem(
                id=photo.id,
                fileName=photo.fileName,
                width=photo.width,
                height=photo.height,
                distance=round(dist, 4),
                confidence=distance_to_confidence(dist),
                thumbnailUrl=f"/api/v1/photos/{photo.id}/serve?type=thumb",
                serveUrl=f"/api/v1/photos/{photo.id}/serve",
                createdAt=to_iso(photo.createdAt) or "",
            )
        )

    matched_ids = [m.id for m in matches]
    match_token = create_photo_access_token(occasion.id, matched_ids)

    client_ip = request.client.host if request.client else None
    db.add(
        ViewEvent(
            occasionId=occasion.id,
            eventType="FACE_MATCH",
            ipHash=hash_ip(client_ip),
            userAgent=(request.headers.get("user-agent") or "")[:300] or None,
        )
    )
    db.commit()

    return FaceMatchResponse(
        occasionId=occasion.id,
        sensitivity=payload.sensitivity,
        threshold=threshold,
        matchToken=match_token,
        indexedPhotoCount=len(indexed_photos),
        totalPhotoCount=total_count,
        matches=matches,
    )


def _album_photo_ids(
    album: SmartAlbum,
    indexed_photos: list[Photo],
    face_vecs_by_photo: dict[str, list[list[float]]],
    face_count_by_photo: dict[str, int],
) -> list[str]:
    """Resolve photo IDs belonging to a SmartAlbum cleanly and deterministically."""
    if album.type == "PORTRAITS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) in (1, 2)]
    if album.type == "GROUPS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) >= 3]
    if album.type == "DETAILS":
        return [p.id for p in indexed_photos if face_count_by_photo.get(p.id, 0) == 0]

    centroid = parse_descriptor_json(album.centroidDescriptor)
    if centroid is None:
        return [album.coverPhotoId] if album.coverPhotoId else []

    matched: list[str] = []
    for photo in indexed_photos:
        vecs = face_vecs_by_photo.get(photo.id, [])
        if any(euclidean_distance(centroid, v) <= SMART_ALBUM_ASSIGN_THRESHOLD for v in vecs):
            matched.append(photo.id)
    return matched


def _load_occasion_face_context(
    occasion_id: str, db: Session
) -> tuple[list[Photo], dict[str, list[list[float]]], dict[str, int]]:
    indexed_photos = list(
        db.scalars(
            select(Photo)
            .where(Photo.occasionId == occasion_id, Photo.faceProcessed.is_(True))
            .order_by(Photo.createdAt.asc())
        ).all()
    )
    photo_ids = [p.id for p in indexed_photos]
    face_vecs_by_photo: dict[str, list[list[float]]] = {pid: [] for pid in photo_ids}
    face_count_by_photo: dict[str, int] = {pid: 0 for pid in photo_ids}
    if photo_ids:
        rows = db.scalars(select(FaceDescriptor).where(FaceDescriptor.photoId.in_(photo_ids))).all()
        for row in rows:
            face_count_by_photo[row.photoId] = face_count_by_photo.get(row.photoId, 0) + 1
            vec = parse_descriptor_json(row.descriptor)
            if vec is not None:
                face_vecs_by_photo.setdefault(row.photoId, []).append(vec)
    return indexed_photos, face_vecs_by_photo, face_count_by_photo


def _serialize_smart_albums(
    albums: list[SmartAlbum],
    indexed_photos: list[Photo],
    face_vecs_by_photo: dict[str, list[list[float]]],
    face_count_by_photo: dict[str, int],
) -> list[SmartAlbumPublic]:
    results: list[SmartAlbumPublic] = []
    for album in albums:
        pids = _album_photo_ids(album, indexed_photos, face_vecs_by_photo, face_count_by_photo)
        cover_id = album.coverPhotoId or (pids[0] if pids else None)
        results.append(
            SmartAlbumPublic(
                id=album.id,
                occasionId=album.occasionId,
                name=album.name,
                type=album.type,
                coverPhotoId=cover_id,
                coverUrl=f"/api/v1/photos/{cover_id}/serve?type=thumb" if cover_id else None,
                photoCount=len(pids),
                photoIds=pids,
                createdAt=to_iso(album.createdAt) or "",
            )
        )
    return results


@router.get("/occasions/{occasion_id}/albums", response_model=list[SmartAlbumPublic])
def list_smart_albums(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SmartAlbumPublic]:
    """List Smart Albums for an occasion with resolved photo counts and cover thumbnails."""
    require_occasion_access(occasion_id, current_user, db)
    albums = list(
        db.scalars(
            select(SmartAlbum)
            .where(SmartAlbum.occasionId == occasion_id)
            .order_by(SmartAlbum.createdAt.asc())
        ).all()
    )
    indexed_photos, face_vecs_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )
    return _serialize_smart_albums(albums, indexed_photos, face_vecs_by_photo, face_count_by_photo)


@router.post("/occasions/{occasion_id}/albums", response_model=list[SmartAlbumPublic])
def generate_smart_albums(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SmartAlbumPublic]:
    """Cluster indexed faces into Person, Portraits, Groups, and Details Smart Albums."""
    require_occasion_access(occasion_id, current_user, db)
    indexed_photos, face_vecs_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )

    # Preserve custom human-chosen Person album names when centroids closely match
    previous_custom_names: list[tuple[list[float], str]] = []
    existing_albums = db.scalars(
        select(SmartAlbum).where(SmartAlbum.occasionId == occasion_id)
    ).all()
    for prev in existing_albums:
        if prev.type == "PERSON" and not re.match(r"^Person \d+$", prev.name):
            vec = parse_descriptor_json(prev.centroidDescriptor)
            if vec is not None:
                previous_custom_names.append((vec, prev.name))

    # Greedy deterministic clustering over indexed face embeddings
    clusters: list[dict] = []
    for photo in indexed_photos:
        for vec in face_vecs_by_photo.get(photo.id, []):
            best_cluster = None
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
                        "sum_vec": list(vec),
                        "count": 1,
                        "photo_ids": {photo.id},
                        "cover_photo_id": photo.id,
                    }
                )
            else:
                n = best_cluster["count"] + 1
                sum_vec = [a + b for a, b in zip(best_cluster["sum_vec"], vec, strict=True)]
                best_cluster["sum_vec"] = sum_vec
                best_cluster["count"] = n
                best_cluster["centroid"] = [v / n for v in sum_vec]
                best_cluster["photo_ids"].add(photo.id)

    db.execute(delete(SmartAlbum).where(SmartAlbum.occasionId == occasion_id))

    created: list[SmartAlbum] = []
    # Keep person clusters sorted by appearance frequency (largest first)
    clusters.sort(key=lambda c: len(c["photo_ids"]), reverse=True)
    for idx, cluster in enumerate(clusters, start=1):
        name = f"Person {idx}"
        for prev_vec, prev_name in previous_custom_names:
            if euclidean_distance(cluster["centroid"], prev_vec) <= 0.45:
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

    return _serialize_smart_albums(created, indexed_photos, face_vecs_by_photo, face_count_by_photo)


@router.patch("/occasions/{occasion_id}/albums", response_model=SmartAlbumPublic)
def rename_smart_album(
    occasion_id: str,
    payload: RenameAlbumRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SmartAlbumPublic:
    """Rename a Smart Album belonging to an accessible occasion."""
    require_occasion_access(occasion_id, current_user, db)
    album = db.scalar(
        select(SmartAlbum).where(
            SmartAlbum.id == payload.albumId,
            SmartAlbum.occasionId == occasion_id,
        )
    )
    if album is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Smart Album not found")

    album.name = payload.name.strip()
    db.commit()
    db.refresh(album)

    indexed_photos, face_vecs_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )
    return _serialize_smart_albums(
        [album], indexed_photos, face_vecs_by_photo, face_count_by_photo
    )[0]
