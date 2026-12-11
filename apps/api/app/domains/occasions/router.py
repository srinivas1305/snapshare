"""Occasions CRUD, studio branding, QR generation, and multi-photographer collaboration."""

import base64
import io
from pathlib import Path

import qrcode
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
from PIL import UnidentifiedImageError
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    compute_expires_at,
    ensure_group_invite_code,
    ensure_public_occasion_active,
    ensure_utc,
    generate_unique_group_invite_code,
    get_approved_circle_member,
    get_current_user,
    get_occasion_access,
    has_approved_occasion_or_circle_access,
    is_occasion_circle_restricted,
    is_occasion_expired,
    logo_public_url,
    require_occasion_access,
    resolve_frontend_base_url,
    resolved_expires_at,
    sync_user_collaborations,
    to_iso,
)
from app.core.security import create_studio_media_token, generate_access_code
from app.core.storage import storage
from app.domains.occasions.invitations import (
    OccasionRsvpRequest,
    OccasionRsvpSummary,
    build_occasion_rsvp_summary,
    post_circle_occasion_invite_message,
    seed_occasion_invitations_for_circle,
    send_rsvp_response_notification,
)
from app.domains.occasions.locations import (
    LocationResolveLinkRequest,
    LocationResolveLinkResponse,
    LocationSuggestion,
    LocationSuggestResponse,
    build_google_maps_url,
    resolve_location_link_or_coords,
    reverse_geocode_location,
    search_location_suggestions_with_meta,
)
from app.domains.occasions.schemas import (
    CollaborationActionRequest,
    CollaborationInviteItem,
    CollaboratorInviteRequest,
    CollaboratorPublic,
    LogoUploadResponse,
    OccasionCreateRequest,
    OccasionQrResponse,
    OccasionSummary,
    OccasionUpdateRequest,
)
from app.models.db_models import (
    Circle,
    Collaborator,
    GroupNotification,
    Occasion,
    OccasionGroupMember,
    OccasionInvitation,
    Photo,
    User,
    utcnow,
)

router = APIRouter(tags=["Occasions & Collaborators"])

ALLOWED_LOGO_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}
MAX_LOGO_BYTES = 5 * 1024 * 1024  # 5 MB


def _serialize_occasion(
    occasion: Occasion,
    role: str,
    acting_user_id: str,
    db: Session,
) -> OccasionSummary:
    photo_count = (
        db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occasion.id)) or 0
    )
    face_processed_count = (
        db.scalar(
            select(func.count(Photo.id)).where(
                Photo.occasionId == occasion.id,
                Photo.faceProcessed.is_(True),
            )
        )
        or 0
    )
    collab_count = (
        db.scalar(
            select(func.count(Collaborator.id)).where(
                Collaborator.occasionId == occasion.id,
                Collaborator.status == "ACCEPTED",
            )
        )
        or 0
    )
    pending_group_count = (
        db.scalar(
            select(func.count(OccasionGroupMember.id)).where(
                OccasionGroupMember.occasionId == occasion.id,
                OccasionGroupMember.status == "PENDING",
            )
        )
        or 0
    )
    preview_ids = list(
        db.scalars(
            select(Photo.id)
            .where(Photo.occasionId == occasion.id)
            .order_by(Photo.createdAt.desc())
            .limit(4)
        ).all()
    )
    typed_role = "OWNER" if role == "OWNER" else "EDITOR"
    expires_at = resolved_expires_at(occasion)
    invite_code = ensure_group_invite_code(occasion, db)
    circle_name = (
        db.scalar(select(Circle.name).where(Circle.id == occasion.circleId))
        if occasion.circleId
        else None
    )
    return OccasionSummary(
        id=occasion.id,
        name=occasion.name,
        description=occasion.description,
        venueName=occasion.venueName,
        venueAddress=occasion.venueAddress,
        venueLat=occasion.venueLat,
        venueLng=occasion.venueLng,
        venuePlaceId=occasion.venuePlaceId,
        venueMapUrl=build_google_maps_url(
            venue_name=occasion.venueName,
            venue_address=occasion.venueAddress,
            lat=occasion.venueLat,
            lng=occasion.venueLng,
            place_id=occasion.venuePlaceId,
        ),
        date=to_iso(occasion.date) or "",
        durationDays=occasion.durationDays,
        expiresAt=to_iso(expires_at),
        isExpired=is_occasion_expired(occasion),
        notificationAt=to_iso(occasion.notificationAt),
        notificationMessage=occasion.notificationMessage,
        notificationSentAt=to_iso(occasion.notificationSentAt),
        accessCode=occasion.accessCode,
        groupInviteCode=invite_code,
        isActive=occasion.isActive,
        brandName=occasion.brandName,
        accentColor=occasion.accentColor,
        logoUrl=logo_public_url(occasion.logoUrl),
        photographerBio=occasion.photographerBio,
        slideshowEnabled=occasion.slideshowEnabled,
        slideshowInterval=occasion.slideshowInterval,
        circleId=occasion.circleId,
        circleName=circle_name,
        groupRestricted=is_occasion_circle_restricted(occasion),
        userId=occasion.userId,
        role=typed_role,
        isOwner=(typed_role == "OWNER"),
        photoCount=int(photo_count),
        faceProcessedCount=int(face_processed_count),
        collaboratorCount=int(collab_count),
        pendingGroupRequestCount=int(pending_group_count),
        previewThumbnailUrls=[f"/api/v1/photos/{pid}/serve?type=thumb" for pid in preview_ids],
        mediaToken=create_studio_media_token(occasion.id, acting_user_id),
        createdAt=to_iso(occasion.createdAt) or "",
        updatedAt=to_iso(occasion.updatedAt) or "",
    )


def _unique_access_code(db: Session) -> str:
    for _ in range(10):
        code = generate_access_code(8)
        exists = db.scalar(select(Occasion.id).where(Occasion.accessCode == code))
        if exists is None:
            return code
    raise HTTPException(status_code=500, detail="Unable to allocate unique access code")


@router.get("/locations/suggest", response_model=LocationSuggestResponse)
def suggest_venue_locations(
    q: str = Query(min_length=2, max_length=500),
    limit: int = Query(default=6, ge=1, le=10),
    lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    lng: float | None = Query(default=None, ge=-180.0, le=180.0),
    countryCode: str | None = Query(default=None, min_length=2, max_length=2),
    lang: str = Query(default="en", min_length=2, max_length=16),
    current_user: User = Depends(get_current_user),
) -> LocationSuggestResponse:
    """Return ranked, location-biased venue and address suggestions with Google Maps links."""
    _ = current_user
    return search_location_suggestions_with_meta(
        q,
        limit=limit,
        lat=lat,
        lng=lng,
        country_code=countryCode,
        lang=lang,
    )


@router.get("/locations/reverse", response_model=LocationSuggestion)
def reverse_venue_location(
    lat: float = Query(ge=-90.0, le=90.0),
    lng: float = Query(ge=-180.0, le=180.0),
    lang: str = Query(default="en", min_length=2, max_length=16),
    current_user: User = Depends(get_current_user),
) -> LocationSuggestion:
    """Resolve map pin coordinates into a formatted venue street address."""
    _ = current_user
    return reverse_geocode_location(lat, lng, lang=lang)


@router.post("/locations/resolve-link", response_model=LocationResolveLinkResponse)
def resolve_venue_link(
    payload: LocationResolveLinkRequest,
    current_user: User = Depends(get_current_user),
) -> LocationResolveLinkResponse:
    """Resolve pasted Google/Apple/OSM Maps URLs or coordinates into a pinned venue."""
    _ = current_user
    return resolve_location_link_or_coords(payload.urlOrCoords, lang=payload.lang)


@router.get("/occasions", response_model=list[OccasionSummary])
def list_occasions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OccasionSummary]:
    """List occasions owned by or shared with the authenticated photographer."""
    sync_user_collaborations(current_user.id, current_user.email, db)

    owned = db.scalars(
        select(Occasion)
        .where(Occasion.userId == current_user.id)
        .order_by(Occasion.createdAt.desc())
    ).all()

    accepted_collabs = db.scalars(
        select(Collaborator).where(
            Collaborator.userId == current_user.id,
            Collaborator.status == "ACCEPTED",
        )
    ).all()
    collab_role_by_occasion = {c.occasionId: c.role for c in accepted_collabs}
    owned_ids = {occ.id for occ in owned}

    shared_ids = [oid for oid in collab_role_by_occasion if oid not in owned_ids]
    shared: list[Occasion] = []
    if shared_ids:
        shared = list(
            db.scalars(
                select(Occasion)
                .where(Occasion.id.in_(shared_ids))
                .order_by(Occasion.createdAt.desc())
            ).all()
        )

    result = [_serialize_occasion(occ, "OWNER", current_user.id, db) for occ in owned]
    result.extend(
        _serialize_occasion(occ, collab_role_by_occasion.get(occ.id, "EDITOR"), current_user.id, db)
        for occ in shared
    )
    result.sort(key=lambda item: item.createdAt, reverse=True)
    return result


@router.post("/occasions", response_model=OccasionSummary, status_code=status.HTTP_201_CREATED)
def create_occasion(
    payload: OccasionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionSummary:
    """Create a new event occasion with a unique guest access code."""
    clean_circle_id = payload.circleId.strip() if payload.circleId else None
    target_circle: Circle | None = None
    if clean_circle_id:
        target_circle = db.get(Circle, clean_circle_id)
        if target_circle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Group not found",
            )
        circle_member = get_approved_circle_member(target_circle.id, current_user.id, db)
        is_creator = target_circle.createdById == current_user.id
        is_admin = is_creator or (circle_member is not None and circle_member.role == "ADMIN")
        if not is_creator and circle_member is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must be an approved member of this group to create an occasion in it",
            )
        if not is_admin and not target_circle.allowMemberOccasions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only group admins can create occasions in this group",
            )

    occasion = Occasion(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        venueName=payload.venueName.strip() if payload.venueName else None,
        venueAddress=payload.venueAddress.strip() if payload.venueAddress else None,
        venueLat=payload.venueLat,
        venueLng=payload.venueLng,
        venuePlaceId=payload.venuePlaceId.strip() if payload.venuePlaceId else None,
        date=payload.date,
        durationDays=payload.durationDays,
        expiresAt=compute_expires_at(payload.date, payload.durationDays),
        notificationAt=ensure_utc(payload.notificationAt) if payload.notificationAt else None,
        notificationMessage=(
            payload.notificationMessage.strip() if payload.notificationMessage else None
        ),
        accessCode=_unique_access_code(db),
        groupInviteCode=generate_unique_group_invite_code(db),
        brandName=payload.brandName.strip() if payload.brandName else None,
        accentColor=payload.accentColor,
        photographerBio=payload.photographerBio.strip() if payload.photographerBio else None,
        slideshowEnabled=payload.slideshowEnabled,
        slideshowInterval=payload.slideshowInterval,
        userId=current_user.id,
        circleId=target_circle.id if target_circle else None,
        groupRestricted=bool(target_circle is not None),
    )
    db.add(occasion)
    db.flush()

    if target_circle is not None:
        notified_uids = seed_occasion_invitations_for_circle(
            db, occasion, target_circle, current_user.id
        )
        post_circle_occasion_invite_message(db, target_circle.id, occasion, current_user)
        for uid in notified_uids:
            db.add(
                GroupNotification(
                    occasionId=occasion.id,
                    userId=uid,
                    title=f"{target_circle.name} · Occasion invite",
                    message=(
                        f"{current_user.name} invited you to {occasion.name} in "
                        f"{target_circle.name}."
                    ),
                    triggerType="CIRCLE_OCCASION",
                    targetUrl=f"/circles/{target_circle.id}?tab=chat",
                    emailSent=False,
                )
            )

    db.commit()
    db.refresh(occasion)
    return _serialize_occasion(occasion, "OWNER", current_user.id, db)


@router.get("/occasions/{occasion_id}", response_model=OccasionSummary)
def get_occasion(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionSummary:
    """Fetch full details and statistics for an accessible occasion."""
    access = require_occasion_access(occasion_id, current_user, db)
    return _serialize_occasion(access.occasion, access.role, current_user.id, db)


@router.patch("/occasions/{occasion_id}", response_model=OccasionSummary)
def update_occasion(
    occasion_id: str,
    payload: OccasionUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionSummary:
    """Update occasion metadata; owner-only fields enforce OWNER role."""
    access = require_occasion_access(occasion_id, current_user, db)
    occ = access.occasion
    fields_set = payload.model_fields_set

    owner_only_fields_sent = any(
        field in fields_set
        for field in (
            "durationDays",
            "notificationAt",
            "notificationMessage",
            "venueName",
            "venueAddress",
            "venueLat",
            "venueLng",
            "venuePlaceId",
        )
    ) or any(
        val is not None
        for val in (
            payload.brandName,
            payload.accentColor,
            payload.photographerBio,
            payload.slideshowEnabled,
            payload.slideshowInterval,
            payload.isActive,
        )
    )
    if owner_only_fields_sent and not access.is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Only occasion owners can change branding, status, expiry, "
                "venue location, notifications, or slideshow settings"
            ),
        )

    if payload.name is not None:
        occ.name = payload.name.strip()
    if payload.description is not None:
        occ.description = payload.description.strip() or None
    if "venueName" in fields_set:
        occ.venueName = payload.venueName.strip() if payload.venueName else None
    if "venueAddress" in fields_set:
        occ.venueAddress = payload.venueAddress.strip() if payload.venueAddress else None
    if "venueLat" in fields_set:
        occ.venueLat = payload.venueLat
    if "venueLng" in fields_set:
        occ.venueLng = payload.venueLng
    if "venuePlaceId" in fields_set:
        occ.venuePlaceId = payload.venuePlaceId.strip() if payload.venuePlaceId else None
    if payload.date is not None:
        occ.date = payload.date
    if "durationDays" in fields_set:
        occ.durationDays = payload.durationDays
    if payload.date is not None or "durationDays" in fields_set:
        occ.expiresAt = compute_expires_at(occ.date, occ.durationDays)
    if "notificationAt" in fields_set:
        next_notify_at = ensure_utc(payload.notificationAt) if payload.notificationAt else None
        prev_notify_at = ensure_utc(occ.notificationAt) if occ.notificationAt else None
        if next_notify_at != prev_notify_at:
            occ.notificationSentAt = None
        occ.notificationAt = next_notify_at
    if "notificationMessage" in fields_set:
        occ.notificationMessage = (
            payload.notificationMessage.strip() if payload.notificationMessage else None
        )
    if payload.isActive is not None:
        occ.isActive = payload.isActive
    if payload.brandName is not None:
        occ.brandName = payload.brandName.strip() or None
    if payload.accentColor is not None:
        occ.accentColor = payload.accentColor
    if payload.photographerBio is not None:
        occ.photographerBio = payload.photographerBio.strip() or None
    if payload.slideshowEnabled is not None:
        occ.slideshowEnabled = payload.slideshowEnabled
    if payload.slideshowInterval is not None:
        occ.slideshowInterval = payload.slideshowInterval

    db.commit()
    db.refresh(occ)
    return _serialize_occasion(occ, access.role, current_user.id, db)


@router.delete("/occasions/{occasion_id}")
def delete_occasion(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Delete an occasion, all cascaded records, and all underlying stored files."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    occ = access.occasion

    keys_to_delete: list[str] = []
    if occ.logoUrl:
        keys_to_delete.append(occ.logoUrl)
    for photo in db.scalars(select(Photo).where(Photo.occasionId == occ.id)).all():
        keys_to_delete.append(photo.originalPath)
        if photo.thumbnailPath:
            keys_to_delete.append(photo.thumbnailPath)

    storage.delete_files(keys_to_delete)
    db.delete(occ)
    db.commit()
    return {"deleted": True}


@router.get("/occasions/{occasion_id}/qr", response_model=OccasionQrResponse)
def get_occasion_qr(
    occasion_id: str,
    request: Request,
    output_format: str = Query(default="json", alias="format"),
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate a high-contrast QR code for the occasion's guest gallery URL."""
    access = require_occasion_access(occasion_id, current_user, db)
    frontend_base = resolve_frontend_base_url(request, base_url)
    guest_url = f"{frontend_base}/gallery/{access.occasion.accessCode}"

    img = qrcode.make(guest_url, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    if output_format == "png":
        return Response(content=png_bytes, media_type="image/png")

    encoded = base64.b64encode(png_bytes).decode("ascii")
    return OccasionQrResponse(
        accessCode=access.occasion.accessCode,
        guestUrl=guest_url,
        qrDataUrl=f"data:image/png;base64,{encoded}",
    )


@router.post("/occasions/{occasion_id}/logo", response_model=LogoUploadResponse)
async def upload_occasion_logo(
    occasion_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LogoUploadResponse:
    """Upload and normalize a <=256px transparent PNG branding logo for an occasion."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    if (file.content_type or "").lower() not in ALLOWED_LOGO_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Logo must be a PNG, JPEG, or WebP image",
        )

    data = await file.read()
    if len(data) > MAX_LOGO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Logo must be 5 MB or smaller",
        )

    try:
        new_key = storage.save_logo(data)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}") from exc

    if access.occasion.logoUrl:
        storage.delete_files([access.occasion.logoUrl])

    access.occasion.logoUrl = new_key
    db.commit()
    db.refresh(access.occasion)
    return LogoUploadResponse(logoUrl=logo_public_url(access.occasion.logoUrl) or "")


@router.delete("/occasions/{occasion_id}/logo")
def delete_occasion_logo(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Remove an occasion's custom studio logo from DB and storage."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    if access.occasion.logoUrl:
        storage.delete_files([access.occasion.logoUrl])
        access.occasion.logoUrl = None
        db.commit()
    return {"removed": True}


@router.get("/logos/{file_name}")
def serve_logo(file_name: str) -> Response:
    """Publicly serve normalized studio logo marks referenced in guest galleries."""
    safe_name = Path(file_name).name
    data = storage.get_file_bytes(f"logos/{safe_name}")
    if data is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Logo not found")
    return Response(
        content=data,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.get("/occasions/{occasion_id}/collaborators", response_model=list[CollaboratorPublic])
def list_occasion_collaborators(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CollaboratorPublic]:
    """List invited and active collaborators for an occasion."""
    require_occasion_access(occasion_id, current_user, db)
    rows = db.scalars(
        select(Collaborator)
        .where(Collaborator.occasionId == occasion_id)
        .order_by(Collaborator.createdAt.asc())
    ).all()
    user_ids = [r.userId for r in rows if r.userId]
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )
    return [
        CollaboratorPublic(
            id=row.id,
            occasionId=row.occasionId,
            userId=row.userId,
            invitedEmail=row.invitedEmail,
            role=row.role,
            status=row.status,
            userName=users_by_id[row.userId].name if row.userId in users_by_id else None,
            createdAt=to_iso(row.createdAt) or "",
        )
        for row in rows
    ]


@router.post(
    "/occasions/{occasion_id}/collaborators",
    response_model=CollaboratorPublic,
    status_code=status.HTTP_201_CREATED,
)
def invite_collaborator(
    occasion_id: str,
    payload: CollaboratorInviteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollaboratorPublic:
    """Invite a co-photographer to an occasion by email (OWNER only)."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    invited_email = payload.email.strip().lower()

    if invited_email == current_user.email.strip().lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already own this occasion",
        )

    existing = db.scalar(
        select(Collaborator).where(
            Collaborator.occasionId == occasion_id,
            Collaborator.invitedEmail == invited_email,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email has already been invited to the occasion",
        )

    existing_user = db.scalar(select(User).where(User.email == invited_email))
    collab = Collaborator(
        occasionId=access.occasion.id,
        userId=existing_user.id if existing_user else None,
        invitedEmail=invited_email,
        role=payload.role,
        status="PENDING",
    )
    db.add(collab)
    db.commit()
    db.refresh(collab)
    return CollaboratorPublic(
        id=collab.id,
        occasionId=collab.occasionId,
        userId=collab.userId,
        invitedEmail=collab.invitedEmail,
        role=collab.role,
        status=collab.status,
        userName=existing_user.name if existing_user else None,
        createdAt=to_iso(collab.createdAt) or "",
    )


@router.delete("/occasions/{occasion_id}/collaborators/{collab_id}")
def remove_collaborator(
    occasion_id: str,
    collab_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Revoke a collaborator invitation or remove an active collaborator (OWNER only)."""
    require_occasion_access(occasion_id, current_user, db, owner_only=True)
    collab = db.scalar(
        select(Collaborator).where(
            Collaborator.id == collab_id,
            Collaborator.occasionId == occasion_id,
        )
    )
    if collab is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collaborator not found")
    db.delete(collab)
    db.commit()
    return {"removed": True}


@router.get("/collaborations", response_model=list[CollaborationInviteItem])
def list_my_collaborations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CollaborationInviteItem]:
    """List pending and active collaboration invitations for the authenticated user."""
    sync_user_collaborations(current_user.id, current_user.email, db)
    rows = db.scalars(
        select(Collaborator)
        .where(
            or_(
                Collaborator.userId == current_user.id,
                Collaborator.invitedEmail == current_user.email.strip().lower(),
            )
        )
        .order_by(Collaborator.createdAt.desc())
    ).all()

    items: list[CollaborationInviteItem] = []
    for row in rows:
        occ = db.get(Occasion, row.occasionId)
        if occ is None:
            continue
        owner = db.get(User, occ.userId)
        items.append(
            CollaborationInviteItem(
                id=row.id,
                occasionId=occ.id,
                occasionName=occ.name,
                occasionDate=to_iso(occ.date) or "",
                accessCode=occ.accessCode,
                ownerName=owner.name if owner else "Studio Owner",
                ownerEmail=owner.email if owner else "",
                role=row.role,
                status=row.status,
                createdAt=to_iso(row.createdAt) or "",
            )
        )
    return items


@router.patch("/collaborations/{collab_id}", response_model=CollaborationInviteItem)
def respond_to_collaboration(
    collab_id: str,
    payload: CollaborationActionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollaborationInviteItem:
    """Accept or decline a collaboration invitation."""
    collab = db.get(Collaborator, collab_id)
    if collab is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found")

    email_match = collab.invitedEmail == current_user.email.strip().lower()
    if collab.userId != current_user.id and not email_match:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your invitation")

    collab.userId = current_user.id
    collab.status = "ACCEPTED" if payload.action == "accept" else "DECLINED"
    db.commit()
    db.refresh(collab)

    occ = db.get(Occasion, collab.occasionId)
    owner = db.get(User, occ.userId) if occ else None
    return CollaborationInviteItem(
        id=collab.id,
        occasionId=collab.occasionId,
        occasionName=occ.name if occ else "",
        occasionDate=(to_iso(occ.date) if occ else "") or "",
        accessCode=occ.accessCode if occ else "",
        ownerName=owner.name if owner else "Studio Owner",
        ownerEmail=owner.email if owner else "",
        role=collab.role,
        status=collab.status,
        createdAt=to_iso(collab.createdAt) or "",
    )


def _require_rsvp_access(
    occasion_id: str, current_user: User, db: Session
) -> tuple[Occasion, bool]:
    occ = db.get(Occasion, occasion_id)
    if occ is None or not occ.isActive:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Occasion not found or inactive",
        )
    is_team = get_occasion_access(occ.id, current_user.id, db) is not None
    if is_team:
        return occ, True
    if not has_approved_occasion_or_circle_access(occ, current_user.id, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only approved group members can view or respond to this occasion invite",
        )
    occ = ensure_public_occasion_active(occ)
    return occ, False


@router.get("/occasions/{occasion_id}/rsvps", response_model=OccasionRsvpSummary)
def get_occasion_rsvps(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionRsvpSummary:
    """List RSVP counts, accepted attendees, and invite breakdown for a Group occasion."""
    occ, _ = _require_rsvp_access(occasion_id, current_user, db)
    return build_occasion_rsvp_summary(db, occ, current_user.id)


@router.post("/occasions/{occasion_id}/rsvp", response_model=OccasionRsvpSummary)
def respond_occasion_rsvp(
    occasion_id: str,
    payload: OccasionRsvpRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionRsvpSummary:
    """Accept or decline (with optional note) a Group occasion invitation."""
    occ, _ = _require_rsvp_access(occasion_id, current_user, db)
    clean_note = payload.note.strip() if payload.note and payload.note.strip() else None

    row = db.scalar(
        select(OccasionInvitation).where(
            OccasionInvitation.occasionId == occ.id,
            OccasionInvitation.userId == current_user.id,
        )
    )
    if row is None:
        row = OccasionInvitation(
            occasionId=occ.id,
            userId=current_user.id,
            status=payload.status,
            note=clean_note,
            respondedAt=utcnow(),
        )
        db.add(row)
    else:
        row.status = payload.status
        row.note = clean_note
        row.respondedAt = utcnow()

    db.commit()
    send_rsvp_response_notification(db, occ, current_user, payload.status, clean_note)
    return build_occasion_rsvp_summary(db, occ, current_user.id)
