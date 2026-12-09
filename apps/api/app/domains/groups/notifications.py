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
from app.models.db_models import GroupNotification, Occasion, OccasionGroupMember, User

logger = logging.getLogger(__name__)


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
    if not members:
        return [], [], 0

    user_ids = [m.userId for m in members]
    users_by_id = {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}

    title = (
        f"{occasion.name} · Event Reminder"
        if trigger_type == "SCHEDULED"
        else f"{occasion.name} · Group Update"
    )
    body_message = (
        (custom_message or "").strip()
        or (occasion.notificationMessage or "").strip()
        or (
            f"{occasion.name} is happening today! Open the group gallery to browse "
            "all event photos or scan a selfie to find yours."
        )
    )
    target_url = f"{target_base_url.rstrip('/')}/groups/{occasion.id}"

    created_rows: list[GroupNotification] = []
    notified_names: list[str] = []
    email_sent_count = 0

    for member in members:
        user = users_by_id.get(member.userId)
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
            emailSent=emailed,
        )
        db.add(row)
        created_rows.append(row)
        notified_names.append(member.requestedName or user.name)

    db.commit()
    for row in created_rows:
        db.refresh(row)
    return created_rows, notified_names, email_sent_count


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
