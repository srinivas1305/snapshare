"""Routes for persistent user Groups (Circles): CRUD, invites, approvals, and group occasions."""

import re
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import (
    generate_unique_circle_invite_code,
    get_current_user,
    get_occasion_access,
    get_optional_user,
    is_occasion_expired,
    logo_public_url,
    resolve_frontend_base_url,
    resolved_expires_at,
    sync_user_circle_invites,
    to_iso,
)
from app.core.security import create_group_media_token, create_studio_media_token
from app.core.storage import storage
from app.domains.circles.schemas import (
    CircleChatListResponse,
    CircleChatMessageCreate,
    CircleChatMessagePublic,
    CircleChatOccasionPreview,
    CircleCreateRequest,
    CircleDetailResponse,
    CircleInviteEmailRequest,
    CircleInvitePreviewResponse,
    CircleInviteRespondRequest,
    CircleInviteRotateResponse,
    CircleJoinRequestCreate,
    CircleMemberPublic,
    CircleMessageType,
    CircleNotificationPreferenceResponse,
    CircleNotificationPreferenceUpdate,
    CircleOccasionItem,
    CirclePendingInviteItem,
    CircleRequestReviewAction,
    CircleSummary,
    CircleUpdateRequest,
    MyCirclesResponse,
    PendingOccasionInviteItem,
)
from app.domains.occasions.invitations import (
    build_occasion_rsvp_summary,
    seed_pending_invitations_for_new_circle_member,
)
from app.domains.occasions.locations import build_google_maps_url
from app.models.db_models import (
    Circle,
    CircleMember,
    CircleMessage,
    CircleNotification,
    CircleNotificationPreference,
    Occasion,
    OccasionInvitation,
    Photo,
    User,
    utcnow,
)

router = APIRouter(tags=["Groups (Circles)"])

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _typed_role(raw: str) -> Literal["ADMIN", "MEMBER"]:
    return "ADMIN" if raw == "ADMIN" else "MEMBER"


def _typed_status(raw: str) -> Literal["INVITED", "PENDING", "APPROVED", "DECLINED"]:
    if raw in ("INVITED", "PENDING", "APPROVED", "DECLINED"):
        return raw  # type: ignore[return-value]
    return "PENDING"


def _serialize_member(row: CircleMember, user: User | None) -> CircleMemberPublic:
    return CircleMemberPublic(
        id=row.id,
        circleId=row.circleId,
        userId=row.userId,
        invitedEmail=row.invitedEmail,
        userName=user.name if user else row.requestedName,
        userEmail=user.email if user else (row.invitedEmail or ""),
        requestedName=row.requestedName,
        role=_typed_role(row.role),
        status=_typed_status(row.status),
        note=row.note,
        createdAt=to_iso(row.createdAt) or "",
        reviewedAt=to_iso(row.reviewedAt),
    )


def _circle_counts(circle_id: str, db: Session) -> tuple[int, int, int]:
    member_count = (
        db.scalar(
            select(func.count(CircleMember.id)).where(
                CircleMember.circleId == circle_id,
                CircleMember.status == "APPROVED",
            )
        )
        or 0
    )
    pending_count = (
        db.scalar(
            select(func.count(CircleMember.id)).where(
                CircleMember.circleId == circle_id,
                CircleMember.status == "PENDING",
            )
        )
        or 0
    )
    occasion_count = (
        db.scalar(
            select(func.count(Occasion.id)).where(
                Occasion.circleId == circle_id,
                Occasion.isActive.is_(True),
            )
        )
        or 0
    )
    return int(member_count), int(pending_count), int(occasion_count)


def _build_circle_summary(
    circle: Circle,
    user: User,
    membership: CircleMember | None,
    db: Session,
    frontend_base: str,
) -> CircleSummary:
    creator = db.get(User, circle.createdById)
    member_count, pending_count, occasion_count = _circle_counts(circle.id, db)

    if circle.createdById == user.id:
        my_role: Literal["ADMIN", "MEMBER"] = "ADMIN"
        my_status: Literal["INVITED", "PENDING", "APPROVED", "DECLINED"] = "APPROVED"
    elif membership is not None:
        my_role = _typed_role(membership.role)
        my_status = _typed_status(membership.status)
    else:
        my_role = "MEMBER"
        my_status = "PENDING"

    is_admin = my_status == "APPROVED" and (my_role == "ADMIN" or circle.createdById == user.id)
    can_create = my_status == "APPROVED" and (is_admin or bool(circle.allowMemberOccasions))
    message_count = (
        db.scalar(select(func.count(CircleMessage.id)).where(CircleMessage.circleId == circle.id))
        or 0
        if my_status == "APPROVED"
        else 0
    )

    return CircleSummary(
        id=circle.id,
        name=circle.name,
        description=circle.description,
        accentColor=circle.accentColor,
        allowMemberOccasions=bool(circle.allowMemberOccasions),
        createdById=circle.createdById,
        creatorName=creator.name if creator else "Group Host",
        myRole=my_role,
        myStatus=my_status,
        memberCount=member_count,
        pendingCount=pending_count if is_admin else 0,
        occasionCount=occasion_count,
        messageCount=int(message_count),
        inviteCode=circle.inviteCode if is_admin else None,
        inviteUrl=f"{frontend_base}/circles/join/{circle.inviteCode}" if is_admin else None,
        canCreateOccasion=can_create,
        createdAt=to_iso(circle.createdAt) or "",
        updatedAt=to_iso(circle.updatedAt) or "",
    )


def _resolve_circle_membership(
    circle_id: str,
    user: User,
    db: Session,
) -> tuple[Circle, CircleMember | None]:
    circle = db.get(Circle, circle_id)
    if circle is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")

    membership = db.scalar(
        select(CircleMember).where(
            CircleMember.circleId == circle_id,
            CircleMember.userId == user.id,
        )
    )
    if membership is None and user.email:
        membership = db.scalar(
            select(CircleMember).where(
                CircleMember.circleId == circle_id,
                CircleMember.invitedEmail == user.email.strip().lower(),
            )
        )
    if circle.createdById == user.id and membership is None:
        membership = CircleMember(
            circleId=circle.id,
            userId=user.id,
            invitedEmail=user.email.strip().lower(),
            requestedName=user.name,
            role="ADMIN",
            status="APPROVED",
            reviewedById=user.id,
            reviewedAt=utcnow(),
        )
        db.add(membership)
        db.commit()
        db.refresh(membership)

    if circle.createdById != user.id and (membership is None or membership.status == "DECLINED"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this group",
        )
    return circle, membership


def _require_circle_admin(
    circle_id: str,
    user: User,
    db: Session,
) -> tuple[Circle, CircleMember | None]:
    circle, membership = _resolve_circle_membership(circle_id, user, db)
    is_admin = circle.createdById == user.id or (
        membership is not None and membership.status == "APPROVED" and membership.role == "ADMIN"
    )
    if not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Group admin permissions required",
        )
    return circle, membership


def _build_circle_detail(
    circle: Circle,
    user: User,
    membership: CircleMember | None,
    db: Session,
    frontend_base: str,
) -> CircleDetailResponse:
    summary = _build_circle_summary(circle, user, membership, db, frontend_base)
    if summary.myStatus != "APPROVED":
        return CircleDetailResponse(
            circle=summary,
            members=[],
            occasions=[],
            canCreateOccasion=False,
        )

    is_admin = summary.myRole == "ADMIN" or circle.createdById == user.id
    member_stmt = select(CircleMember).where(CircleMember.circleId == circle.id)
    if not is_admin:
        member_stmt = member_stmt.where(CircleMember.status == "APPROVED")
    member_rows = list(db.scalars(member_stmt.order_by(CircleMember.createdAt.asc())).all())
    member_user_ids = [m.userId for m in member_rows if m.userId]
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(member_user_ids))).all()}
        if member_user_ids
        else {}
    )
    members = [_serialize_member(row, users_by_id.get(row.userId or "")) for row in member_rows]

    occ_rows = list(
        db.scalars(
            select(Occasion)
            .where(Occasion.circleId == circle.id)
            .order_by(Occasion.date.desc(), Occasion.createdAt.desc())
        ).all()
    )
    creator_ids = list({occ.userId for occ in occ_rows})
    creators_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(creator_ids))).all()}
        if creator_ids
        else {}
    )

    occasions: list[CircleOccasionItem] = []
    for occ in occ_rows:
        access = get_occasion_access(occ.id, user.id, db)
        is_studio_team = access is not None
        if not occ.isActive and not is_studio_team:
            continue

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
        preview_ids = list(
            db.scalars(
                select(Photo.id)
                .where(Photo.occasionId == occ.id)
                .order_by(Photo.createdAt.desc())
                .limit(4)
            ).all()
        )
        media_token = (
            create_studio_media_token(occ.id, user.id)
            if is_studio_team
            else create_group_media_token(occ.id, user.id)
        )
        creator = creators_by_id.get(occ.userId)
        occasions.append(
            CircleOccasionItem(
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
                isExpired=is_occasion_expired(occ),
                accessCode=occ.accessCode,
                isActive=occ.isActive,
                brandName=occ.brandName,
                accentColor=occ.accentColor,
                logoUrl=logo_public_url(occ.logoUrl),
                photoCount=int(total_count),
                faceProcessedCount=int(indexed_count),
                userId=occ.userId,
                creatorName=creator.name if creator else "Host",
                isStudioTeam=is_studio_team,
                role=access.role if access else "MEMBER",
                mediaToken=media_token,
                previewPhotoIds=preview_ids,
                rsvp=build_occasion_rsvp_summary(db, occ, user.id),
                createdAt=to_iso(occ.createdAt) or "",
            )
        )

    return CircleDetailResponse(
        circle=summary,
        members=members,
        occasions=occasions,
        canCreateOccasion=summary.canCreateOccasion,
    )


@router.get("/circles", response_model=MyCirclesResponse)
def list_my_circles(
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MyCirclesResponse:
    """List persistent Groups the user belongs to plus pending email invitations."""
    sync_user_circle_invites(current_user.id, current_user.email, db)
    frontend_base = resolve_frontend_base_url(request, base_url)
    normalized_email = current_user.email.strip().lower()

    rows = list(
        db.scalars(
            select(CircleMember)
            .where(
                (CircleMember.userId == current_user.id)
                | (CircleMember.invitedEmail == normalized_email)
            )
            .order_by(CircleMember.updatedAt.desc())
        ).all()
    )

    circle_ids = list({r.circleId for r in rows})
    owned_circles = list(
        db.scalars(select(Circle).where(Circle.createdById == current_user.id)).all()
    )
    circles_by_id = (
        {c.id: c for c in db.scalars(select(Circle).where(Circle.id.in_(circle_ids))).all()}
        if circle_ids
        else {}
    )
    for owned in owned_circles:
        circles_by_id.setdefault(owned.id, owned)

    summaries: list[CircleSummary] = []
    invitations: list[CirclePendingInviteItem] = []
    seen_circle_ids: set[str] = set()

    for row in rows:
        circle = circles_by_id.get(row.circleId)
        if circle is None or circle.id in seen_circle_ids:
            continue
        if row.status == "DECLINED":
            continue
        seen_circle_ids.add(circle.id)
        if row.status == "INVITED":
            inviter = (
                db.get(User, row.invitedById)
                if row.invitedById
                else db.get(User, circle.createdById)
            )
            member_count, _, occasion_count = _circle_counts(circle.id, db)
            invitations.append(
                CirclePendingInviteItem(
                    membershipId=row.id,
                    circleId=circle.id,
                    circleName=circle.name,
                    description=circle.description,
                    accentColor=circle.accentColor,
                    invitedByName=inviter.name if inviter else "Group Admin",
                    memberCount=member_count,
                    occasionCount=occasion_count,
                    role=_typed_role(row.role),
                    createdAt=to_iso(row.createdAt) or "",
                )
            )
        else:
            summaries.append(_build_circle_summary(circle, current_user, row, db, frontend_base))

    for owned in owned_circles:
        if owned.id not in seen_circle_ids:
            summaries.append(_build_circle_summary(owned, current_user, None, db, frontend_base))

    summaries.sort(
        key=lambda item: (0 if item.myStatus == "APPROVED" else 1, item.updatedAt), reverse=False
    )

    approved_circle_ids = [item.id for item in summaries if item.myStatus == "APPROVED"]
    occasion_invitations: list[PendingOccasionInviteItem] = []
    if approved_circle_ids:
        circle_occ_rows = list(
            db.scalars(
                select(Occasion)
                .where(
                    Occasion.circleId.in_(approved_circle_ids),
                    Occasion.isActive.is_(True),
                    Occasion.userId != current_user.id,
                )
                .order_by(Occasion.date.asc(), Occasion.createdAt.desc())
            ).all()
        )
        occ_ids = [o.id for o in circle_occ_rows]
        my_rsvp_map = (
            {
                r.occasionId: r.status
                for r in db.scalars(
                    select(OccasionInvitation).where(
                        OccasionInvitation.occasionId.in_(occ_ids),
                        OccasionInvitation.userId == current_user.id,
                    )
                ).all()
            }
            if occ_ids
            else {}
        )
        host_ids = list({o.userId for o in circle_occ_rows})
        hosts_by_id = (
            {u.id: u for u in db.scalars(select(User).where(User.id.in_(host_ids))).all()}
            if host_ids
            else {}
        )
        for occ in circle_occ_rows:
            if is_occasion_expired(occ):
                continue
            rsvp_status = my_rsvp_map.get(occ.id, "PENDING")
            if rsvp_status != "PENDING":
                continue
            parent_circle = circles_by_id.get(occ.circleId or "")
            if parent_circle is None:
                continue
            rsvp = build_occasion_rsvp_summary(db, occ, current_user.id)
            host = hosts_by_id.get(occ.userId)
            occasion_invitations.append(
                PendingOccasionInviteItem(
                    occasionId=occ.id,
                    occasionName=occ.name,
                    description=occ.description,
                    circleId=parent_circle.id,
                    circleName=parent_circle.name,
                    accentColor=occ.accentColor,
                    hostName=host.name if host else "Group Host",
                    date=to_iso(occ.date) or "",
                    venueName=occ.venueName,
                    venueAddress=occ.venueAddress,
                    venueMapUrl=build_google_maps_url(
                        venue_name=occ.venueName,
                        venue_address=occ.venueAddress,
                        lat=occ.venueLat,
                        lng=occ.venueLng,
                        place_id=occ.venuePlaceId,
                    ),
                    accessCode=occ.accessCode,
                    acceptedCount=rsvp.acceptedCount,
                    attendees=rsvp.attendees,
                )
            )

    return MyCirclesResponse(
        circles=summaries,
        invitations=invitations,
        occasionInvitations=occasion_invitations,
    )


@router.post("/circles", response_model=CircleDetailResponse, status_code=status.HTTP_201_CREATED)
def create_circle(
    payload: CircleCreateRequest,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleDetailResponse:
    """Create a persistent Group (Circle) with the caller as Admin and first member."""
    invite_code = generate_unique_circle_invite_code(db)
    circle = Circle(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        inviteCode=invite_code,
        accentColor=payload.accentColor,
        allowMemberOccasions=payload.allowMemberOccasions,
        createdById=current_user.id,
    )
    db.add(circle)
    db.flush()

    membership = CircleMember(
        circleId=circle.id,
        userId=current_user.id,
        invitedEmail=current_user.email.strip().lower(),
        requestedName=current_user.name.strip() or current_user.email,
        role="ADMIN",
        status="APPROVED",
        invitedById=current_user.id,
        reviewedById=current_user.id,
        reviewedAt=utcnow(),
    )
    db.add(membership)
    db.commit()
    db.refresh(circle)
    db.refresh(membership)

    frontend_base = resolve_frontend_base_url(request, base_url)
    return _build_circle_detail(circle, current_user, membership, db, frontend_base)


@router.get("/circles/invite/{invite_code}", response_model=CircleInvitePreviewResponse)
def preview_circle_invite(
    invite_code: str,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> CircleInvitePreviewResponse:
    """Preview a persistent Group invite link without exposing its private occasions."""
    normalized_code = invite_code.strip().upper()
    circle = db.scalar(select(Circle).where(Circle.inviteCode == normalized_code))
    if circle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group invite link is invalid or has been rotated",
        )

    creator = db.get(User, circle.createdById)
    member_count, _, occasion_count = _circle_counts(circle.id, db)

    my_membership: CircleMemberPublic | None = None
    if current_user is not None:
        sync_user_circle_invites(current_user.id, current_user.email, db)
        row = db.scalar(
            select(CircleMember).where(
                CircleMember.circleId == circle.id,
                CircleMember.userId == current_user.id,
            )
        )
        if row is not None:
            my_membership = _serialize_member(row, current_user)

    return CircleInvitePreviewResponse(
        circleId=circle.id,
        name=circle.name,
        description=circle.description,
        accentColor=circle.accentColor,
        creatorName=creator.name if creator else "Group Host",
        memberCount=member_count,
        occasionCount=occasion_count,
        inviteCode=circle.inviteCode,
        allowMemberOccasions=bool(circle.allowMemberOccasions),
        myMembership=my_membership,
    )


@router.post("/circles/invite/{invite_code}/request", response_model=CircleMemberPublic)
def request_join_circle(
    invite_code: str,
    payload: CircleJoinRequestCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleMemberPublic:
    """Submit or update a request to join a persistent Group using its invite code."""
    normalized_code = invite_code.strip().upper()
    circle = db.scalar(select(Circle).where(Circle.inviteCode == normalized_code))
    if circle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group invite link is invalid or has been rotated",
        )

    sync_user_circle_invites(current_user.id, current_user.email, db)
    requested_name = (payload.name or current_user.name).strip()
    if len(requested_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide your display name (at least 2 characters)",
        )
    note = payload.note.strip() if payload.note else None

    if circle.createdById == current_user.id:
        _, row = _resolve_circle_membership(circle.id, current_user, db)
        assert row is not None
        return _serialize_member(row, current_user)

    existing = db.scalar(
        select(CircleMember).where(
            CircleMember.circleId == circle.id,
            CircleMember.userId == current_user.id,
        )
    )
    if existing is not None:
        if existing.status == "APPROVED":
            return _serialize_member(existing, current_user)
        if existing.status == "INVITED":
            existing.status = "APPROVED"
            existing.requestedName = requested_name
            existing.note = note
            existing.reviewedById = existing.invitedById or circle.createdById
            existing.reviewedAt = utcnow()
            seed_pending_invitations_for_new_circle_member(db, circle.id, current_user.id)
        else:
            existing.requestedName = requested_name
            existing.note = note
            existing.status = "PENDING"
            existing.reviewedById = None
            existing.reviewedAt = None
        db.commit()
        db.refresh(existing)
        return _serialize_member(existing, current_user)

    row = CircleMember(
        circleId=circle.id,
        userId=current_user.id,
        invitedEmail=current_user.email.strip().lower(),
        requestedName=requested_name,
        note=note,
        role="MEMBER",
        status="PENDING",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_member(row, current_user)


@router.post("/circles/invitations/{membership_id}/respond", response_model=CircleSummary)
def respond_to_circle_invitation(
    membership_id: str,
    payload: CircleInviteRespondRequest,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleSummary:
    """Accept or decline a direct email invitation to join a persistent Group."""
    sync_user_circle_invites(current_user.id, current_user.email, db)
    row = db.get(CircleMember, membership_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group invitation not found",
        )
    normalized_email = current_user.email.strip().lower()
    if row.userId != current_user.id and row.invitedEmail != normalized_email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This invitation belongs to another account",
        )

    circle = db.get(Circle, row.circleId)
    if circle is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")

    if row.status not in ("INVITED", "APPROVED"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invitation cannot be updated from status {row.status}",
        )

    row.userId = current_user.id
    if payload.action == "accept":
        row.status = "APPROVED"
        preferred_name = (payload.name or current_user.name).strip()
        if preferred_name:
            row.requestedName = preferred_name
        row.reviewedById = row.invitedById or current_user.id
        row.reviewedAt = utcnow()
        seed_pending_invitations_for_new_circle_member(db, circle.id, current_user.id)
    else:
        row.status = "DECLINED"
        row.reviewedById = current_user.id
        row.reviewedAt = utcnow()

    db.commit()
    db.refresh(row)
    frontend_base = resolve_frontend_base_url(request, base_url)
    return _build_circle_summary(circle, current_user, row, db, frontend_base)


@router.get("/circles/{circle_id}", response_model=CircleDetailResponse)
def get_circle_detail(
    circle_id: str,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleDetailResponse:
    """Fetch a Group's details, approved member roster, and group-restricted occasions."""
    circle, membership = _resolve_circle_membership(circle_id, current_user, db)
    frontend_base = resolve_frontend_base_url(request, base_url)
    return _build_circle_detail(circle, current_user, membership, db, frontend_base)


@router.patch("/circles/{circle_id}", response_model=CircleSummary)
def update_circle(
    circle_id: str,
    payload: CircleUpdateRequest,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleSummary:
    """Update persistent Group settings (name, description, color, member creation toggle)."""
    circle, membership = _require_circle_admin(circle_id, current_user, db)
    fields_set = payload.model_fields_set
    if payload.name is not None:
        circle.name = payload.name.strip()
    if "description" in fields_set:
        circle.description = payload.description.strip() if payload.description else None
    if payload.accentColor is not None:
        circle.accentColor = payload.accentColor
    if payload.allowMemberOccasions is not None:
        circle.allowMemberOccasions = payload.allowMemberOccasions

    db.commit()
    db.refresh(circle)
    frontend_base = resolve_frontend_base_url(request, base_url)
    return _build_circle_summary(circle, current_user, membership, db, frontend_base)


@router.delete("/circles/{circle_id}")
def delete_circle(
    circle_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Delete a persistent Group and clean up storage assets for all its group occasions."""
    circle = db.get(Circle, circle_id)
    if circle is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")
    if circle.createdById != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the group creator can delete this group",
        )

    occ_rows = list(db.scalars(select(Occasion).where(Occasion.circleId == circle.id)).all())
    occ_ids = [occ.id for occ in occ_rows]
    keys_to_delete: list[str] = [occ.logoUrl for occ in occ_rows if occ.logoUrl]
    if occ_ids:
        for photo in db.scalars(select(Photo).where(Photo.occasionId.in_(occ_ids))).all():
            keys_to_delete.append(photo.originalPath)
            if photo.thumbnailPath:
                keys_to_delete.append(photo.thumbnailPath)
    if keys_to_delete:
        storage.delete_files(keys_to_delete)

    db.delete(circle)
    db.commit()
    return {"deleted": True}


@router.post(
    "/circles/{circle_id}/invite",
    response_model=CircleMemberPublic,
    status_code=status.HTTP_201_CREATED,
)
def invite_to_circle(
    circle_id: str,
    payload: CircleInviteEmailRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleMemberPublic:
    """Invite someone by email directly to a persistent Group (Admin only)."""
    circle, _ = _require_circle_admin(circle_id, current_user, db)
    normalized_email = payload.email.strip().lower()
    if not _EMAIL_RE.fullmatch(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid email address",
        )

    target_user = db.scalar(select(User).where(User.email == normalized_email))
    if target_user is not None and target_user.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You are already in this group",
        )

    existing = None
    if target_user is not None:
        existing = db.scalar(
            select(CircleMember).where(
                CircleMember.circleId == circle.id,
                CircleMember.userId == target_user.id,
            )
        )
    if existing is None:
        existing = db.scalar(
            select(CircleMember).where(
                CircleMember.circleId == circle.id,
                CircleMember.invitedEmail == normalized_email,
            )
        )

    display_name = (payload.name or "").strip() or (
        target_user.name if target_user else normalized_email.split("@", 1)[0]
    )

    if existing is not None:
        if existing.status == "APPROVED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This person is already an approved member of the group",
            )
        if existing.status == "PENDING":
            # Inviting an existing link requester approves them right away
            existing.status = "APPROVED"
            existing.role = payload.role
            existing.invitedEmail = normalized_email
            existing.invitedById = current_user.id
            existing.reviewedById = current_user.id
            existing.reviewedAt = utcnow()
        else:
            existing.status = "INVITED"
            existing.role = payload.role
            existing.invitedEmail = normalized_email
            existing.requestedName = display_name
            existing.invitedById = current_user.id
            existing.reviewedById = None
            existing.reviewedAt = None
            if target_user is not None and existing.userId is None:
                existing.userId = target_user.id
        db.commit()
        db.refresh(existing)
        return _serialize_member(existing, target_user)

    row = CircleMember(
        circleId=circle.id,
        userId=target_user.id if target_user else None,
        invitedEmail=normalized_email,
        requestedName=display_name,
        role=payload.role,
        status="INVITED",
        invitedById=current_user.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_member(row, target_user)


@router.post("/circles/{circle_id}/requests/{member_id}", response_model=CircleMemberPublic)
def review_circle_request(
    circle_id: str,
    member_id: str,
    payload: CircleRequestReviewAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleMemberPublic:
    """Approve or decline a join request by name in a persistent Group (Admin only)."""
    _require_circle_admin(circle_id, current_user, db)
    row = db.scalar(
        select(CircleMember).where(
            CircleMember.id == member_id,
            CircleMember.circleId == circle_id,
        )
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group member or join request not found",
        )

    if payload.action == "approve":
        row.status = "APPROVED"
        if payload.role is not None:
            row.role = payload.role
        if row.userId:
            seed_pending_invitations_for_new_circle_member(db, circle_id, row.userId)
    else:
        row.status = "DECLINED"
    row.reviewedById = current_user.id
    row.reviewedAt = utcnow()
    db.commit()
    db.refresh(row)

    target_user = db.get(User, row.userId) if row.userId else None
    return _serialize_member(row, target_user)


@router.delete("/circles/{circle_id}/members/{member_id}")
def remove_circle_member(
    circle_id: str,
    member_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Remove a member (Admin) or leave a persistent Group (self, non-creator)."""
    circle, my_row = _resolve_circle_membership(circle_id, current_user, db)
    target = db.scalar(
        select(CircleMember).where(
            CircleMember.id == member_id,
            CircleMember.circleId == circle_id,
        )
    )
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    if target.userId == circle.createdById:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The group creator cannot be removed",
        )

    is_admin = circle.createdById == current_user.id or (
        my_row is not None and my_row.status == "APPROVED" and my_row.role == "ADMIN"
    )
    is_self = target.userId == current_user.id
    if not (is_admin or is_self):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Group admin permissions required",
        )

    db.delete(target)
    db.commit()
    return {"removed": True}


@router.post("/circles/{circle_id}/rotate-invite", response_model=CircleInviteRotateResponse)
def rotate_circle_invite(
    circle_id: str,
    request: Request,
    base_url: str | None = Query(default=None, alias="baseUrl"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleInviteRotateResponse:
    """Regenerate the Group's shareable invite code so old invite links expire immediately."""
    circle, _ = _require_circle_admin(circle_id, current_user, db)
    circle.inviteCode = generate_unique_circle_invite_code(db)
    db.commit()
    db.refresh(circle)

    frontend_base = resolve_frontend_base_url(request, base_url)
    return CircleInviteRotateResponse(
        inviteCode=circle.inviteCode,
        inviteUrl=f"{frontend_base}/circles/join/{circle.inviteCode}",
    )


def _require_approved_circle_participant(
    circle_id: str,
    user: User,
    db: Session,
) -> tuple[Circle, CircleMember | None]:
    circle, membership = _resolve_circle_membership(circle_id, user, db)
    is_approved = circle.createdById == user.id or (
        membership is not None and membership.status == "APPROVED"
    )
    if not is_approved:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approved group membership is required to access group chat",
        )
    return circle, membership


def _is_circle_muted(db: Session, circle_id: str, user_id: str) -> bool:
    pref = db.scalar(
        select(CircleNotificationPreference.muted).where(
            CircleNotificationPreference.circleId == circle_id,
            CircleNotificationPreference.userId == user_id,
        )
    )
    return bool(pref)


def _build_circle_chat_context(
    circle: Circle,
    db: Session,
) -> tuple[dict[str, CircleMember], set[str], int]:
    approved_rows = list(
        db.scalars(
            select(CircleMember).where(
                CircleMember.circleId == circle.id,
                CircleMember.status == "APPROVED",
                CircleMember.userId.is_not(None),
            )
        ).all()
    )
    members_by_uid = {row.userId: row for row in approved_rows if row.userId}
    admin_uids = {uid for uid, row in members_by_uid.items() if row.role == "ADMIN"} | {
        circle.createdById
    }
    participant_uids = set(members_by_uid.keys()) | {circle.createdById}
    return members_by_uid, admin_uids, len(participant_uids)


def _serialize_circle_message(
    msg: CircleMessage,
    circle: Circle,
    current_user: User,
    viewer_is_admin: bool,
    members_by_uid: dict[str, CircleMember],
    admin_uids: set[str],
    users_by_id: dict[str, User],
    occasions_by_id: dict[str, Occasion],
    db: Session,
) -> CircleChatMessagePublic:
    user = users_by_id.get(msg.userId)
    member = members_by_uid.get(msg.userId)
    sender_name = (
        member.requestedName.strip() if member and member.requestedName.strip() else None
    ) or (user.name if user else "Group Member")
    sender_role: Literal["ADMIN", "MEMBER"] = "ADMIN" if msg.userId in admin_uids else "MEMBER"
    msg_type: CircleMessageType = (
        "OCCASION_INVITE" if msg.messageType == "OCCASION_INVITE" else "TEXT"
    )
    occ_preview: CircleChatOccasionPreview | None = None
    if msg.occasionId and msg.occasionId in occasions_by_id:
        occ = occasions_by_id[msg.occasionId]
        if occ.isActive:
            photo_count = (
                db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occ.id)) or 0
            )
            occ_preview = CircleChatOccasionPreview(
                id=occ.id,
                name=occ.name,
                date=to_iso(occ.date) or "",
                venueName=occ.venueName,
                venueAddress=occ.venueAddress,
                accentColor=occ.accentColor,
                accessCode=occ.accessCode,
                photoCount=int(photo_count),
                isExpired=is_occasion_expired(occ),
                rsvp=build_occasion_rsvp_summary(db, occ, current_user.id),
            )

    return CircleChatMessagePublic(
        id=msg.id,
        circleId=msg.circleId,
        userId=msg.userId,
        senderName=sender_name,
        senderRole=sender_role,
        messageType=msg_type,
        body=msg.body,
        occasionId=msg.occasionId,
        occasion=occ_preview,
        isMine=(msg.userId == current_user.id),
        canDelete=(msg.userId == current_user.id or viewer_is_admin),
        createdAt=to_iso(msg.createdAt) or "",
    )


@router.get("/circles/{circle_id}/messages", response_model=CircleChatListResponse)
def list_circle_messages(
    circle_id: str,
    since: datetime | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleChatListResponse:
    """List unified Group chat messages (including occasion invitation cards)."""
    circle, membership = _require_approved_circle_participant(circle_id, current_user, db)
    viewer_is_admin = circle.createdById == current_user.id or (
        membership is not None and membership.role == "ADMIN"
    )
    members_by_uid, admin_uids, participant_count = _build_circle_chat_context(circle, db)

    stmt = select(CircleMessage).where(CircleMessage.circleId == circle.id)
    if since is not None:
        since_utc = since.replace(tzinfo=UTC) if since.tzinfo is None else since.astimezone(UTC)
        rows = list(
            db.scalars(
                stmt.where(CircleMessage.createdAt > since_utc)
                .order_by(CircleMessage.createdAt.asc())
                .limit(limit)
            ).all()
        )
    else:
        rows = list(db.scalars(stmt.order_by(CircleMessage.createdAt.desc()).limit(limit)).all())
        rows.reverse()

    user_ids = list({r.userId for r in rows})
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )
    occ_ids = list({r.occasionId for r in rows if r.occasionId})
    occasions_by_id = (
        {o.id: o for o in db.scalars(select(Occasion).where(Occasion.id.in_(occ_ids))).all()}
        if occ_ids
        else {}
    )

    return CircleChatListResponse(
        circleId=circle.id,
        circleName=circle.name,
        participantCount=participant_count,
        notificationsMuted=_is_circle_muted(db, circle.id, current_user.id),
        messages=[
            _serialize_circle_message(
                msg,
                circle,
                current_user,
                viewer_is_admin,
                members_by_uid,
                admin_uids,
                users_by_id,
                occasions_by_id,
                db,
            )
            for msg in rows
        ],
    )


@router.post(
    "/circles/{circle_id}/messages",
    response_model=CircleChatMessagePublic,
    status_code=status.HTTP_201_CREATED,
)
def post_circle_message(
    circle_id: str,
    payload: CircleChatMessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleChatMessagePublic:
    """Send a chat message to everyone in the persistent Group."""
    circle, membership = _require_approved_circle_participant(circle_id, current_user, db)
    clean_body = payload.body.strip()
    if not clean_body:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message cannot be empty",
        )

    msg = CircleMessage(
        circleId=circle.id,
        userId=current_user.id,
        messageType="TEXT",
        body=clean_body,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    viewer_is_admin = circle.createdById == current_user.id or (
        membership is not None and membership.role == "ADMIN"
    )
    members_by_uid, admin_uids, _ = _build_circle_chat_context(circle, db)
    serialized = _serialize_circle_message(
        msg,
        circle,
        current_user,
        viewer_is_admin,
        members_by_uid,
        admin_uids,
        {current_user.id: current_user},
        {},
        db,
    )

    recipient_uids = (set(members_by_uid.keys()) | {circle.createdById}) - {current_user.id}
    if recipient_uids:
        muted_uids = {
            str(uid)
            for uid in db.scalars(
                select(CircleNotificationPreference.userId).where(
                    CircleNotificationPreference.circleId == circle.id,
                    CircleNotificationPreference.muted.is_(True),
                )
            ).all()
        }
        snippet = clean_body if len(clean_body) <= 160 else f"{clean_body[:157]}..."
        for uid in recipient_uids:
            if uid in muted_uids:
                continue
            db.add(
                CircleNotification(
                    circleId=circle.id,
                    userId=uid,
                    title=f"{circle.name} · New message",
                    message=f"{serialized.senderName}: {snippet}",
                    triggerType="CIRCLE_CHAT",
                    targetUrl=f"/circles/{circle.id}?tab=chat",
                )
            )
        db.commit()

    return serialized


@router.delete("/circles/{circle_id}/messages/{message_id}")
def delete_circle_message(
    circle_id: str,
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool | str]:
    """Delete own chat message, or allow Group admins to moderate messages."""
    circle, membership = _require_approved_circle_participant(circle_id, current_user, db)
    msg = db.scalar(
        select(CircleMessage).where(
            CircleMessage.id == message_id,
            CircleMessage.circleId == circle.id,
        )
    )
    if msg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found")

    is_admin = circle.createdById == current_user.id or (
        membership is not None and membership.role == "ADMIN"
    )
    if msg.userId != current_user.id and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the sender or group admin can delete this message",
        )
    db.delete(msg)
    db.commit()
    return {"deleted": True, "id": message_id}


@router.get(
    "/circles/{circle_id}/notifications/preference",
    response_model=CircleNotificationPreferenceResponse,
)
def get_circle_notification_preference(
    circle_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleNotificationPreferenceResponse:
    """Return whether Group chat notifications are muted for this user."""
    _require_approved_circle_participant(circle_id, current_user, db)
    return CircleNotificationPreferenceResponse(
        circleId=circle_id,
        muted=_is_circle_muted(db, circle_id, current_user.id),
    )


@router.put(
    "/circles/{circle_id}/notifications/preference",
    response_model=CircleNotificationPreferenceResponse,
)
def update_circle_notification_preference(
    circle_id: str,
    payload: CircleNotificationPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CircleNotificationPreferenceResponse:
    """Mute or unmute notifications for unified Group chat."""
    _require_approved_circle_participant(circle_id, current_user, db)
    pref = db.scalar(
        select(CircleNotificationPreference).where(
            CircleNotificationPreference.circleId == circle_id,
            CircleNotificationPreference.userId == current_user.id,
        )
    )
    if pref is None:
        pref = CircleNotificationPreference(
            circleId=circle_id,
            userId=current_user.id,
            muted=payload.muted,
        )
        db.add(pref)
    else:
        pref.muted = payload.muted
    db.commit()
    db.refresh(pref)
    return CircleNotificationPreferenceResponse(circleId=circle_id, muted=bool(pref.muted))
