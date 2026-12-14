"""Occasion group invite links, guest join requests by name, group chat, and gallery."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    OccasionAccess,
    ensure_group_invite_code,
    ensure_public_occasion_active,
    generate_unique_group_invite_code,
    get_approved_circle_member,
    get_approved_group_member,
    get_current_user,
    get_occasion_access,
    get_optional_user,
    is_occasion_circle_restricted,
    is_occasion_expired,
    logo_public_url,
    require_occasion_access,
    require_occasion_circle_access_if_restricted,
    resolve_frontend_base_url,
    resolved_expires_at,
    to_iso,
)
from app.core.security import create_group_media_token, create_studio_media_token
from app.domains.faces.router import list_occasion_smart_albums_public
from app.domains.groups.notifications import (
    is_user_muted_for_occasion,
    send_chat_message_notifications,
    send_group_notifications_for_occasion,
    set_user_notification_mute,
)
from app.domains.groups.schemas import (
    GroupChatListResponse,
    GroupChatMessageCreate,
    GroupChatMessagePublic,
    GroupGalleryPhotoItem,
    GroupGalleryResponse,
    GroupInvitePreviewResponse,
    GroupInviteRotateResponse,
    GroupJoinRequestCreate,
    GroupMemberPublic,
    GroupNotificationPreferenceResponse,
    GroupNotificationPreferenceUpdate,
    GroupNotificationPublic,
    GroupNotifyRequest,
    GroupNotifyResponse,
    GroupRequestReviewAction,
    MyGroupSummary,
    NotificationListResponse,
    OccasionGroupManageResponse,
)
from app.domains.occasions.invitations import build_occasion_rsvp_summary
from app.domains.occasions.locations import build_google_maps_url
from app.domains.photos.reaction_schemas import PhotoReactionSummary
from app.domains.photos.reactions import build_reaction_summaries
from app.models.db_models import (
    Circle,
    CircleMember,
    CircleNotification,
    CircleNotificationPreference,
    Collaborator,
    FaceDescriptor,
    GroupMessage,
    GroupNotification,
    GroupNotificationPreference,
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
    if is_occasion_circle_restricted(occ):
        require_occasion_circle_access_if_restricted(occ, current_user, db)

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
    if is_occasion_circle_restricted(occ):
        require_occasion_circle_access_if_restricted(occ, current_user, db)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have access to this occasion via your group",
        )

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
                venueName=occ.venueName,
                venueAddress=occ.venueAddress,
                venueMapUrl=build_google_maps_url(
                    venue_name=occ.venueName,
                    venue_address=occ.venueAddress,
                    lat=occ.venueLat,
                    lng=occ.venueLng,
                    place_id=occ.venuePlaceId,
                ),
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


def _require_group_participant(
    occasion_id: str,
    current_user: User,
    db: Session,
    forbidden_detail: str = "Group host approval is required to access this occasion group",
) -> tuple[Occasion, OccasionAccess | None, OccasionGroupMember | None]:
    """Verify caller is studio team or an approved member on an active group."""
    occ = db.get(Occasion, occasion_id)
    if occ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Occasion not found")

    access = get_occasion_access(occasion_id, current_user.id, db)
    if access is not None:
        if not occ.isActive:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Occasion gallery not found or inactive",
            )
        return occ, access, None

    occ = ensure_public_occasion_active(occ)
    membership_row = get_approved_group_member(occasion_id, current_user.id, db)
    if occ.circleId:
        circle_member = get_approved_circle_member(occ.circleId, current_user.id, db)
        if circle_member is not None:
            return occ, None, membership_row
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This occasion is restricted to approved members of its group",
        )
    if membership_row is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=forbidden_detail)
    return occ, None, membership_row


def _build_chat_sender_context(
    occ: Occasion,
    db: Session,
) -> tuple[set[str], dict[str, OccasionGroupMember | CircleMember], int]:
    """Load collaborator user IDs, approved group members by userId, and participant count."""
    collab_user_ids = {
        str(uid)
        for uid in db.scalars(
            select(Collaborator.userId).where(
                Collaborator.occasionId == occ.id,
                Collaborator.status == "ACCEPTED",
                Collaborator.userId.is_not(None),
            )
        ).all()
        if uid
    }
    approved_members: dict[str, OccasionGroupMember | CircleMember] = {
        row.userId: row
        for row in db.scalars(
            select(OccasionGroupMember).where(
                OccasionGroupMember.occasionId == occ.id,
                OccasionGroupMember.status == "APPROVED",
            )
        ).all()
    }
    if occ.circleId:
        for cm in db.scalars(
            select(CircleMember).where(
                CircleMember.circleId == occ.circleId,
                CircleMember.status == "APPROVED",
                CircleMember.userId.is_not(None),
            )
        ).all():
            if cm.userId and cm.userId != occ.userId and cm.userId not in collab_user_ids:
                approved_members.setdefault(cm.userId, cm)
    participants = {occ.userId} | collab_user_ids | set(approved_members.keys())
    return collab_user_ids, approved_members, len(participants)


def _serialize_chat_message(
    msg: GroupMessage,
    occ: Occasion,
    current_user: User,
    viewer_is_owner: bool,
    collab_user_ids: set[str],
    approved_members: dict[str, OccasionGroupMember | CircleMember],
    users_by_id: dict[str, User],
) -> GroupChatMessagePublic:
    user = users_by_id.get(msg.userId)
    if msg.userId == occ.userId:
        role: Literal["HOST", "TEAM", "MEMBER"] = "HOST"
        sender_name = user.name if user else "Studio Host"
    elif msg.userId in collab_user_ids:
        role = "TEAM"
        sender_name = user.name if user else "Studio Team"
    elif msg.userId in approved_members:
        role = "MEMBER"
        member = approved_members[msg.userId]
        sender_name = member.requestedName or (user.name if user else "Group Member")
    else:
        role = "MEMBER"
        sender_name = user.name if user else "Group Member"

    return GroupChatMessagePublic(
        id=msg.id,
        occasionId=msg.occasionId,
        userId=msg.userId,
        senderName=sender_name,
        senderRole=role,
        body=msg.body,
        isMine=(msg.userId == current_user.id),
        canDelete=(msg.userId == current_user.id or viewer_is_owner),
        createdAt=to_iso(msg.createdAt) or "",
    )


@router.get("/groups/{occasion_id}/gallery", response_model=GroupGalleryResponse)
def get_group_gallery(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupGalleryResponse:
    """Return full occasion photo catalog to approved group members (or studio team)."""
    occ, access, membership_row = _require_group_participant(
        occasion_id,
        current_user,
        db,
        forbidden_detail="Group host approval is required to browse all occasion photos",
    )
    is_team = access is not None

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

    reactions_map = build_reaction_summaries(
        db, photo_ids, actor_key=f"user:{current_user.id}", include_reactors=True
    )
    message_count = (
        db.scalar(select(func.count(GroupMessage.id)).where(GroupMessage.occasionId == occ.id)) or 0
    )
    muted = is_user_muted_for_occasion(db, occ.id, current_user.id)

    indexed_count = sum(1 for p in rows if p.faceProcessed)
    media_token = (
        create_studio_media_token(occ.id, current_user.id)
        if is_team
        else create_group_media_token(occ.id, current_user.id)
    )

    circle_name = (
        db.scalar(select(Circle.name).where(Circle.id == occ.circleId)) if occ.circleId else None
    )

    return GroupGalleryResponse(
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
        expiresAt=to_iso(resolved_expires_at(occ)),
        isExpired=is_occasion_expired(occ),
        accessCode=occ.accessCode,
        brandName=occ.brandName,
        accentColor=occ.accentColor,
        logoUrl=logo_public_url(occ.logoUrl),
        photographerBio=occ.photographerBio,
        circleId=occ.circleId,
        circleName=circle_name,
        groupRestricted=is_occasion_circle_restricted(occ),
        photoCount=len(rows),
        faceProcessedCount=indexed_count,
        messageCount=int(message_count),
        notificationsMuted=muted,
        mediaToken=media_token,
        isStudioTeam=is_team,
        membership=_serialize_member(membership_row, current_user) if membership_row else None,
        rsvp=build_occasion_rsvp_summary(db, occ, current_user.id) if occ.circleId else None,
        smartAlbums=list_occasion_smart_albums_public(occ.id, db, auto_build=True),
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
                reactionSummary=reactions_map.get(p.id, PhotoReactionSummary()),
            )
            for p in rows
        ],
    )


@router.get("/groups/{occasion_id}/messages", response_model=GroupChatListResponse)
def list_group_messages(
    occasion_id: str,
    since: datetime | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupChatListResponse:
    """List group chat messages for approved occasion group members and studio team."""
    occ, access, _ = _require_group_participant(occasion_id, current_user, db)
    viewer_is_owner = access.is_owner if access is not None else False
    collab_user_ids, approved_members, participant_count = _build_chat_sender_context(occ, db)

    stmt = select(GroupMessage).where(GroupMessage.occasionId == occ.id)
    if since is not None:
        since_utc = since.replace(tzinfo=UTC) if since.tzinfo is None else since.astimezone(UTC)
        rows = list(
            db.scalars(
                stmt.where(GroupMessage.createdAt > since_utc)
                .order_by(GroupMessage.createdAt.asc())
                .limit(limit)
            ).all()
        )
    else:
        rows = list(db.scalars(stmt.order_by(GroupMessage.createdAt.desc()).limit(limit)).all())
        rows.reverse()

    user_ids = list({r.userId for r in rows})
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )

    return GroupChatListResponse(
        occasionId=occ.id,
        occasionName=occ.name,
        participantCount=participant_count,
        notificationsMuted=is_user_muted_for_occasion(db, occ.id, current_user.id),
        messages=[
            _serialize_chat_message(
                msg,
                occ,
                current_user,
                viewer_is_owner,
                collab_user_ids,
                approved_members,
                users_by_id,
            )
            for msg in rows
        ],
    )


@router.post(
    "/groups/{occasion_id}/messages",
    response_model=GroupChatMessagePublic,
    status_code=status.HTTP_201_CREATED,
)
def post_group_message(
    occasion_id: str,
    payload: GroupChatMessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupChatMessagePublic:
    """Post a chat message visible to approved occasion group members and studio team."""
    occ, access, _ = _require_group_participant(occasion_id, current_user, db)
    clean_body = payload.body.strip()
    if not clean_body:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message cannot be empty",
        )

    msg = GroupMessage(
        occasionId=occ.id,
        userId=current_user.id,
        body=clean_body,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    viewer_is_owner = access.is_owner if access is not None else False
    collab_user_ids, approved_members, _ = _build_chat_sender_context(occ, db)
    serialized = _serialize_chat_message(
        msg,
        occ,
        current_user,
        viewer_is_owner,
        collab_user_ids,
        approved_members,
        {current_user.id: current_user},
    )
    send_chat_message_notifications(
        db=db,
        occasion=occ,
        sender_user_id=current_user.id,
        sender_name=serialized.senderName,
        message_body=clean_body,
        studio_team_user_ids={occ.userId} | collab_user_ids,
        approved_member_user_ids=set(approved_members.keys()),
    )
    return serialized


@router.get(
    "/groups/{occasion_id}/notifications/preference",
    response_model=GroupNotificationPreferenceResponse,
)
def get_group_notification_preference(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupNotificationPreferenceResponse:
    """Return whether notifications for this occasion group are muted for the caller."""
    occ, _, _ = _require_group_participant(occasion_id, current_user, db)
    return GroupNotificationPreferenceResponse(
        occasionId=occ.id,
        muted=is_user_muted_for_occasion(db, occ.id, current_user.id),
    )


@router.put(
    "/groups/{occasion_id}/notifications/preference",
    response_model=GroupNotificationPreferenceResponse,
)
def update_group_notification_preference(
    occasion_id: str,
    payload: GroupNotificationPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupNotificationPreferenceResponse:
    """Mute or unmute group chat and reaction notifications for this occasion."""
    occ, _, _ = _require_group_participant(occasion_id, current_user, db)
    muted = set_user_notification_mute(db, occ.id, current_user.id, payload.muted)
    return GroupNotificationPreferenceResponse(occasionId=occ.id, muted=muted)


@router.delete("/groups/{occasion_id}/messages/{message_id}")
def delete_group_message(
    occasion_id: str,
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool | str]:
    """Allow the message author or occasion owner to delete a group chat message."""
    occ, access, _ = _require_group_participant(occasion_id, current_user, db)
    msg = db.scalar(
        select(GroupMessage).where(
            GroupMessage.id == message_id,
            GroupMessage.occasionId == occ.id,
        )
    )
    if msg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found")

    is_owner = access.is_owner if access is not None else False
    if msg.userId != current_user.id and not is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own chat messages",
        )

    db.delete(msg)
    db.commit()
    return {"deleted": True, "id": message_id}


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
        notificationsMuted=is_user_muted_for_occasion(db, occ.id, current_user.id),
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
    """Return latest group reminders, RSVP updates, and Group chat notifications."""
    unread_group = (
        db.scalar(
            select(func.count(GroupNotification.id)).where(
                GroupNotification.userId == current_user.id,
                GroupNotification.readAt.is_(None),
            )
        )
        or 0
    )
    unread_circle = (
        db.scalar(
            select(func.count(CircleNotification.id)).where(
                CircleNotification.userId == current_user.id,
                CircleNotification.readAt.is_(None),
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
    circle_rows = list(
        db.scalars(
            select(CircleNotification)
            .where(CircleNotification.userId == current_user.id)
            .order_by(CircleNotification.createdAt.desc())
            .limit(limit)
        ).all()
    )
    occ_ids = list({r.occasionId for r in rows})
    occs_by_id = (
        {o.id: o for o in db.scalars(select(Occasion).where(Occasion.id.in_(occ_ids))).all()}
        if occ_ids
        else {}
    )
    muted_occ_ids = (
        {
            str(oid)
            for oid in db.scalars(
                select(GroupNotificationPreference.occasionId).where(
                    GroupNotificationPreference.userId == current_user.id,
                    GroupNotificationPreference.occasionId.in_(occ_ids),
                    GroupNotificationPreference.muted.is_(True),
                )
            ).all()
        }
        if occ_ids
        else set()
    )

    circle_ids = list({r.circleId for r in circle_rows})
    circles_by_id = (
        {c.id: c for c in db.scalars(select(Circle).where(Circle.id.in_(circle_ids))).all()}
        if circle_ids
        else {}
    )
    muted_circle_ids = (
        {
            str(cid)
            for cid in db.scalars(
                select(CircleNotificationPreference.circleId).where(
                    CircleNotificationPreference.userId == current_user.id,
                    CircleNotificationPreference.circleId.in_(circle_ids),
                    CircleNotificationPreference.muted.is_(True),
                )
            ).all()
        }
        if circle_ids
        else set()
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
            targetUrl=r.targetUrl or f"/groups/{r.occasionId}",
            occasionMuted=(r.occasionId in muted_occ_ids),
            readAt=to_iso(r.readAt),
            createdAt=to_iso(r.createdAt) or "",
        )
        for r in rows
    ]
    items.extend(
        GroupNotificationPublic(
            id=r.id,
            occasionId=r.circleId,
            occasionName=circles_by_id[r.circleId].name if r.circleId in circles_by_id else "Group",
            circleId=r.circleId,
            circleName=circles_by_id[r.circleId].name if r.circleId in circles_by_id else None,
            title=r.title,
            message=r.message,
            triggerType=r.triggerType,
            emailSent=False,
            targetUrl=r.targetUrl or f"/circles/{r.circleId}?tab=chat",
            occasionMuted=(r.circleId in muted_circle_ids),
            readAt=to_iso(r.readAt),
            createdAt=to_iso(r.createdAt) or "",
        )
        for r in circle_rows
    )
    items.sort(key=lambda item: item.createdAt, reverse=True)
    return NotificationListResponse(
        unreadCount=int(unread_group) + int(unread_circle),
        notifications=items[:limit],
    )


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
    if notif is not None:
        if notif.readAt is None:
            notif.readAt = utcnow()
            db.commit()
            db.refresh(notif)
        occ = db.get(Occasion, notif.occasionId)
        muted = is_user_muted_for_occasion(db, notif.occasionId, current_user.id)
        return GroupNotificationPublic(
            id=notif.id,
            occasionId=notif.occasionId,
            occasionName=occ.name if occ else "",
            title=notif.title,
            message=notif.message,
            triggerType=notif.triggerType,
            emailSent=notif.emailSent,
            targetUrl=notif.targetUrl or f"/groups/{notif.occasionId}",
            occasionMuted=muted,
            readAt=to_iso(notif.readAt),
            createdAt=to_iso(notif.createdAt) or "",
        )

    c_notif = db.scalar(
        select(CircleNotification).where(
            CircleNotification.id == notification_id,
            CircleNotification.userId == current_user.id,
        )
    )
    if c_notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    if c_notif.readAt is None:
        c_notif.readAt = utcnow()
        db.commit()
        db.refresh(c_notif)
    circle = db.get(Circle, c_notif.circleId)
    c_muted = bool(
        db.scalar(
            select(CircleNotificationPreference.muted).where(
                CircleNotificationPreference.circleId == c_notif.circleId,
                CircleNotificationPreference.userId == current_user.id,
            )
        )
    )
    return GroupNotificationPublic(
        id=c_notif.id,
        occasionId=c_notif.circleId,
        occasionName=circle.name if circle else "Group",
        circleId=c_notif.circleId,
        circleName=circle.name if circle else None,
        title=c_notif.title,
        message=c_notif.message,
        triggerType=c_notif.triggerType,
        emailSent=False,
        targetUrl=c_notif.targetUrl or f"/circles/{c_notif.circleId}?tab=chat",
        occasionMuted=c_muted,
        readAt=to_iso(c_notif.readAt),
        createdAt=to_iso(c_notif.createdAt) or "",
    )


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Mark all unread notifications as read for the authenticated user."""
    unread_group = list(
        db.scalars(
            select(GroupNotification).where(
                GroupNotification.userId == current_user.id,
                GroupNotification.readAt.is_(None),
            )
        ).all()
    )
    unread_circle = list(
        db.scalars(
            select(CircleNotification).where(
                CircleNotification.userId == current_user.id,
                CircleNotification.readAt.is_(None),
            )
        ).all()
    )
    now = utcnow()
    for row in unread_group:
        row.readAt = now
    for row in unread_circle:
        row.readAt = now
    db.commit()
    return {"markedRead": len(unread_group) + len(unread_circle)}
