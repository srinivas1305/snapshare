"""Face indexing, InsightFace/pgvector matching, background jobs, SSE, and Smart Albums."""

import asyncio
import json
import re
from dataclasses import asdict
from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from PIL import UnidentifiedImageError
from sqlalchemy import delete, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    get_current_user,
    get_occasion_access,
    get_optional_user,
    require_active_public_occasion_by_code,
    require_occasion_access,
    require_occasion_circle_access_if_restricted,
    to_iso,
)
from app.core.security import create_photo_access_token, hash_ip, verify_studio_media_token
from app.domains.faces.ai_engine import face_ai_engine
from app.domains.faces.jobs import face_index_queue
from app.domains.faces.schemas import (
    EnqueueIndexResponse,
    FaceMatchRequest,
    FaceMatchResponse,
    MatchedFaceBox,
    MatchedPhotoItem,
    RenameAlbumRequest,
    SaveFacesRequest,
    SaveFacesResponse,
    ServerIndexRequest,
    ServerIndexStatusResponse,
    SmartAlbumPublic,
)
from app.domains.faces.vector import (
    ARCFACE_DIMENSION,
    ARCFACE_SIMILARITY_THRESHOLDS,
    FACE_MATCH_THRESHOLDS,
    FACENET_DIMENSION,
    MODEL_ARCFACE_512,
    MODEL_FACENET_128,
    SMART_ALBUM_ARCFACE_SIMILARITY,
    SMART_ALBUM_ASSIGN_THRESHOLD,
    cosine_similarity,
    distance_to_confidence,
    euclidean_distance,
    format_pgvector_literal,
    is_valid_arcface_vector,
    is_valid_facenet_vector,
    l2_normalize,
    parse_descriptor_json,
    similarity_to_confidence,
)
from app.domains.photos.reactions import (
    PhotoReactionSummary,
    build_reaction_summaries,
    resolve_reaction_actor,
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
    """Persist validated face descriptors (128-d FaceNet or 512-d ArcFace) for a photo."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")
    require_occasion_access(photo.occasionId, current_user, db)

    expected_dim = (
        ARCFACE_DIMENSION if payload.modelVersion == MODEL_ARCFACE_512 else FACENET_DIMENSION
    )
    for face in payload.faces:
        valid = (
            is_valid_arcface_vector(face.descriptor)
            if expected_dim == ARCFACE_DIMENSION
            else is_valid_facenet_vector(face.descriptor)
        )
        if not valid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"All descriptors must be valid {expected_dim}-d {payload.modelVersion} vectors"
                ),
            )

    if payload.replace:
        db.execute(delete(FaceDescriptor).where(FaceDescriptor.photoId == photo_id))

    saved_arcface: list[tuple[FaceDescriptor, list[float]]] = []
    for face in payload.faces:
        vec = (
            l2_normalize(face.descriptor)
            if payload.modelVersion == MODEL_ARCFACE_512
            else [float(v) for v in face.descriptor]
        )
        row = FaceDescriptor(
            photoId=photo_id,
            descriptor=json.dumps(vec),
            modelVersion=payload.modelVersion,
            x=float(face.x),
            y=float(face.y),
            width=float(face.width),
            height=float(face.height),
        )
        db.add(row)
        if payload.modelVersion == MODEL_ARCFACE_512:
            saved_arcface.append((row, vec))

    db.flush()
    if saved_arcface and db.bind is not None and db.bind.dialect.name == "postgresql":
        try:
            for row, vec in saved_arcface:
                db.execute(
                    text(
                        'UPDATE "FaceDescriptor" SET "embedding512" = CAST(:vec AS vector) '
                        "WHERE id = :fid"
                    ),
                    {"vec": format_pgvector_literal(vec), "fid": row.id},
                )
        except SQLAlchemyError:
            pass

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


@router.post("/occasions/{occasion_id}/index", response_model=EnqueueIndexResponse)
def enqueue_server_indexing(
    occasion_id: str,
    payload: ServerIndexRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EnqueueIndexResponse:
    """Enqueue server-side InsightFace ONNX indexing jobs for pending or all photos."""
    require_occasion_access(occasion_id, current_user, db)
    jobs = face_index_queue.enqueue_photos(
        db=db,
        occasion_id=occasion_id,
        photo_ids=payload.photoIds,
        reindex_all=payload.reindexAll,
    )
    snapshot = face_index_queue.build_status_snapshot(db, occasion_id)
    return EnqueueIndexResponse(
        queuedCount=len(jobs),
        snapshot=ServerIndexStatusResponse(**asdict(snapshot)),
    )


@router.get("/occasions/{occasion_id}/index/status", response_model=ServerIndexStatusResponse)
def get_server_indexing_status(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ServerIndexStatusResponse:
    """Return current server-side face indexing progress and job statuses."""
    require_occasion_access(occasion_id, current_user, db)
    snapshot = face_index_queue.build_status_snapshot(db, occasion_id)
    return ServerIndexStatusResponse(**asdict(snapshot))


@router.get("/occasions/{occasion_id}/index/stream")
async def stream_server_indexing_progress(
    occasion_id: str,
    token: str | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Stream real-time Server-Sent Events (SSE) for indexing jobs via JWT or studio token."""
    authorized = False
    if current_user is not None and get_occasion_access(occasion_id, current_user.id, db):
        authorized = True
    elif token:
        studio_user_id = verify_studio_media_token(token, occasion_id)
        if studio_user_id and get_occasion_access(occasion_id, studio_user_id, db):
            authorized = True

    if not authorized:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized stream")

    initial = asdict(face_index_queue.build_status_snapshot(db, occasion_id))
    loop = asyncio.get_running_loop()
    queue = face_index_queue.subscribe(occasion_id, loop)

    async def event_generator():
        try:
            yield f"data: {json.dumps({'type': 'snapshot', **initial})}\n\n"
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"data: {json.dumps(event)}\n\n"
                except TimeoutError:
                    yield ": heartbeat\n\n"
        finally:
            face_index_queue.unsubscribe(occasion_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def _match_arcface_photos(
    db: Session,
    occasion_id: str,
    indexed_photos: list[Photo],
    query_vec: list[float],
    min_similarity: float,
) -> list[tuple[Photo, float, int, MatchedFaceBox | None]]:
    """Find best matching indexed photos and winning face boxes via pgvector or cosine."""
    normalized_query = l2_normalize(query_vec)
    photos_by_id = {p.id: p for p in indexed_photos}
    if not photos_by_id:
        return []

    max_cosine_dist = 1.0 - min_similarity

    # Fast HNSW path when running on PostgreSQL with pgvector active
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        try:
            rows = db.execute(
                text(
                    """
                    SELECT DISTINCT ON (p.id)
                           p.id,
                           (f."embedding512" <=> CAST(:qvec AS vector)) AS cosine_dist,
                           f.x, f.y, f.width, f.height
                    FROM "FaceDescriptor" f
                    JOIN "Photo" p ON p.id = f."photoId"
                    WHERE p."occasionId" = :occ_id
                      AND p."faceProcessed" = true
                      AND f."modelVersion" = :model_ver
                      AND f."embedding512" IS NOT NULL
                      AND (f."embedding512" <=> CAST(:qvec AS vector)) <= :max_dist
                    ORDER BY p.id, cosine_dist ASC
                    """
                ),
                {
                    "qvec": format_pgvector_literal(normalized_query),
                    "occ_id": occasion_id,
                    "model_ver": MODEL_ARCFACE_512,
                    "max_dist": max_cosine_dist,
                },
            ).all()
            if rows:
                ordered = sorted(rows, key=lambda r: float(r[1]))
                return [
                    (
                        photos_by_id[pid],
                        float(dist),
                        similarity_to_confidence(1.0 - float(dist)),
                        MatchedFaceBox(x=float(fx), y=float(fy), width=float(fw), height=float(fh)),
                    )
                    for pid, dist, fx, fy, fw, fh in ordered
                    if pid in photos_by_id
                ]
        except SQLAlchemyError:
            db.rollback()

    # Portable Python cosine similarity fallback (SQLite or non-pgvector environments)
    descriptors = db.scalars(
        select(FaceDescriptor).where(
            FaceDescriptor.photoId.in_(list(photos_by_id.keys())),
            FaceDescriptor.modelVersion == MODEL_ARCFACE_512,
        )
    ).all()
    best_by_photo: dict[str, tuple[float, MatchedFaceBox]] = {}
    for row in descriptors:
        vec = parse_descriptor_json(row.descriptor, expected_dim=ARCFACE_DIMENSION)
        if vec is None:
            continue
        sim = cosine_similarity(normalized_query, vec)
        if sim >= min_similarity:
            prev = best_by_photo.get(row.photoId)
            if prev is None or sim > prev[0]:
                best_by_photo[row.photoId] = (
                    sim,
                    MatchedFaceBox(
                        x=float(row.x),
                        y=float(row.y),
                        width=float(row.width),
                        height=float(row.height),
                    ),
                )

    return [
        (photos_by_id[pid], 1.0 - sim, similarity_to_confidence(sim), box)
        for pid, (sim, box) in sorted(best_by_photo.items(), key=lambda kv: kv[1][0], reverse=True)
    ]


def _match_facenet_photos(
    db: Session,
    indexed_photos: list[Photo],
    query_vec: list[float],
    max_distance: float,
) -> list[tuple[Photo, float, int, MatchedFaceBox | None]]:
    photos_by_id = {p.id: p for p in indexed_photos}
    if not photos_by_id:
        return []

    descriptors = db.scalars(
        select(FaceDescriptor).where(
            FaceDescriptor.photoId.in_(list(photos_by_id.keys())),
            FaceDescriptor.modelVersion == MODEL_FACENET_128,
        )
    ).all()
    best_by_photo: dict[str, tuple[float, MatchedFaceBox]] = {}
    for row in descriptors:
        vec = parse_descriptor_json(row.descriptor, expected_dim=FACENET_DIMENSION)
        if vec is None:
            continue
        dist = euclidean_distance(query_vec, vec)
        if dist <= max_distance:
            prev = best_by_photo.get(row.photoId)
            if prev is None or dist < prev[0]:
                best_by_photo[row.photoId] = (
                    dist,
                    MatchedFaceBox(
                        x=float(row.x),
                        y=float(row.y),
                        width=float(row.width),
                        height=float(row.height),
                    ),
                )

    return [
        (photos_by_id[pid], dist, distance_to_confidence(dist), box)
        for pid, (dist, box) in sorted(best_by_photo.items(), key=lambda kv: kv[1][0])
    ]


def _finalize_match_response(
    db: Session,
    request: Request,
    occasion: Occasion,
    sensitivity: str,
    threshold: float,
    indexed_count: int,
    total_count: int,
    scored_matches: list[tuple[Photo, float, int, MatchedFaceBox | None]],
    current_user: User | None = None,
) -> FaceMatchResponse:
    actor_key, _ = resolve_reaction_actor(request, current_user)
    reactions_map = build_reaction_summaries(
        db,
        [photo.id for photo, _, _, _ in scored_matches],
        actor_key=actor_key,
        include_reactors=(current_user is not None),
    )
    matches = [
        MatchedPhotoItem(
            id=photo.id,
            fileName=photo.fileName,
            width=photo.width,
            height=photo.height,
            distance=round(dist, 4),
            confidence=confidence,
            matchedFace=face_box,
            thumbnailUrl=f"/api/v1/photos/{photo.id}/serve?type=thumb",
            serveUrl=f"/api/v1/photos/{photo.id}/serve",
            createdAt=to_iso(photo.createdAt) or "",
            reactionSummary=reactions_map.get(photo.id, PhotoReactionSummary()),
        )
        for photo, dist, confidence, face_box in scored_matches
    ]

    match_token = create_photo_access_token(occasion.id, [m.id for m in matches])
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
        sensitivity=sensitivity,
        threshold=threshold,
        matchToken=match_token,
        indexedPhotoCount=indexed_count,
        totalPhotoCount=total_count,
        matches=matches,
    )


@router.post("/face/match", response_model=FaceMatchResponse)
def match_guest_face(
    payload: FaceMatchRequest,
    request: Request,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> FaceMatchResponse:
    """Match a guest's embedding vector (128-d FaceNet or 512-d ArcFace) and mint matchToken."""
    is_arcface = len(payload.descriptor) == ARCFACE_DIMENSION
    if is_arcface:
        if not is_valid_arcface_vector(payload.descriptor):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid ArcFace descriptor: expected 512 finite floats",
            )
    elif not is_valid_facenet_vector(payload.descriptor):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid selfie descriptor: expected 128 finite signed floats",
        )

    occasion = require_active_public_occasion_by_code(payload.accessCode, db)
    require_occasion_circle_access_if_restricted(occasion, current_user, db)

    photos = list(
        db.scalars(
            select(Photo).where(Photo.occasionId == occasion.id).order_by(Photo.createdAt.desc())
        ).all()
    )
    indexed_photos = [p for p in photos if p.faceProcessed]

    if is_arcface:
        threshold = ARCFACE_SIMILARITY_THRESHOLDS[payload.sensitivity]
        scored = _match_arcface_photos(
            db, occasion.id, indexed_photos, payload.descriptor, threshold
        )
    else:
        threshold = FACE_MATCH_THRESHOLDS[payload.sensitivity]
        scored = _match_facenet_photos(db, indexed_photos, payload.descriptor, threshold)

    return _finalize_match_response(
        db=db,
        request=request,
        occasion=occasion,
        sensitivity=payload.sensitivity,
        threshold=threshold,
        indexed_count=len(indexed_photos),
        total_count=len(photos),
        scored_matches=scored,
        current_user=current_user,
    )


@router.post("/face/match-image", response_model=FaceMatchResponse)
async def match_guest_selfie_image(
    request: Request,
    accessCode: str = Form(min_length=1, max_length=32),
    sensitivity: Literal["strict", "balanced", "broad"] = Form(default="balanced"),
    file: UploadFile = File(...),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> FaceMatchResponse:
    """Extract selfie embedding server-side with InsightFace ONNX and match via pgvector."""
    occasion = require_active_public_occasion_by_code(accessCode, db)
    require_occasion_circle_access_if_restricted(occasion, current_user, db)

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty selfie image")

    try:
        primary_face = face_ai_engine.extract_primary_face(image_bytes)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unable to read selfie image: {exc}",
        ) from exc

    if primary_face is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "No clear face detected in selfie. Look directly at the camera in good lighting."
            ),
        )

    photos = list(
        db.scalars(
            select(Photo).where(Photo.occasionId == occasion.id).order_by(Photo.createdAt.desc())
        ).all()
    )
    indexed_photos = [p for p in photos if p.faceProcessed]
    threshold = ARCFACE_SIMILARITY_THRESHOLDS[sensitivity]
    scored = _match_arcface_photos(
        db, occasion.id, indexed_photos, primary_face.descriptor, threshold
    )

    return _finalize_match_response(
        db=db,
        request=request,
        occasion=occasion,
        sensitivity=sensitivity,
        threshold=threshold,
        indexed_count=len(indexed_photos),
        total_count=len(photos),
        scored_matches=scored,
        current_user=current_user,
    )


def _vectors_match_for_album(centroid: list[float], candidate: list[float]) -> bool:
    if len(centroid) != len(candidate):
        return False
    if len(centroid) == ARCFACE_DIMENSION:
        return cosine_similarity(centroid, candidate) >= SMART_ALBUM_ARCFACE_SIMILARITY
    return euclidean_distance(centroid, candidate) <= SMART_ALBUM_ASSIGN_THRESHOLD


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
        return ([album.coverPhotoId] if album.coverPhotoId else []), {}, {}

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


def _serialize_smart_albums(
    albums: list[SmartAlbum],
    indexed_photos: list[Photo],
    face_entries_by_photo: dict[str, list[tuple[list[float], MatchedFaceBox]]],
    face_count_by_photo: dict[str, int],
) -> list[SmartAlbumPublic]:
    results: list[SmartAlbumPublic] = []
    for album in albums:
        pids, boxes_by_photo, conf_by_photo = _album_photo_matches(
            album, indexed_photos, face_entries_by_photo, face_count_by_photo
        )
        cover_id = album.coverPhotoId or (pids[0] if pids else None)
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


def rebuild_occasion_smart_albums(occasion_id: str, db: Session) -> list[SmartAlbumPublic]:
    """Cluster indexed faces (512-d ArcFace or 128-d FaceNet) into Smart Albums."""
    indexed_photos, face_entries_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )

    # Prefer clustering 512-d ArcFace embeddings when present in the occasion
    has_arcface = any(
        len(v) == ARCFACE_DIMENSION
        for entries in face_entries_by_photo.values()
        for v, _ in entries
    )
    target_dim = ARCFACE_DIMENSION if has_arcface else FACENET_DIMENSION

    previous_custom_names: list[tuple[list[float], str]] = []
    for prev in db.scalars(select(SmartAlbum).where(SmartAlbum.occasionId == occasion_id)).all():
        if prev.type == "PERSON" and not re.match(r"^Person \d+$", prev.name):
            vec = parse_descriptor_json(prev.centroidDescriptor, expected_dim=target_dim)
            if vec is not None:
                previous_custom_names.append((vec, prev.name))

    clusters: list[dict] = []
    for photo in indexed_photos:
        for vec, _ in face_entries_by_photo.get(photo.id, []):
            if len(vec) != target_dim:
                continue
            best_cluster = None
            if target_dim == ARCFACE_DIMENSION:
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
                best_cluster["centroid"] = (
                    l2_normalize(sum_vec)
                    if target_dim == ARCFACE_DIMENSION
                    else [v / n for v in sum_vec]
                )
                best_cluster["photo_ids"].add(photo.id)

    db.execute(delete(SmartAlbum).where(SmartAlbum.occasionId == occasion_id))

    created: list[SmartAlbum] = []
    clusters.sort(key=lambda c: len(c["photo_ids"]), reverse=True)
    for idx, cluster in enumerate(clusters, start=1):
        name = f"Person {idx}"
        for prev_vec, prev_name in previous_custom_names:
            same = (
                cosine_similarity(cluster["centroid"], prev_vec) >= 0.60
                if target_dim == ARCFACE_DIMENSION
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


@router.get("/occasions/{occasion_id}/albums", response_model=list[SmartAlbumPublic])
def list_smart_albums(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SmartAlbumPublic]:
    """List Smart Albums for an occasion with resolved photo counts and cover thumbnails."""
    require_occasion_access(occasion_id, current_user, db)
    return list_occasion_smart_albums_public(occasion_id, db, auto_build=True)


@router.post("/occasions/{occasion_id}/albums", response_model=list[SmartAlbumPublic])
def generate_smart_albums(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SmartAlbumPublic]:
    """Cluster indexed faces (512-d ArcFace or 128-d FaceNet) into Smart Albums."""
    require_occasion_access(occasion_id, current_user, db)
    return rebuild_occasion_smart_albums(occasion_id, db)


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

    indexed_photos, face_entries_by_photo, face_count_by_photo = _load_occasion_face_context(
        occasion_id, db
    )
    return _serialize_smart_albums(
        [album], indexed_photos, face_entries_by_photo, face_count_by_photo
    )[0]
