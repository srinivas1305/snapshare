"""Analytics aggregation route for photographer studio insights."""

from collections import defaultdict
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user, require_occasion_access, to_iso
from app.core.security import create_studio_media_token
from app.domains.analytics.schemas import (
    ContributorMetric,
    DailyActivityPoint,
    OccasionAnalyticsResponse,
    RecentEventItem,
    TopPhotoMetric,
)
from app.models.db_models import (
    FaceDescriptor,
    Photo,
    PhotoDelivery,
    SmartAlbum,
    User,
    ViewEvent,
)

router = APIRouter(tags=["Analytics"])


@router.get("/occasions/{occasion_id}/analytics", response_model=OccasionAnalyticsResponse)
def get_occasion_analytics(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionAnalyticsResponse:
    """Return engagement metrics, 7-day activity trend, top photos, and shooter stats."""
    access = require_occasion_access(occasion_id, current_user, db)
    occ = access.occasion

    photos = list(db.scalars(select(Photo).where(Photo.occasionId == occasion_id)).all())
    photo_by_id = {p.id: p for p in photos}
    total_photos = len(photos)
    indexed_photos = sum(1 for p in photos if p.faceProcessed)
    total_storage_bytes = sum(p.fileSize for p in photos)

    total_faces = 0
    if photo_by_id:
        total_faces = (
            db.scalar(
                select(func.count(FaceDescriptor.id)).where(
                    FaceDescriptor.photoId.in_(list(photo_by_id.keys()))
                )
            )
            or 0
        )

    smart_album_count = (
        db.scalar(select(func.count(SmartAlbum.id)).where(SmartAlbum.occasionId == occasion_id))
        or 0
    )
    delivery_count = (
        db.scalar(
            select(func.count(PhotoDelivery.id)).where(PhotoDelivery.occasionId == occasion_id)
        )
        or 0
    )

    events = list(
        db.scalars(
            select(ViewEvent)
            .where(ViewEvent.occasionId == occasion_id)
            .order_by(ViewEvent.createdAt.desc())
        ).all()
    )

    counts_by_type: dict[str, int] = defaultdict(int)
    unique_ips: set[str] = set()
    photo_views_map: dict[str, int] = defaultdict(int)
    photo_downloads_map: dict[str, int] = defaultdict(int)

    today = datetime.now(UTC).date()
    days = [(today - timedelta(days=offset)).isoformat() for offset in range(6, -1, -1)]
    daily_buckets: dict[str, dict[str, int]] = {
        d: {"galleryViews": 0, "photoViews": 0, "downloads": 0, "faceMatches": 0, "shares": 0}
        for d in days
    }

    event_to_bucket = {
        "GALLERY_VIEW": "galleryViews",
        "PHOTO_VIEW": "photoViews",
        "DOWNLOAD": "downloads",
        "FACE_MATCH": "faceMatches",
        "SHARE": "shares",
    }

    for ev in events:
        counts_by_type[ev.eventType] += 1
        if ev.ipHash:
            unique_ips.add(ev.ipHash)
        if ev.photoId:
            if ev.eventType == "PHOTO_VIEW":
                photo_views_map[ev.photoId] += 1
            elif ev.eventType == "DOWNLOAD":
                photo_downloads_map[ev.photoId] += 1

        ev_date = (
            ev.createdAt.replace(tzinfo=UTC).date().isoformat()
            if ev.createdAt.tzinfo is None
            else ev.createdAt.astimezone(UTC).date().isoformat()
        )
        bucket_key = event_to_bucket.get(ev.eventType)
        if ev_date in daily_buckets and bucket_key is not None:
            daily_buckets[ev_date][bucket_key] += 1

    # Top photos ranked by downloads * 2 + views
    top_photo_rows: list[TopPhotoMetric] = []
    for pid, p in photo_by_id.items():
        v_cnt = photo_views_map.get(pid, 0)
        d_cnt = photo_downloads_map.get(pid, 0)
        if v_cnt == 0 and d_cnt == 0:
            continue
        top_photo_rows.append(
            TopPhotoMetric(
                photoId=pid,
                fileName=p.fileName,
                thumbnailUrl=f"/api/v1/photos/{pid}/serve?type=thumb",
                views=v_cnt,
                downloads=d_cnt,
                totalScore=(d_cnt * 2) + v_cnt,
            )
        )
    top_photo_rows.sort(key=lambda item: item.totalScore, reverse=True)

    # Contributor breakdown
    photos_per_user: dict[str, int] = defaultdict(int)
    bytes_per_user: dict[str, int] = defaultdict(int)
    for p in photos:
        photos_per_user[p.uploadedById] += 1
        bytes_per_user[p.uploadedById] += p.fileSize

    uploader_ids = list(photos_per_user.keys())
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(uploader_ids))).all()}
        if uploader_ids
        else {}
    )
    contributors = [
        ContributorMetric(
            userId=uid,
            name=users_by_id[uid].name if uid in users_by_id else "Photographer",
            email=users_by_id[uid].email if uid in users_by_id else "",
            photoCount=photos_per_user[uid],
            totalBytes=bytes_per_user[uid],
        )
        for uid in sorted(uploader_ids, key=lambda u: photos_per_user[u], reverse=True)
    ]

    return OccasionAnalyticsResponse(
        occasionId=occ.id,
        occasionName=occ.name,
        mediaToken=create_studio_media_token(occ.id, current_user.id),
        totalPhotos=total_photos,
        indexedPhotos=indexed_photos,
        totalFaces=int(total_faces),
        totalStorageBytes=total_storage_bytes,
        smartAlbumCount=int(smart_album_count),
        deliveryCount=int(delivery_count),
        uniqueVisitors=len(unique_ips),
        galleryViews=counts_by_type["GALLERY_VIEW"],
        photoViews=counts_by_type["PHOTO_VIEW"],
        downloads=counts_by_type["DOWNLOAD"],
        faceMatches=counts_by_type["FACE_MATCH"],
        qrScans=counts_by_type["QR_SCAN"],
        shares=counts_by_type["SHARE"],
        dailyActivity=[DailyActivityPoint(date=day, **daily_buckets[day]) for day in days],
        topPhotos=top_photo_rows[:8],
        contributors=contributors,
        recentEvents=[
            RecentEventItem(
                id=ev.id,
                eventType=ev.eventType,
                photoId=ev.photoId,
                createdAt=to_iso(ev.createdAt) or "",
            )
            for ev in events[:20]
        ],
    )
