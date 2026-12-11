"""Shared occasion invitation (RSVP) schemas and helper functions for Group occasions."""

from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import is_occasion_expired, to_iso
from app.models.db_models import (
    Circle,
    CircleMember,
    CircleMessage,
    GroupNotification,
    GroupNotificationPreference,
    Occasion,
    OccasionGroupMember,
    OccasionInvitation,
    User,
    utcnow,
)

RsvpStatus = Literal["PENDING", "ACCEPTED", "DECLINED"]


class OccasionRsvpRequest(BaseModel):
    status: Literal["ACCEPTED", "DECLINED"]
    note: str | None = Field(default=None, max_length=500)


class OccasionInviteMemberPublic(BaseModel):
    userId: str
    name: str
    email: str
    isHost: bool = False
    status: RsvpStatus
    note: str | None = None
    respondedAt: str | None = None


class OccasionRsvpSummary(BaseModel):
    occasionId: str
    myStatus: RsvpStatus | None = None
    myNote: str | None = None
    acceptedCount: int = 0
    pendingCount: int = 0
    declinedCount: int = 0
    attendees: list[OccasionInviteMemberPublic] = Field(default_factory=list)
    invitations: list[OccasionInviteMemberPublic] = Field(default_factory=list)


def _typed_rsvp_status(raw: str) -> RsvpStatus:
    if raw == "ACCEPTED":
        return "ACCEPTED"
    if raw == "DECLINED":
        return "DECLINED"
    return "PENDING"


def seed_occasion_invitations_for_circle(
    db: Session,
    occasion: Occasion,
    circle: Circle,
    creator_user_id: str,
) -> list[str]:
    """Create host ACCEPTED RSVP + PENDING invites for all approved Circle members."""
    now = utcnow()
    db.add(
        OccasionInvitation(
            occasionId=occasion.id,
            userId=creator_user_id,
            status="ACCEPTED",
            respondedAt=now,
        )
    )

    member_rows = list(
        db.scalars(
            select(CircleMember).where(
                CircleMember.circleId == circle.id,
                CircleMember.status == "APPROVED",
                CircleMember.userId.is_not(None),
            )
        ).all()
    )
    invitee_ids = {cm.userId for cm in member_rows if cm.userId and cm.userId != creator_user_id}
    if circle.createdById != creator_user_id:
        invitee_ids.add(circle.createdById)

    for uid in invitee_ids:
        db.add(
            OccasionInvitation(
                occasionId=occasion.id,
                userId=uid,
                status="PENDING",
            )
        )
    return sorted(invitee_ids)


def seed_pending_invitations_for_new_circle_member(
    db: Session,
    circle_id: str,
    user_id: str,
) -> None:
    """Create PENDING invitation rows for active occasions in a Circle when a user joins."""
    occ_rows = list(
        db.scalars(
            select(Occasion).where(
                Occasion.circleId == circle_id,
                Occasion.isActive.is_(True),
            )
        ).all()
    )
    if not occ_rows:
        return

    occ_ids = [o.id for o in occ_rows]
    existing_occ_ids = {
        str(oid)
        for oid in db.scalars(
            select(OccasionInvitation.occasionId).where(
                OccasionInvitation.occasionId.in_(occ_ids),
                OccasionInvitation.userId == user_id,
            )
        ).all()
    }
    for occ in occ_rows:
        if occ.id in existing_occ_ids or is_occasion_expired(occ):
            continue
        is_creator = occ.userId == user_id
        db.add(
            OccasionInvitation(
                occasionId=occ.id,
                userId=user_id,
                status="ACCEPTED" if is_creator else "PENDING",
                respondedAt=utcnow() if is_creator else None,
            )
        )


def build_occasion_rsvp_summary(
    db: Session,
    occasion: Occasion,
    viewer_user_id: str | None,
) -> OccasionRsvpSummary:
    """Build current user's RSVP status, attending list, and per-member breakdown."""
    rsvp_rows = list(
        db.scalars(
            select(OccasionInvitation).where(OccasionInvitation.occasionId == occasion.id)
        ).all()
    )
    rsvp_by_uid = {row.userId: row for row in rsvp_rows}

    display_names: dict[str, str] = {}
    eligible_uids: set[str] = {occasion.userId}

    if occasion.circleId:
        circle = db.get(Circle, occasion.circleId)
        if circle is not None:
            eligible_uids.add(circle.createdById)
        for cm in db.scalars(
            select(CircleMember).where(
                CircleMember.circleId == occasion.circleId,
                CircleMember.status == "APPROVED",
                CircleMember.userId.is_not(None),
            )
        ).all():
            if cm.userId:
                eligible_uids.add(cm.userId)
                if cm.requestedName.strip():
                    display_names[cm.userId] = cm.requestedName.strip()
    else:
        for gm in db.scalars(
            select(OccasionGroupMember).where(
                OccasionGroupMember.occasionId == occasion.id,
                OccasionGroupMember.status == "APPROVED",
            )
        ).all():
            eligible_uids.add(gm.userId)
            if gm.requestedName.strip():
                display_names[gm.userId] = gm.requestedName.strip()
        eligible_uids |= set(rsvp_by_uid.keys())

    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(eligible_uids))).all()}
        if eligible_uids
        else {}
    )

    entries: list[OccasionInviteMemberPublic] = []
    for uid in eligible_uids:
        u = users_by_id.get(uid)
        if u is None:
            continue
        row = rsvp_by_uid.get(uid)
        is_host = uid == occasion.userId
        if row is not None:
            status_val = _typed_rsvp_status(row.status)
            note_val = row.note
            responded_val = to_iso(row.respondedAt)
        else:
            status_val = "ACCEPTED" if is_host else "PENDING"
            note_val = None
            responded_val = to_iso(occasion.createdAt) if is_host else None

        entries.append(
            OccasionInviteMemberPublic(
                userId=uid,
                name=display_names.get(uid) or u.name,
                email=u.email,
                isHost=is_host,
                status=status_val,
                note=note_val,
                respondedAt=responded_val,
            )
        )

    status_rank = {"ACCEPTED": 0, "PENDING": 1, "DECLINED": 2}
    entries.sort(
        key=lambda item: (
            status_rank.get(item.status, 9),
            0 if item.isHost else 1,
            item.name.lower(),
        )
    )

    attendees = [item for item in entries if item.status == "ACCEPTED"]
    accepted_count = len(attendees)
    pending_count = sum(1 for item in entries if item.status == "PENDING")
    declined_count = sum(1 for item in entries if item.status == "DECLINED")

    my_entry = next((item for item in entries if item.userId == viewer_user_id), None)
    return OccasionRsvpSummary(
        occasionId=occasion.id,
        myStatus=my_entry.status if my_entry else None,
        myNote=my_entry.note if my_entry else None,
        acceptedCount=accepted_count,
        pendingCount=pending_count,
        declinedCount=declined_count,
        attendees=attendees,
        invitations=entries,
    )


def send_rsvp_response_notification(
    db: Session,
    occasion: Occasion,
    responder: User,
    rsvp_status: Literal["ACCEPTED", "DECLINED"],
    note: str | None,
) -> None:
    """Notify the occasion creator when a group member accepts or declines an invitation."""
    if responder.id == occasion.userId:
        return
    is_muted = db.scalar(
        select(GroupNotificationPreference.muted).where(
            GroupNotificationPreference.occasionId == occasion.id,
            GroupNotificationPreference.userId == occasion.userId,
        )
    )
    if is_muted:
        return

    verb = "accepted" if rsvp_status == "ACCEPTED" else "declined"
    note_suffix = f" — “{note}”" if note else ""
    target = (
        f"/circles/{occasion.circleId}?tab=chat"
        if occasion.circleId
        else f"/occasions/{occasion.id}"
    )

    db.add(
        GroupNotification(
            occasionId=occasion.id,
            userId=occasion.userId,
            title=f"{occasion.name} · RSVP {verb.title()}",
            message=f"{responder.name} {verb} your invite to {occasion.name}{note_suffix}.",
            triggerType="OCCASION_RSVP",
            targetUrl=target,
            emailSent=False,
        )
    )
    db.commit()


def post_circle_occasion_invite_message(
    db: Session,
    circle_id: str,
    occasion: Occasion,
    creator: User,
) -> CircleMessage:
    """Post a celebratory occasion invitation card straight into the unified Group chat."""
    venue_part = f" at {occasion.venueName.strip()}" if occasion.venueName else ""
    body = (
        f'{creator.name} invited the group to "{occasion.name}"{venue_part} — '
        "tap below to RSVP and share memories together."
    )
    msg = CircleMessage(
        circleId=circle_id,
        userId=creator.id,
        occasionId=occasion.id,
        messageType="OCCASION_INVITE",
        body=body,
    )
    db.add(msg)
    return msg
