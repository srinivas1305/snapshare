"""Group reminder notifications, Resend email dispatch, and background scheduler."""

import html
import logging
import os
import threading
from datetime import UTC, datetime

import httpx
from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.deps import ensure_utc, is_occasion_expired, resolve_frontend_base_url
from app.models.db_models import (
    CircleMember,
    GroupNotification,
    GroupNotificationPreference,
    Occasion,
    OccasionGroupMember,
    Photo,
    User,
)

logger = logging.getLogger(__name__)


def muted_user_ids_for_occasion(db: Session, occasion_id: str) -> set[str]:
    """Return userIds that explicitly muted notifications for this occasion."""
    return {
        str(uid)
        for uid in db.scalars(
            select(GroupNotificationPreference.userId).where(
                GroupNotificationPreference.occasionId == occasion_id,
                GroupNotificationPreference.muted.is_(True),
            )
        ).all()
    }


def is_user_muted_for_occasion(db: Session, occasion_id: str, user_id: str) -> bool:
    """Return True when a user has muted notifications for an occasion."""
    pref = db.scalar(
        select(GroupNotificationPreference.muted).where(
            GroupNotificationPreference.occasionId == occasion_id,
            GroupNotificationPreference.userId == user_id,
        )
    )
    return bool(pref)


def set_user_notification_mute(
    db: Session,
    occasion_id: str,
    user_id: str,
    muted: bool,
) -> bool:
    """Persist per-occasion mute preference for a group participant or host."""
    pref = db.scalar(
        select(GroupNotificationPreference).where(
            GroupNotificationPreference.occasionId == occasion_id,
            GroupNotificationPreference.userId == user_id,
        )
    )
    if pref is None:
        pref = GroupNotificationPreference(occasionId=occasion_id, userId=user_id, muted=muted)
        db.add(pref)
    else:
        pref.muted = muted
    db.commit()
    db.refresh(pref)
    return bool(pref.muted)


def _send_group_notification_email(
    recipient_email: str,
    occasion_name: str,
    title: str,
    message: str,
    target_url: str,
) -> bool:
    settings = get_settings()
    if not settings.resend_api_key.strip() or not recipient_email.strip():
        return False

    safe_title = html.escape(title)
    safe_occasion = html.escape(occasion_name)
    safe_msg = html.escape(message)
    safe_url = html.escape(target_url)

    html_body = (
        "<div style='font-family:sans-serif;max-width:560px;margin:0 auto'>"
        f"<h2>{safe_title}</h2>"
        f"<p><strong>{safe_occasion}</strong></p>"
        f"<p>{safe_msg}</p>"
        f"<p><a href='{safe_url}' style='display:inline-block;padding:12px 20px;"
        "background:#18181b;color:#fff;text-decoration:none;border-radius:8px'>"
        "Open Group Gallery</a></p>"
        f"<p style='color:#666;font-size:12px'>Link: {safe_url}</p>"
        "</div>"
    )
    try:
        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.resend_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.email_from,
                "to": [recipient_email],
                "subject": title,
                "html": html_body,
            },
            timeout=10.0,
        )
        return resp.status_code in (200, 201, 202)
    except (httpx.HTTPError, OSError):
        return False


def send_group_notifications_for_occasion(
    db: Session,
    occasion: Occasion,
    trigger_type: str,
    target_base_url: str,
    custom_message: str | None = None,
) -> tuple[list[GroupNotification], list[str], int]:
    """Create in-app notifications (and optional emails) for all approved group members."""
    members = list(
        db.scalars(
            select(OccasionGroupMember)
            .where(
                OccasionGroupMember.occasionId == occasion.id,
                OccasionGroupMember.status == "APPROVED",
            )
            .order_by(OccasionGroupMember.createdAt.asc())
        ).all()
    )
    recipients_by_uid: dict[str, str] = {}
    for member in members:
        recipients_by_uid[member.userId] = member.requestedName
    if occasion.circleId:
        circle_members = list(
            db.scalars(
                select(CircleMember)
                .where(
                    CircleMember.circleId == occasion.circleId,
                    CircleMember.status == "APPROVED",
                    CircleMember.userId.is_not(None),
                )
                .order_by(CircleMember.createdAt.asc())
            ).all()
        )
        for cm in circle_members:
            if cm.userId and cm.userId != occasion.userId:
                recipients_by_uid.setdefault(cm.userId, cm.requestedName)

    if not recipients_by_uid:
        return [], [], 0

    user_ids = list(recipients_by_uid.keys())
    users_by_id = {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}

    title = (
        f"{occasion.name} · Event Reminder"
        if trigger_type == "SCHEDULED"
        else f"{occasion.name} · Group Update"
    )
    venue_suffix = f" at {occasion.venueName.strip()}" if occasion.venueName else ""
    body_message = (
        (custom_message or "").strip()
        or (occasion.notificationMessage or "").strip()
        or (
            f"{occasion.name} is happening today{venue_suffix}! Open the group gallery to "
            "browse all event photos or scan a selfie to find yours."
        )
    )
    target_url = f"{target_base_url.rstrip('/')}/groups/{occasion.id}"

    created_rows: list[GroupNotification] = []
    notified_names: list[str] = []
    email_sent_count = 0
    muted_ids = muted_user_ids_for_occasion(db, occasion.id)

    for recipient_uid, recipient_name in recipients_by_uid.items():
        if recipient_uid in muted_ids:
            continue
        user = users_by_id.get(recipient_uid)
        if user is None:
            continue
        emailed = _send_group_notification_email(
            recipient_email=user.email,
            occasion_name=occasion.name,
            title=title,
            message=body_message,
            target_url=target_url,
        )
        if emailed:
            email_sent_count += 1
        row = GroupNotification(
            occasionId=occasion.id,
            userId=user.id,
            title=title,
            message=body_message,
            triggerType=trigger_type,
            targetUrl=f"/groups/{occasion.id}",
            emailSent=emailed,
        )
        db.add(row)
        created_rows.append(row)
        notified_names.append(recipient_name or user.name)

    if created_rows:
        db.commit()
        for row in created_rows:
            db.refresh(row)
    return created_rows, notified_names, email_sent_count


def send_chat_message_notifications(
    db: Session,
    occasion: Occasion,
    sender_user_id: str,
    sender_name: str,
    message_body: str,
    studio_team_user_ids: set[str],
    approved_member_user_ids: set[str],
) -> int:
    """Create in-app notifications for unmuted group participants when a chat message is sent."""
    recipients = (studio_team_user_ids | approved_member_user_ids) - {sender_user_id}
    if not recipients:
        return 0

    muted_ids = muted_user_ids_for_occasion(db, occasion.id)
    unmuted = [uid for uid in recipients if uid not in muted_ids]
    if not unmuted:
        return 0

    snippet = message_body.strip()
    if len(snippet) > 160:
        snippet = f"{snippet[:157]}..."
    title = f"{occasion.name} · New group message"
    body = f"{sender_name}: {snippet}"

    for uid in unmuted:
        route_url = (
            f"/occasions/{occasion.id}?tab=group"
            if uid in studio_team_user_ids
            else f"/groups/{occasion.id}?tab=chat"
        )
        db.add(
            GroupNotification(
                occasionId=occasion.id,
                userId=uid,
                title=title,
                message=body,
                triggerType="CHAT_MESSAGE",
                targetUrl=route_url,
                emailSent=False,
            )
        )
    db.commit()
    return len(unmuted)


def send_photo_reaction_notification(
    db: Session,
    occasion: Occasion,
    photo: Photo,
    reactor_user_id: str | None,
    reactor_name: str,
    emoji: str,
    people_count: int,
) -> bool:
    """Notify occasion host when someone likes or reacts to a photo (unless muted)."""
    if reactor_user_id == occasion.userId:
        return False
    if is_user_muted_for_occasion(db, occasion.id, occasion.userId):
        return False

    is_like = emoji in ("❤️", "👍")
    count_label = f"{people_count} {'person' if people_count == 1 else 'people'}"
    if is_like:
        title = f"{occasion.name} · Photo liked"
        message = (
            f"{reactor_name} recently liked {photo.fileName} ({count_label} liked this picture)."
        )
    else:
        title = f"{occasion.name} · Photo reaction"
        message = (
            f"{reactor_name} recently reacted {emoji} to {photo.fileName} "
            f"({count_label} reacted to this picture)."
        )

    db.add(
        GroupNotification(
            occasionId=occasion.id,
            userId=occasion.userId,
            title=title,
            message=message,
            triggerType="PHOTO_LIKE",
            targetUrl=f"/occasions/{occasion.id}?photo={photo.id}",
            emailSent=False,
        )
    )
    db.commit()
    return True


def dispatch_due_notifications(
    db: Session,
    base_url: str | None = None,
    now: datetime | None = None,
) -> int:
    """Trigger scheduled occasion-day group notifications whose notificationAt has arrived."""
    current = ensure_utc(now) if now is not None else datetime.now(UTC)
    candidates = list(
        db.scalars(
            select(Occasion).where(
                Occasion.isActive.is_(True),
                Occasion.notificationAt.is_not(None),
                Occasion.notificationSentAt.is_(None),
            )
        ).all()
    )

    triggered_occasions = 0
    resolved_base = (base_url or resolve_frontend_base_url(None)).rstrip("/")

    for occ in candidates:
        if occ.notificationAt is None:
            continue
        if ensure_utc(occ.notificationAt) > current:
            continue
        if is_occasion_expired(occ, now=current):
            continue

        claimed = db.execute(
            update(Occasion)
            .where(Occasion.id == occ.id, Occasion.notificationSentAt.is_(None))
            .values(notificationSentAt=current)
        )
        if claimed.rowcount != 1:
            db.rollback()
            continue
        db.commit()
        db.refresh(occ)

        send_group_notifications_for_occasion(
            db=db,
            occasion=occ,
            trigger_type="SCHEDULED",
            target_base_url=resolved_base,
        )
        triggered_occasions += 1

    return triggered_occasions


class NotificationScheduler:
    """Lightweight daemon scheduler checking due occasion-day group notifications."""

    def __init__(self, check_interval_seconds: float = 15.0) -> None:
        self._interval = check_interval_seconds
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    def start(self) -> None:
        if os.environ.get("PYTEST_CURRENT_TEST"):
            return
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._run_loop,
                name="group-notification-scheduler",
                daemon=True,
            )
            self._thread.start()

    def shutdown(self) -> None:
        with self._lock:
            self._stop_event.set()
            thread = self._thread
            self._thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)

    def _run_loop(self) -> None:
        while not self._stop_event.wait(self._interval):
            db = SessionLocal()
            try:
                dispatch_due_notifications(db)
            except (SQLAlchemyError, RuntimeError, OSError) as exc:
                logger.warning("Scheduled group notification check skipped: %s", exc)
            finally:
                db.close()


notification_scheduler = NotificationScheduler()
