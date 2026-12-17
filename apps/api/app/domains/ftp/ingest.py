"""Shared Camera FTP authentication, RAW filtering, validation, and photo ingest."""

import io
from dataclasses import dataclass
from pathlib import Path

import pillow_heif
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import verify_password
from app.core.storage import storage
from app.domains.faces.jobs import face_index_queue
from app.models.db_models import CameraFtpCredential, Occasion, Photo, utcnow

pillow_heif.register_heif_opener()

EXTENSION_MIME_MAP = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".avif": "image/avif",
}


@dataclass(frozen=True)
class CameraIngestOutcome:
    """Outcome of processing a single image pushed from a camera FTP client."""

    status: str  # uploaded | duplicate | skipped_raw | rejected
    file_name: str
    photo_id: str | None = None
    duplicate: bool = False
    skipped_raw: bool = False
    queued_for_ai: bool = False
    message: str = "OK"


def resolve_camera_photo_mime(filename: str) -> str | None:
    """Return image MIME type if filename is a supported web/AI camera JPEG/HEIC/PNG/WebP/AVIF."""
    ext = Path(filename).suffix.lower()
    return EXTENSION_MIME_MAP.get(ext)


def authenticate_camera_ftp(
    db: Session,
    username: str,
    password: str,
) -> CameraFtpCredential | None:
    """Authenticate an enabled per-occasion camera FTP login."""
    clean_user = username.strip()
    if not clean_user or not password:
        return None
    cred = db.scalar(select(CameraFtpCredential).where(CameraFtpCredential.username == clean_user))
    if cred is None or not cred.enabled:
        return None
    occ = db.get(Occasion, cred.occasionId)
    if occ is None or not occ.isActive:
        return None
    if not verify_password(password, cred.passwordHash):
        return None
    return cred


def ingest_camera_photo(
    db: Session,
    cred_id: str,
    filename: str,
    data: bytes,
    client_ip: str | None = None,
) -> CameraIngestOutcome:
    """Validate, store, deduplicate, and enqueue Face AI indexing for one camera FTP upload."""
    cred = db.get(CameraFtpCredential, cred_id)
    if cred is None or not cred.enabled:
        return CameraIngestOutcome(
            status="rejected",
            file_name=Path(filename).name or "unknown",
            message="Camera FTP access disabled",
        )

    occasion = db.get(Occasion, cred.occasionId)
    if occasion is None or not occasion.isActive:
        return CameraIngestOutcome(
            status="rejected",
            file_name=Path(filename).name or "unknown",
            message="Occasion is inactive",
        )

    safe_name = Path(filename.replace("\\", "/")).name.strip() or "camera_shot.jpg"
    settings = get_settings()

    if not data:
        cred.failedCount += 1
        db.commit()
        return CameraIngestOutcome(
            status="rejected",
            file_name=safe_name,
            message="Empty image payload",
        )

    if len(data) > settings.max_file_size_bytes:
        cred.failedCount += 1
        db.commit()
        return CameraIngestOutcome(
            status="rejected",
            file_name=safe_name,
            message="File exceeds maximum upload limit",
        )

    mime_type = resolve_camera_photo_mime(safe_name)
    if mime_type is None:
        if cred.ignoreRawFiles:
            cred.rawSkippedCount += 1
            cred.lastClientIp = client_ip or cred.lastClientIp
            db.commit()
            return CameraIngestOutcome(
                status="skipped_raw",
                file_name=safe_name,
                skipped_raw=True,
                message=f"Ignored RAW/sidecar file {safe_name}",
            )
        cred.failedCount += 1
        db.commit()
        return CameraIngestOutcome(
            status="rejected",
            file_name=safe_name,
            message=f"Unsupported file type {safe_name}",
        )

    # Verify image bytes decode before storing so truncated camera transfers fail safely.
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError):
        cred.failedCount += 1
        db.commit()
        return CameraIngestOutcome(
            status="rejected",
            file_name=safe_name,
            message=f"Corrupted or unreadable image bytes in {safe_name}",
        )

    existing = db.scalar(
        select(Photo).where(
            Photo.occasionId == occasion.id,
            Photo.fileName == safe_name,
            Photo.fileSize == len(data),
        )
    )
    if existing is not None:
        cred.lastFileName = safe_name
        cred.lastClientIp = client_ip or cred.lastClientIp
        db.commit()
        return CameraIngestOutcome(
            status="duplicate",
            file_name=safe_name,
            photo_id=existing.id,
            duplicate=True,
            message=f"Already in catalog: {safe_name}",
        )

    stored = storage.save_photo(data=data, filename=safe_name, content_type=mime_type)
    photo = Photo(
        fileName=safe_name,
        originalPath=stored.original_path,
        thumbnailPath=stored.thumbnail_path,
        fileSize=stored.file_size,
        mimeType=mime_type,
        width=stored.width,
        height=stored.height,
        faceProcessed=False,
        occasionId=occasion.id,
        uploadedById=cred.createdById,
    )
    db.add(photo)
    cred.uploadedCount += 1
    cred.lastFileName = safe_name
    cred.lastClientIp = client_ip or cred.lastClientIp
    cred.lastUploadAt = utcnow()
    db.commit()
    db.refresh(photo)

    queued_for_ai = False
    if cred.autoIndex and settings.face_ai_enabled:
        jobs = face_index_queue.enqueue_photos(
            db=db,
            occasion_id=occasion.id,
            photo_ids=[photo.id],
        )
        queued_for_ai = len(jobs) > 0
    else:
        face_index_queue.notify_catalog_changed(occasion.id, db)

    return CameraIngestOutcome(
        status="uploaded",
        file_name=safe_name,
        photo_id=photo.id,
        queued_for_ai=queued_for_ai,
        message=f"Uploaded {safe_name}",
    )
