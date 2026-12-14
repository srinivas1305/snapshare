"""Photo upload (multipart & R2 presign), streaming, and single/bulk deletion routes."""

from pathlib import Path

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    ensure_public_occasion_active,
    get_current_user,
    get_occasion_access,
    get_optional_user,
    has_approved_occasion_or_circle_access,
    require_occasion_access,
    to_iso,
)
from app.core.security import (
    create_studio_media_token,
    verify_group_media_token,
    verify_photo_access_token,
    verify_studio_media_token,
)
from app.core.storage import storage, transcode_to_display_jpeg
from app.domains.faces.jobs import face_index_queue
from app.domains.photos.reactions import (
    PhotoReactionSummary,
    PhotoReactionToggleRequest,
    PhotoReactionToggleResponse,
    build_reaction_summaries,
    require_photo_viewer_access,
    resolve_reaction_actor,
    resolve_reactor_display_name,
    toggle_photo_reaction,
)
from app.domains.photos.schemas import (
    ALLOWED_PHOTO_MIME_TYPES,
    BatchUploadResponse,
    BulkDeleteRequest,
    BulkDeleteResponse,
    CompleteUploadRequest,
    OccasionPhotoListResponse,
    PhotoFaceBox,
    PhotoPublic,
    PresignBatchRequest,
    PresignBatchResponse,
    PresignTarget,
    UploadErrorItem,
)
from app.models.db_models import FaceDescriptor, Occasion, Photo, SmartAlbum, User

router = APIRouter(tags=["Photos & Uploads"])


def serialize_photo(
    photo: Photo,
    face_count: int = 0,
    faces: list[PhotoFaceBox] | None = None,
    reaction_summary: PhotoReactionSummary | None = None,
) -> PhotoPublic:
    """Convert an ORM Photo into an API PhotoPublic schema."""
    return PhotoPublic(
        id=photo.id,
        fileName=photo.fileName,
        fileSize=photo.fileSize,
        mimeType=photo.mimeType,
        width=photo.width,
        height=photo.height,
        faceProcessed=photo.faceProcessed,
        faceCount=face_count,
        faces=faces or [],
        occasionId=photo.occasionId,
        uploadedById=photo.uploadedById,
        thumbnailUrl=f"/api/v1/photos/{photo.id}/serve?type=thumb",
        serveUrl=f"/api/v1/photos/{photo.id}/serve",
        createdAt=to_iso(photo.createdAt) or "",
        reactionSummary=reaction_summary or PhotoReactionSummary(),
    )


def _faces_by_photo(photo_ids: list[str], db: Session) -> dict[str, list[PhotoFaceBox]]:
    if not photo_ids:
        return {}
    rows = db.execute(
        select(
            FaceDescriptor.photoId,
            FaceDescriptor.x,
            FaceDescriptor.y,
            FaceDescriptor.width,
            FaceDescriptor.height,
        ).where(FaceDescriptor.photoId.in_(photo_ids))
    ).all()
    grouped: dict[str, list[PhotoFaceBox]] = {}
    for pid, x, y, w, h in rows:
        grouped.setdefault(pid, []).append(
            PhotoFaceBox(x=float(x), y=float(y), width=float(w), height=float(h))
        )
    return grouped


def _assert_can_delete_photo(photo: Photo, user: User, db: Session) -> None:
    access = get_occasion_access(photo.occasionId, user.id, db)
    if access is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to delete this photo",
        )
    if not access.is_owner and photo.uploadedById != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Editors can only delete photos they uploaded",
        )


@router.get("/occasions/{occasion_id}/photos", response_model=OccasionPhotoListResponse)
def list_occasion_photos(
    occasion_id: str,
    face_processed: bool | None = Query(default=None, alias="faceProcessed"),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionPhotoListResponse:
    """List catalog photos for studio management and indexing queues."""
    require_occasion_access(occasion_id, current_user, db)

    total = db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occasion_id)) or 0
    indexed_count = (
        db.scalar(
            select(func.count(Photo.id)).where(
                Photo.occasionId == occasion_id,
                Photo.faceProcessed.is_(True),
            )
        )
        or 0
    )

    stmt = select(Photo).where(Photo.occasionId == occasion_id)
    if face_processed is not None:
        stmt = stmt.where(Photo.faceProcessed.is_(face_processed))
    rows = db.scalars(stmt.order_by(Photo.createdAt.desc()).offset(offset).limit(limit)).all()

    photo_ids = [p.id for p in rows]
    faces_map = _faces_by_photo(photo_ids, db)
    reactions_map = build_reaction_summaries(
        db, photo_ids, actor_key=f"user:{current_user.id}", include_reactors=True
    )
    return OccasionPhotoListResponse(
        photos=[
            serialize_photo(
                p,
                len(faces_map.get(p.id, [])),
                faces_map.get(p.id),
                reactions_map.get(p.id),
            )
            for p in rows
        ],
        total=int(total),
        indexedCount=int(indexed_count),
        unindexedCount=max(0, int(total) - int(indexed_count)),
        mediaToken=create_studio_media_token(occasion_id, current_user.id),
    )


@router.post(
    "/occasions/{occasion_id}/photos",
    response_model=BatchUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_photos_multipart(
    occasion_id: str,
    files: list[UploadFile] = File(...),
    auto_index: bool = Query(default=False, alias="autoIndex"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BatchUploadResponse:
    """Upload one or more photos directly without blocking on face recognition."""
    require_occasion_access(occasion_id, current_user, db)
    settings = get_settings()

    uploaded: list[Photo] = []
    errors: list[UploadErrorItem] = []

    for upload in files:
        fname = Path(upload.filename or "photo.jpg").name
        content_type = (upload.content_type or "image/jpeg").lower()
        if content_type not in ALLOWED_PHOTO_MIME_TYPES:
            errors.append(UploadErrorItem(fileName=fname, error="Unsupported image MIME type"))
            continue

        data = await upload.read()
        if not data:
            errors.append(UploadErrorItem(fileName=fname, error="Empty file"))
            continue
        if len(data) > settings.max_file_size_bytes:
            errors.append(UploadErrorItem(fileName=fname, error="File exceeds maximum size limit"))
            continue

        stored = storage.save_photo(data=data, filename=fname, content_type=content_type)
        photo = Photo(
            fileName=fname,
            originalPath=stored.original_path,
            thumbnailPath=stored.thumbnail_path,
            fileSize=stored.file_size,
            mimeType=content_type,
            width=stored.width,
            height=stored.height,
            faceProcessed=False,
            occasionId=occasion_id,
            uploadedById=current_user.id,
        )
        db.add(photo)
        uploaded.append(photo)

    if not uploaded and errors:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=errors[0].error,
        )

    db.commit()
    for photo in uploaded:
        db.refresh(photo)

    if auto_index and settings.face_ai_enabled and uploaded:
        face_index_queue.enqueue_photos(
            db=db,
            occasion_id=occasion_id,
            photo_ids=[photo.id for photo in uploaded],
        )

    return BatchUploadResponse(
        uploaded=[serialize_photo(photo, 0) for photo in uploaded],
        errors=errors,
        mediaToken=create_studio_media_token(occasion_id, current_user.id),
    )


@router.post("/occasions/{occasion_id}/uploads/presign", response_model=PresignBatchResponse)
def create_presigned_upload_urls(
    occasion_id: str,
    payload: PresignBatchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PresignBatchResponse:
    """Issue short-lived direct-to-R2/S3 PUT URLs for mobile and web direct uploads."""
    require_occasion_access(occasion_id, current_user, db)
    settings = get_settings()

    targets: list[PresignTarget] = []
    for item in payload.files:
        ct = item.contentType.lower().strip()
        if ct not in ALLOWED_PHOTO_MIME_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported contentType '{item.contentType}' for {item.fileName}",
            )
        if item.fileSize > settings.max_file_size_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{item.fileName} exceeds maximum allowed file size",
            )
        try:
            presigned = storage.create_presigned_put(filename=item.fileName, content_type=ct)
        except RuntimeError as exc:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail=str(exc),
            ) from exc

        targets.append(
            PresignTarget(
                fileName=Path(item.fileName).name,
                key=presigned.key,
                uploadUrl=presigned.upload_url,
                method=presigned.method,
                headers={"Content-Type": presigned.content_type},
                expiresIn=presigned.expires_in,
            )
        )

    return PresignBatchResponse(targets=targets)


@router.post(
    "/occasions/{occasion_id}/uploads/complete",
    response_model=BatchUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
def complete_presigned_uploads(
    occasion_id: str,
    payload: CompleteUploadRequest,
    auto_index: bool = Query(default=False, alias="autoIndex"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BatchUploadResponse:
    """Finalize direct R2/S3 uploads: build 400x400 thumbnails and record Photo rows."""
    require_occasion_access(occasion_id, current_user, db)

    uploaded: list[Photo] = []
    errors: list[UploadErrorItem] = []

    for item in payload.items:
        fname = Path(item.fileName).name
        try:
            stored = storage.finalize_presigned_photo(
                original_key=item.key,
                content_type=item.contentType.lower(),
            )
        except (ValueError, FileNotFoundError) as exc:
            errors.append(UploadErrorItem(fileName=fname, error=str(exc)))
            continue

        photo = Photo(
            fileName=fname,
            originalPath=stored.original_path,
            thumbnailPath=stored.thumbnail_path,
            fileSize=stored.file_size,
            mimeType=item.contentType.lower(),
            width=stored.width,
            height=stored.height,
            faceProcessed=False,
            occasionId=occasion_id,
            uploadedById=current_user.id,
        )
        db.add(photo)
        uploaded.append(photo)

    if not uploaded and errors:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=errors[0].error)

    db.commit()
    for photo in uploaded:
        db.refresh(photo)

    if auto_index and get_settings().face_ai_enabled and uploaded:
        face_index_queue.enqueue_photos(
            db=db,
            occasion_id=occasion_id,
            photo_ids=[photo.id for photo in uploaded],
        )

    return BatchUploadResponse(
        uploaded=[serialize_photo(photo, 0) for photo in uploaded],
        errors=errors,
        mediaToken=create_studio_media_token(occasion_id, current_user.id),
    )


@router.delete("/photos/{photo_id}")
def delete_single_photo(
    photo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool | str]:
    """Delete a single photo from storage and database."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")

    _assert_can_delete_photo(photo, current_user, db)
    keys = [photo.originalPath]
    if photo.thumbnailPath:
        keys.append(photo.thumbnailPath)
    storage.delete_files(keys)

    db.execute(
        update(SmartAlbum).where(SmartAlbum.coverPhotoId == photo_id).values(coverPhotoId=None)
    )
    db.delete(photo)
    db.commit()
    return {"deleted": True, "id": photo_id}


@router.post("/photos/bulk-delete", response_model=BulkDeleteResponse)
def bulk_delete_photos(
    payload: BulkDeleteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BulkDeleteResponse:
    """Delete multiple selected photos and clean up originals and thumbnails."""
    unique_ids = list(dict.fromkeys(payload.photoIds))
    photos = list(db.scalars(select(Photo).where(Photo.id.in_(unique_ids))).all())
    if not photos:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No matching photos found"
        )

    for photo in photos:
        _assert_can_delete_photo(photo, current_user, db)

    keys: list[str] = []
    deleted_ids: list[str] = []
    for photo in photos:
        keys.append(photo.originalPath)
        if photo.thumbnailPath:
            keys.append(photo.thumbnailPath)
        deleted_ids.append(photo.id)
        db.delete(photo)

    if deleted_ids:
        db.execute(
            update(SmartAlbum)
            .where(SmartAlbum.coverPhotoId.in_(deleted_ids))
            .values(coverPhotoId=None)
        )
    storage.delete_files(keys)
    db.commit()
    return BulkDeleteResponse(deletedCount=len(deleted_ids), deletedIds=deleted_ids)


@router.get("/photos/{photo_id}/serve")
def serve_photo(
    photo_id: str,
    asset_type: str = Query(default="original", alias="type"),
    token: str | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> Response:
    """Serve original or thumbnail bytes when caller holds team access or valid matchToken."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")

    occ = db.get(Occasion, photo.occasionId)
    authorized = False
    if (
        current_user is not None
        and get_occasion_access(photo.occasionId, current_user.id, db) is not None
    ):
        authorized = True
    elif (
        current_user is not None
        and occ is not None
        and has_approved_occasion_or_circle_access(occ, current_user.id, db)
    ):
        ensure_public_occasion_active(occ)
        authorized = True
    elif token:
        studio_user_id = verify_studio_media_token(token, photo.occasionId)
        if studio_user_id and get_occasion_access(photo.occasionId, studio_user_id, db) is not None:
            authorized = True
        else:
            group_user_id = verify_group_media_token(token, photo.occasionId)
            if (
                group_user_id
                and occ is not None
                and has_approved_occasion_or_circle_access(occ, group_user_id, db)
            ) or verify_photo_access_token(token, photo.occasionId, photo_id) is not None:
                ensure_public_occasion_active(occ)
                authorized = True

    if not authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Valid face-match token or studio authentication required",
        )

    use_thumb = asset_type == "thumb" and bool(photo.thumbnailPath)
    key = photo.thumbnailPath if use_thumb and photo.thumbnailPath else photo.originalPath
    data = storage.get_file_bytes(key)
    fell_back_from_thumb = False
    if data is None and use_thumb:
        data = storage.get_file_bytes(photo.originalPath)
        fell_back_from_thumb = True
    if data is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image bytes not found")

    media_type = photo.mimeType or "image/jpeg"
    ext = Path(photo.originalPath).suffix.lower()
    is_heif = media_type.lower() in {"image/heic", "image/heif"} or ext in {".heic", ".heif"}
    out_filename = Path(photo.fileName).name

    if (
        use_thumb
        and not fell_back_from_thumb
        and photo.thumbnailPath
        and photo.thumbnailPath.endswith(".jpg")
    ):
        media_type = "image/jpeg"
    elif (asset_type in ("display", "thumb")) and is_heif:
        max_dim = 400 if asset_type == "thumb" else 2400
        converted = transcode_to_display_jpeg(data, max_dim=max_dim)
        if converted is not None:
            data = converted
            media_type = "image/jpeg"
            out_filename = f"{Path(photo.fileName).stem}.jpg"

    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Cache-Control": "private, max-age=3600",
            "Content-Disposition": f'inline; filename="{out_filename}"',
        },
    )


@router.get("/photos/{photo_id}/reactions", response_model=PhotoReactionSummary)
def get_photo_reactions(
    photo_id: str,
    request: Request,
    token: str | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PhotoReactionSummary:
    """Return emoji reaction counts and viewer state for a specific occasion photo."""
    photo, _ = require_photo_viewer_access(photo_id, token, current_user, db)
    actor_key, _ = resolve_reaction_actor(request, current_user)
    return build_reaction_summaries(
        db,
        [photo.id],
        actor_key=actor_key,
        include_reactors=(current_user is not None),
    ).get(photo.id, PhotoReactionSummary())


@router.post("/photos/{photo_id}/reactions", response_model=PhotoReactionToggleResponse)
def react_to_photo(
    photo_id: str,
    payload: PhotoReactionToggleRequest,
    request: Request,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> PhotoReactionToggleResponse:
    """Toggle a like or emoji reaction on a photo for an authorized viewer or group member."""
    photo, occ = require_photo_viewer_access(photo_id, payload.token, current_user, db)
    actor_key, user_id = resolve_reaction_actor(request, current_user)
    reactor_name = resolve_reactor_display_name(db, occ.id, current_user)
    return toggle_photo_reaction(
        db=db,
        occasion=occ,
        photo=photo,
        actor_key=actor_key,
        user_id=user_id,
        reactor_name=reactor_name,
        raw_emoji=payload.emoji,
    )
