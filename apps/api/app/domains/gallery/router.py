"""Public guest gallery, slideshow feed, authorized ZIP/single downloads, and events."""

import re
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    ensure_public_occasion_active,
    get_occasion_access,
    get_optional_user,
    has_approved_occasion_or_circle_access,
    is_occasion_circle_restricted,
    logo_public_url,
    require_active_public_occasion_by_code,
    require_occasion_circle_access_if_restricted,
    resolved_expires_at,
    to_iso,
)
from app.core.security import create_photo_access_token, hash_ip, verify_photo_access_token
from app.core.storage import storage
from app.domains.gallery.schemas import (
    DownloadRequest,
    EventRecordRequest,
    GalleryPhotoItem,
    GalleryResponse,
)
from app.domains.occasions.locations import build_google_maps_url
from app.domains.photos.reactions import (
    PhotoReactionSummary,
    build_reaction_summaries,
    resolve_reaction_actor,
)
from app.models.db_models import Circle, Occasion, Photo, User, ViewEvent

router = APIRouter(tags=["Public Gallery & Downloads"])


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return slug or "snapshare-gallery"


@router.get("/gallery/{access_code}", response_model=GalleryResponse)
def get_public_gallery(
    access_code: str,
    request: Request,
    mode: str | None = Query(default=None),
    since: datetime | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> GalleryResponse:
    """Return guest gallery metadata; hide catalog photos unless slideshow or team-authorized."""
    occ = require_active_public_occasion_by_code(access_code, db)
    require_occasion_circle_access_if_restricted(occ, current_user, db)

    total_count = db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occ.id)) or 0
    indexed_count = (
        db.scalar(
            select(func.count(Photo.id)).where(
                Photo.occasionId == occ.id,
                Photo.faceProcessed.is_(True),
            )
        )
        or 0
    )

    is_team = (
        current_user is not None and get_occasion_access(occ.id, current_user.id, db) is not None
    )
    allow_slideshow = mode == "slideshow" and occ.slideshowEnabled

    photos: list[GalleryPhotoItem] = []
    slideshow_token: str | None = None

    if is_team or allow_slideshow:
        stmt = select(Photo).where(Photo.occasionId == occ.id)
        if since is not None:
            since_utc = since.replace(tzinfo=UTC) if since.tzinfo is None else since.astimezone(UTC)
            stmt = stmt.where(Photo.createdAt > since_utc)
        rows = list(db.scalars(stmt.order_by(Photo.createdAt.asc())).all())
        actor_key, _ = resolve_reaction_actor(request, current_user)
        reactions_map = build_reaction_summaries(
            db,
            [p.id for p in rows],
            actor_key=actor_key,
            include_reactors=(current_user is not None),
        )
        photos = [
            GalleryPhotoItem(
                id=p.id,
                fileName=p.fileName,
                width=p.width,
                height=p.height,
                thumbnailUrl=f"/api/v1/photos/{p.id}/serve?type=thumb",
                serveUrl=f"/api/v1/photos/{p.id}/serve",
                createdAt=to_iso(p.createdAt) or "",
                reactionSummary=reactions_map.get(p.id, PhotoReactionSummary()),
            )
            for p in rows
        ]
        if allow_slideshow and rows:
            slideshow_token = create_photo_access_token(occ.id, [p.id for p in rows])

    circle_name = (
        db.scalar(select(Circle.name).where(Circle.id == occ.circleId)) if occ.circleId else None
    )

    return GalleryResponse(
        id=occ.id,
        name=occ.name,
        description=occ.description,
        venueName=occ.venueName,
        venueAddress=occ.venueAddress,
        venueLat=occ.venueLat,
        venueLng=occ.venueLng,
        venuePlaceId=occ.venuePlaceId,
        venueMapUrl=build_google_maps_url(
            venue_name=occ.venueName,
            venue_address=occ.venueAddress,
            lat=occ.venueLat,
            lng=occ.venueLng,
            place_id=occ.venuePlaceId,
        ),
        date=to_iso(occ.date) or "",
        durationDays=occ.durationDays,
        expiresAt=to_iso(resolved_expires_at(occ)),
        accessCode=occ.accessCode,
        isActive=occ.isActive,
        brandName=occ.brandName,
        accentColor=occ.accentColor,
        logoUrl=logo_public_url(occ.logoUrl),
        photographerBio=occ.photographerBio,
        slideshowEnabled=occ.slideshowEnabled,
        slideshowInterval=occ.slideshowInterval,
        circleId=occ.circleId,
        circleName=circle_name,
        groupRestricted=is_occasion_circle_restricted(occ),
        photoCount=int(total_count),
        faceProcessedCount=int(indexed_count),
        slideshowToken=slideshow_token,
        photos=photos,
    )


@router.post("/gallery/{access_code}/download")
def download_gallery_photos(
    access_code: str,
    payload: DownloadRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Download single photo or zero-compression ZIP archive of authorized photos."""
    occ = db.scalar(select(Occasion).where(Occasion.accessCode == access_code.strip().upper()))
    if occ is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Gallery not found or inactive",
        )
    requested_ids = list(dict.fromkeys(payload.photoIds))

    is_team = (
        current_user is not None and get_occasion_access(occ.id, current_user.id, db) is not None
    )
    require_occasion_circle_access_if_restricted(occ, current_user, db)
    is_group_member = current_user is not None and has_approved_occasion_or_circle_access(
        occ, current_user.id, db
    )
    if not is_team:
        ensure_public_occasion_active(occ)
    if not (is_team or is_group_member):
        allowed_ids = verify_photo_access_token(payload.token, occ.id)
        if allowed_ids is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Valid face-match token required for downloads",
            )
        allowed_set = set(allowed_ids)
        if any(pid not in allowed_set for pid in requested_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Download includes photos not matched to your selfie token",
            )

    photos = list(
        db.scalars(
            select(Photo).where(
                Photo.occasionId == occ.id,
                Photo.id.in_(requested_ids),
            )
        ).all()
    )
    if not photos:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No matching photos found"
        )

    client_ip = request.client.host if request.client else None
    ip_h = hash_ip(client_ip)
    ua = (request.headers.get("user-agent") or "")[:300] or None
    for photo in photos:
        db.add(
            ViewEvent(
                occasionId=occ.id,
                photoId=photo.id,
                eventType="DOWNLOAD",
                ipHash=ip_h,
                userAgent=ua,
            )
        )
    db.commit()

    if len(photos) == 1:
        photo = photos[0]
        data = storage.get_file_bytes(photo.originalPath)
        if data is None:
            raise HTTPException(status_code=404, detail="Photo asset missing from storage")
        safe_name = Path(photo.fileName).name
        return Response(
            content=data,
            media_type=photo.mimeType or "application/octet-stream",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
        )

    with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as tmp:
        tmp_path = Path(tmp.name)

    used_names: dict[str, int] = {}
    with zipfile.ZipFile(tmp_path, mode="w", compression=zipfile.ZIP_STORED) as zf:
        for photo in photos:
            data = storage.get_file_bytes(photo.originalPath)
            if data is None:
                continue
            base = Path(photo.fileName).name
            count = used_names.get(base, 0)
            used_names[base] = count + 1
            arcname = base if count == 0 else f"{Path(base).stem}_{count}{Path(base).suffix}"
            zf.writestr(arcname, data)

    background_tasks.add_task(tmp_path.unlink, True)
    archive_name = f"{_slugify(occ.name)}-photos.zip"
    return FileResponse(
        path=tmp_path,
        media_type="application/zip",
        filename=archive_name,
        background=background_tasks,
    )


@router.post("/gallery/{access_code}/events", status_code=status.HTTP_201_CREATED)
def record_gallery_event(
    access_code: str,
    payload: EventRecordRequest,
    request: Request,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict[str, str | bool]:
    """Record a public guest engagement or QR/share analytics event."""
    occ = require_active_public_occasion_by_code(access_code, db)
    require_occasion_circle_access_if_restricted(occ, current_user, db)
    client_ip = request.client.host if request.client else None
    event = ViewEvent(
        occasionId=occ.id,
        photoId=payload.photoId,
        eventType=payload.eventType,
        ipHash=hash_ip(client_ip),
        userAgent=(request.headers.get("user-agent") or "")[:300] or None,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return {"recorded": True, "id": event.id}
