"""Occasion group invite links, guest join requests by name, and approved group gallery."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    ensure_group_invite_code,
    ensure_public_occasion_active,
    generate_unique_group_invite_code,
    get_approved_group_member,
    get_current_user,
    get_occasion_access,
    get_optional_user,
    is_occasion_expired,
    logo_public_url,
    require_occasion_access,
    resolve_frontend_base_url,
    resolved_expires_at,
    to_iso,
)
from app.core.security import create_group_media_token, create_studio_media_token
from app.domains.groups.notifications import send_group_notifications_for_occasion
from app.domains.groups.schemas import (
    GroupGalleryPhotoItem,
    GroupGalleryResponse,
    GroupInvitePreviewResponse,
    GroupInviteRotateResponse,
    GroupJoinRequestCreate,
    GroupMemberPublic,
    GroupNotificationPublic,
    GroupNotifyRequest,
    GroupNotifyResponse,
    GroupRequestReviewAction,
    MyGroupSummary,
    NotificationListResponse,
    OccasionGroupManageResponse,
)
from app.models.db_models import (
    FaceDescriptor,
    GroupNotification,
    Occasion,
    OccasionGroupMember,
    Photo,
    User,
    utcnow,
)

router = APIRouter(tags=["Occasion Groups"])


def _typed_status(raw: str) -> Literal["PENDING", "APPROVED", "DECLINED"]:
    if raw == "APPROVED":
        return "APPROVED"
    if raw == "DECLINED":
        return "DECLINED"
    return "PENDING"


def _serialize_member(row: OccasionGroupMember, user: User | None) -> GroupMemberPublic:
    return GroupMemberPublic(
        id=row.id,
        occasionId=row.occasionId,
        userId=row.userId,
        userName=user.name if user else row.requestedName,
        userEmail=user.email if user else "",
        requestedName=row.requestedName,
        note=row.note,
        status=_typed_status(row.status),
        createdAt=to_iso(row.createdAt) or "",
        reviewedAt=to_iso(row.reviewedAt),
    )


def _occasion_counts(occ_id: str, db: Session) -> tuple[int, int]:
    total = db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occ_id)) or 0
    indexed = (
        db.scalar(
            select(func.count(Photo.id)).where(
                Photo.occasionId == occ_id,
                Photo.faceProcessed.is_(True),
            )
        )
        or 0
    )
    return int(total), int(indexed)


@router.get("/groups/invite/{invite_code}", response_model=GroupInvitePreviewResponse)
def get_group_invite_preview(
    invite_code: str,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> GroupInvitePreviewResponse:
    """Preview an occasion group invitation before creating an account or requesting access."""
    occ = db.scalar(select(Occasion).where(Occasion.groupInviteCode == invite_code.strip().upper()))
    if occ is None or not occ.isActive:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group invite link not found or inactive",
        )

    owner = db.get(User, occ.userId)
    total, indexed = _occasion_counts(occ.id, db)

    is_team = False
    my_membership: GroupMemberPublic | None = None
    if current_user is not None:
        is_team = get_occasion_access(occ.id, current_user.id, db) is not None
        member_row = db.scalar(
            select(OccasionGroupMember).where(
                OccasionGroupMember.occasionId == occ.id,
                OccasionGroupMember.userId == current_user.id,
            )
        )
        if member_row is not None:
            my_membership = _serialize_member(member_row, current_user)

    return GroupInvitePreviewResponse(
        occasionId=occ.id,
        name=occ.name,
        description=occ.description,
        date=to_iso(occ.date) or "",
        expiresAt=to_iso(resolved_expires_at(occ)),
        isExpired=is_occasion_expired(occ),
        brandName=occ.brandName,
        accentColor=occ.accentColor,
        logoUrl=logo_public_url(occ.logoUrl),
        photographerBio=occ.photographerBio,
        ownerName=owner.name if owner else "Studio Host",
        photoCount=total,
        faceProcessedCount=indexed,
        inviteCode=occ.groupInviteCode or invite_code.strip().upper(),
        isStudioTeam=is_team,
        myMembership=my_membership,
    )


@router.post(
    "/groups/invite/{invite_code}/request",
    response_model=GroupMemberPublic,
    status_code=status.HTTP_201_CREATED,
)
def request_to_join_group(
    invite_code: str,
    payload: GroupJoinRequestCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupMemberPublic:
    """Send a guest request (with name) to join an occasion group."""
    occ = db.scalar(select(Occasion).where(Occasion.groupInviteCode == invite_code.strip().upper()))
    occ = ensure_public_occasion_active(occ)

    if get_occasion_access(occ.id, current_user.id, db) is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have studio access to this occasion",
        )

    requested_name = (payload.name if payload.name is not None else current_user.name).strip()
    if not requested_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your name is required so the host can approve your request",
        )
    clean_note = payload.note.strip() if payload.note else None

    existing = db.scalar(
        select(OccasionGroupMember).where(
            OccasionGroupMember.occasionId == occ.id,
            OccasionGroupMember.userId == current_user.id,
        )
    )
    if existing is not None:
        if existing.status == "APPROVED":
            return _serialize_member(existing, current_user)
        existing.requestedName = requested_name
        existing.note = clean_note
        if existing.status == "DECLINED":
            existing.status = "PENDING"
            existing.reviewedById = None
            existing.reviewedAt = None
        db.commit()
        db.refresh(existing)
        return _serialize_member(existing, current_user)

    member = OccasionGroupMember(
        occasionId=occ.id,
        userId=current_user.id,
        requestedName=requested_name,
        note=clean_note,
        status="PENDING",
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return _serialize_member(member, current_user)


@router.get("/groups/mine", response_model=list[MyGroupSummary])
def list_my_groups(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MyGroupSummary]:
    """List occasion groups requested or joined by the authenticated guest."""
    rows = db.scalars(
        select(OccasionGroupMember)
        .where(OccasionGroupMember.userId == current_user.id)
        .order_by(OccasionGroupMember.updatedAt.desc())
    ).all()

    items: list[MyGroupSummary] = []
    for row in rows:
        occ = db.get(Occasion, row.occasionId)
        if occ is None or not occ.isActive:
            continue
        owner = db.get(User, occ.userId)
        total, indexed = _occasion_counts(occ.id, db)
        expired = is_occasion_expired(occ)

        preview_urls: list[str] = []
        media_token: str | None = None
        if row.status == "APPROVED" and not expired:
            preview_ids = list(
                db.scalars(
                    select(Photo.id)
                    .where(Photo.occasionId == occ.id)
                    .order_by(Photo.createdAt.desc())
                    .limit(4)
                ).all()
            )
            preview_urls = [f"/api/v1/photos/{pid}/serve?type=thumb" for pid in preview_ids]
            media_token = create_group_media_token(occ.id, current_user.id)

        items.append(
            MyGroupSummary(
                membershipId=row.id,
                occasionId=occ.id,
                occasionName=occ.name,
                occasionDate=to_iso(occ.date) or "",
                expiresAt=to_iso(resolved_expires_at(occ)),
                isExpired=expired,
                accessCode=occ.accessCode,
                inviteCode=occ.groupInviteCode,
                brandName=occ.brandName,
                accentColor=occ.accentColor,
                logoUrl=logo_public_url(occ.logoUrl),
                ownerName=owner.name if owner else "Studio Host",
                status=_typed_status(row.status),
                requestedName=row.requestedName,
                photoCount=total,
                faceProcessedCount=indexed,
                previewThumbnailUrls=preview_urls,
                mediaToken=media_token,
            )
        )
    return items


@router.get("/groups/{occasion_id}/gallery", response_model=GroupGalleryResponse)
def get_group_gallery(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupGalleryResponse:
    """Return full occasion photo catalog to approved group members (or studio team)."""
    occ = db.get(Occasion, occasion_id)
    if occ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Occasion not found")

    is_team = get_occasion_access(occasion_id, current_user.id, db) is not None
    membership_row = get_approved_group_member(occasion_id, current_user.id, db)

    if not is_team and membership_row is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Group host approval is required to browse all occasion photos",
        )

    if not is_team:
        occ = ensure_public_occasion_active(occ)

    rows = list(
        db.scalars(
            select(Photo).where(Photo.occasionId == occasion_id).order_by(Photo.createdAt.desc())
        ).all()
    )
    photo_ids = [p.id for p in rows]
    face_counts: dict[str, int] = {}
    if photo_ids:
        for pid, cnt in db.execute(
            select(FaceDescriptor.photoId, func.count(FaceDescriptor.id))
            .where(FaceDescriptor.photoId.in_(photo_ids))
            .group_by(FaceDescriptor.photoId)
        ).all():
            face_counts[str(pid)] = int(cnt)

    indexed_count = sum(1 for p in rows if p.faceProcessed)
    media_token = (
        create_studio_media_token(occ.id, current_user.id)
        if is_team
        else create_group_media_token(occ.id, current_user.id)
    )

    return GroupGalleryResponse(
        id=occ.id,
        name=occ.name,
        description=occ.description,
        date=to_iso(occ.date) or "",
        expiresAt=to_iso(resolved_expires_at(occ)),
        isExpired=is_occasion_expired(occ),
        accessCode=occ.accessCode,
        brandName=occ.brandName,
        accentColor=occ.accentColor,
        logoUrl=logo_public_url(occ.logoUrl),
        photographerBio=occ.photographerBio,
        photoCount=len(rows),
        faceProcessedCount=indexed_count,
        mediaToken=media_token,
        isStudioTeam=is_team,
        membership=_serialize_member(membership_row, current_user) if membership_row else None,
        photos=[
            GroupGalleryPhotoItem(
                id=p.id,
                fileName=p.fileName,
                width=p.width,
                height=p.height,
                faceProcessed=p.faceProcessed,
                faceCount=face_counts.get(p.id, 0),
                thumbnailUrl=f"/api/v1/photos/{p.id}/serve?type=thumb",
                serveUrl=f"/api/v1/photos/{p.id}/serve",
                createdAt=to_iso(p.createdAt) or "",
            )
            for p in rows
        ],
    )


@router.get("/occasions/{occasion_id}/group", response_model=OccasionGroupManageResponse)
def manage_occasion_group(
    occasion_id: str,
    request: Request,
    search: str | None = Query(default=None),
    status_filter: Literal["PENDING", "APPROVED", "DECLINED"] | None = Query(
        default=None, alias="status"
    ),
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OccasionGroupManageResponse:
    """Return shareable group invite link and join requests filterable by guest name."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    occ = access.occasion
    invite_code = ensure_group_invite_code(occ, db)
    frontend_base = resolve_frontend_base_url(request, base_url)
    invite_url = f"{frontend_base}/join/{invite_code}"

    rows = list(
        db.scalars(
            select(OccasionGroupMember)
            .where(OccasionGroupMember.occasionId == occ.id)
            .order_by(OccasionGroupMember.createdAt.desc())
        ).all()
    )

    pending_count = sum(1 for r in rows if r.status == "PENDING")
    approved_count = sum(1 for r in rows if r.status == "APPROVED")
    declined_count = sum(1 for r in rows if r.status == "DECLINED")

    user_ids = [r.userId for r in rows]
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )

    query_text = (search or "").strip().lower()
    priority = {"PENDING": 0, "APPROVED": 1, "DECLINED": 2}
    filtered: list[OccasionGroupMember] = []
    for r in rows:
        if status_filter and r.status != status_filter:
            continue
        u = users_by_id.get(r.userId)
        if query_text:
            haystack = " ".join(
                [r.requestedName, u.name if u else "", u.email if u else "", r.note or ""]
            ).lower()
            if query_text not in haystack:
                continue
        filtered.append(r)

    filtered.sort(key=lambda r: priority.get(r.status, 9))

    sent_count = (
        db.scalar(
            select(func.count(GroupNotification.id)).where(GroupNotification.occasionId == occ.id)
        )
        or 0
    )

    return OccasionGroupManageResponse(
        occasionId=occ.id,
        inviteCode=invite_code,
        inviteUrl=invite_url,
        pendingCount=pending_count,
        approvedCount=approved_count,
        declinedCount=declined_count,
        notificationAt=to_iso(occ.notificationAt),
        notificationMessage=occ.notificationMessage,
        notificationSentAt=to_iso(occ.notificationSentAt),
        sentNotificationsCount=int(sent_count),
        members=[_serialize_member(r, users_by_id.get(r.userId)) for r in filtered],
    )


@router.post("/occasions/{occasion_id}/group/rotate", response_model=GroupInviteRotateResponse)
def rotate_occasion_group_invite(
    occasion_id: str,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupInviteRotateResponse:
    """Regenerate the group invite code, invalidating prior invite URLs."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    occ = access.occasion
    occ.groupInviteCode = generate_unique_group_invite_code(db)
    db.commit()
    db.refresh(occ)
    frontend_base = resolve_frontend_base_url(request, base_url)
    return GroupInviteRotateResponse(
        inviteCode=occ.groupInviteCode,
        inviteUrl=f"{frontend_base}/join/{occ.groupInviteCode}",
    )


@router.patch(
    "/occasions/{occasion_id}/group/requests/{member_id}",
    response_model=GroupMemberPublic,
)
def review_group_join_request(
    occasion_id: str,
    member_id: str,
    payload: GroupRequestReviewAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupMemberPublic:
    """Accept or decline a guest group join request (occasion owner only)."""
    require_occasion_access(occasion_id, current_user, db, owner_only=True)
    member = db.scalar(
        select(OccasionGroupMember).where(
            OccasionGroupMember.id == member_id,
            OccasionGroupMember.occasionId == occasion_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Join request not found")

    member.status = "APPROVED" if payload.action == "approve" else "DECLINED"
    member.reviewedById = current_user.id
    member.reviewedAt = utcnow()
    db.commit()
    db.refresh(member)

    user = db.get(User, member.userId)
    return _serialize_member(member, user)


@router.delete("/occasions/{occasion_id}/group/members/{member_id}")
def remove_occasion_group_member(
    occasion_id: str,
    member_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Remove an approved member or pending request from the occasion group."""
    require_occasion_access(occasion_id, current_user, db, owner_only=True)
    member = db.scalar(
        select(OccasionGroupMember).where(
            OccasionGroupMember.id == member_id,
            OccasionGroupMember.occasionId == occasion_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group member not found")

    db.delete(member)
    db.commit()
    return {"removed": True}


@router.post("/occasions/{occasion_id}/group/notify", response_model=GroupNotifyResponse)
def notify_occasion_group_members(
    occasion_id: str,
    request: Request,
    payload: GroupNotifyRequest | None = None,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupNotifyResponse:
    """Trigger an immediate notification to all approved members in the occasion group."""
    access = require_occasion_access(occasion_id, current_user, db, owner_only=True)
    occ = ensure_public_occasion_active(access.occasion)
    frontend_base = resolve_frontend_base_url(request, base_url)
    created, notified_names, email_count = send_group_notifications_for_occasion(
        db=db,
        occasion=occ,
        trigger_type="MANUAL",
        target_base_url=frontend_base,
        custom_message=payload.message if payload else None,
    )
    return GroupNotifyResponse(
        sentCount=len(created),
        emailSentCount=email_count,
        notifiedNames=notified_names,
        triggeredAt=to_iso(utcnow()) or "",
    )


@router.get("/notifications", response_model=NotificationListResponse)
def list_my_notifications(
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationListResponse:
    """Return latest group reminders and updates for the authenticated user."""
    unread_count = (
        db.scalar(
            select(func.count(GroupNotification.id)).where(
                GroupNotification.userId == current_user.id,
                GroupNotification.readAt.is_(None),
            )
        )
        or 0
    )
    rows = list(
        db.scalars(
            select(GroupNotification)
            .where(GroupNotification.userId == current_user.id)
            .order_by(GroupNotification.createdAt.desc())
            .limit(limit)
        ).all()
    )
    occ_ids = list({r.occasionId for r in rows})
    occs_by_id = (
        {o.id: o for o in db.scalars(select(Occasion).where(Occasion.id.in_(occ_ids))).all()}
        if occ_ids
        else {}
    )

    items = [
        GroupNotificationPublic(
            id=r.id,
            occasionId=r.occasionId,
            occasionName=occs_by_id[r.occasionId].name if r.occasionId in occs_by_id else "",
            title=r.title,
            message=r.message,
            triggerType=r.triggerType,
            emailSent=r.emailSent,
            targetUrl=f"/groups/{r.occasionId}",
            readAt=to_iso(r.readAt),
            createdAt=to_iso(r.createdAt) or "",
        )
        for r in rows
    ]
    return NotificationListResponse(unreadCount=int(unread_count), notifications=items)


@router.patch("/notifications/{notification_id}/read", response_model=GroupNotificationPublic)
def mark_notification_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupNotificationPublic:
    """Mark one notification as read by the recipient user."""
    notif = db.scalar(
        select(GroupNotification).where(
            GroupNotification.id == notification_id,
            GroupNotification.userId == current_user.id,
        )
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    if notif.readAt is None:
        notif.readAt = utcnow()
        db.commit()
        db.refresh(notif)
    occ = db.get(Occasion, notif.occasionId)
    return GroupNotificationPublic(
        id=notif.id,
        occasionId=notif.occasionId,
        occasionName=occ.name if occ else "",
        title=notif.title,
        message=notif.message,
        triggerType=notif.triggerType,
        emailSent=notif.emailSent,
        targetUrl=f"/groups/{notif.occasionId}",
        readAt=to_iso(notif.readAt),
        createdAt=to_iso(notif.createdAt) or "",
    )


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Mark all unread notifications as read for the authenticated user."""
    unread = list(
        db.scalars(
            select(GroupNotification).where(
                GroupNotification.userId == current_user.id,
                GroupNotification.readAt.is_(None),
            )
        ).all()
    )
    now = utcnow()
    for row in unread:
        row.readAt = now
    db.commit()
    return {"markedRead": len(unread)}
