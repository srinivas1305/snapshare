"""Face indexing, InsightFace/pgvector matching, background jobs, SSE, and Smart Albums."""

import asyncio
import json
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
from app.domains.faces.smart_albums import (
    _load_occasion_face_context,
    _serialize_smart_albums,
    list_occasion_smart_albums_public,
    rebuild_occasion_smart_albums,
)
from app.domains.faces.vector import (
    ARCFACE_DIMENSION,
    ARCFACE_SIMILARITY_THRESHOLDS,
    FACE_MATCH_THRESHOLDS,
    FACENET_DIMENSION,
    MODEL_ARCFACE_512,
    MODEL_FACENET_128,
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
