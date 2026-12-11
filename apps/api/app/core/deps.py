"""Shared FastAPI dependencies, access-control checks, and serializer helpers."""

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import decode_jwt_token, generate_access_code
from app.core.security import generate_access_code as generate_code_token
from app.models.db_models import (
    Circle,
    CircleMember,
    Collaborator,
    Occasion,
    OccasionGroupMember,
    User,
)

_bearer_scheme = HTTPBearer(auto_error=False)


def to_iso(dt: datetime | None) -> str | None:
    """Serialize naive (SQLite) or timezone-aware datetimes to ISO-8601 UTC."""
    if dt is None:
        return None
    aware = dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)
    return aware.isoformat().replace("+00:00", "Z")


def logo_public_url(logo_path: str | None) -> str | None:
    """Normalize stored logo path into an API serving URL."""
    if not logo_path:
        return None
    if logo_path.startswith(("http://", "https://", "/api/")):
        return logo_path
    return f"/api/v1/logos/{Path(logo_path).name}"


def sync_user_collaborations(user_id: str, email: str, db: Session) -> None:
    """Attach unlinked collaborator invitations matching the user's lowercase email."""
    normalized = email.strip().lower()
    if not normalized:
        return
    pending = db.scalars(
        select(Collaborator).where(
            Collaborator.invitedEmail == normalized,
            Collaborator.userId.is_(None),
        )
    ).all()
    if not pending:
        return
    for collab in pending:
        collab.userId = user_id
    db.commit()


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """Resolve authenticated User from Bearer access JWT when provided and valid."""
    if credentials is None or not credentials.credentials:
        return None
    payload = decode_jwt_token(credentials.credentials, expected_type="access")
    if payload is None:
        return None
    return db.get(User, str(payload["sub"]))


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    """Require an authenticated user or raise 401 Unauthorized."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


@dataclass(frozen=True)
class OccasionAccess:
    """Resolved authorization context for an occasion and acting user."""

    occasion: Occasion
    role: Literal["OWNER", "EDITOR"]
    is_owner: bool


def get_occasion_access(occasion_id: str, user_id: str, db: Session) -> OccasionAccess | None:
    """Check whether user owns or is an ACCEPTED collaborator on the occasion."""
    occasion = db.get(Occasion, occasion_id)
    if occasion is None:
        return None
    if occasion.userId == user_id:
        return OccasionAccess(occasion=occasion, role="OWNER", is_owner=True)

    collab = db.scalar(
        select(Collaborator).where(
            Collaborator.occasionId == occasion_id,
            Collaborator.userId == user_id,
            Collaborator.status == "ACCEPTED",
        )
    )
    if collab is None:
        return None
    role: Literal["OWNER", "EDITOR"] = "OWNER" if collab.role == "OWNER" else "EDITOR"
    return OccasionAccess(occasion=occasion, role=role, is_owner=(role == "OWNER"))


def require_occasion_access(
    occasion_id: str,
    user: User,
    db: Session,
    owner_only: bool = False,
) -> OccasionAccess:
    """Verify occasion exists and current user holds required role."""
    occasion = db.get(Occasion, occasion_id)
    if occasion is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Occasion not found")
    access = get_occasion_access(occasion_id, user.id, db)
    if access is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this occasion",
        )
    if owner_only and not access.is_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only occasion owners can perform this action",
        )
    return access


def _extract_origin(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    parsed = urlsplit(raw_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")


def _is_localhost_origin(origin: str) -> bool:
    host = (urlsplit(origin).hostname or "").lower()
    return host in {"localhost", "127.0.0.1", "0.0.0.0", "::1"}


def _is_allowed_frontend_origin(origin: str, settings: Settings) -> bool:
    if origin in {o.rstrip("/") for o in settings.cors_origins_list}:
        return True
    pattern = settings.cors_origin_regex.strip()
    if pattern:
        try:
            if re.fullmatch(pattern, origin):
                return True
        except re.error:
            return False
    return False


def resolve_frontend_base_url(
    request: Request | None,
    explicit_base_url: str | None = None,
) -> str:
    """Resolve a trusted public frontend origin for QR codes and delivery URLs."""
    settings = get_settings()
    configured_base = settings.app_base_url.strip().rstrip("/") or "http://localhost:3000"

    candidates = [explicit_base_url]
    if request is not None:
        candidates.extend([request.headers.get("origin"), request.headers.get("referer")])

    for raw in candidates:
        candidate = _extract_origin(raw)
        if (
            candidate
            and _is_allowed_frontend_origin(candidate, settings)
            and (not _is_localhost_origin(candidate) or _is_localhost_origin(configured_base))
        ):
            return candidate

    if _is_localhost_origin(configured_base):
        for origin in settings.cors_origins_list:
            normalized = origin.rstrip("/")
            if normalized.startswith(("http://", "https://")) and not _is_localhost_origin(
                normalized
            ):
                return normalized

    return configured_base


def ensure_utc(dt: datetime) -> datetime:
    """Normalize naive (SQLite) or timezone-aware datetimes to timezone-aware UTC."""
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def compute_expires_at(occasion_date: datetime, duration_days: int | None) -> datetime | None:
    """Calculate occasion expiry timestamp counted from the occasion date."""
    if duration_days is None:
        return None
    return ensure_utc(occasion_date) + timedelta(days=duration_days)


def resolved_expires_at(occasion: Occasion) -> datetime | None:
    """Return explicit or derived expiry timestamp for an occasion."""
    if occasion.expiresAt is not None:
        return ensure_utc(occasion.expiresAt)
    if occasion.durationDays is not None:
        return compute_expires_at(occasion.date, occasion.durationDays)
    return None


def is_occasion_expired(occasion: Occasion, now: datetime | None = None) -> bool:
    """Check whether the occasion validity window has elapsed."""
    expires_at = resolved_expires_at(occasion)
    if expires_at is None:
        return False
    current = ensure_utc(now) if now is not None else datetime.now(UTC)
    return current >= expires_at


def ensure_public_occasion_active(occasion: Occasion | None) -> Occasion:
    """Ensure a public occasion exists, is active, and has not expired."""
    if occasion is None or not occasion.isActive:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Gallery not found or inactive",
        )
    if is_occasion_expired(occasion):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This occasion gallery has expired and is no longer accepting guest access.",
        )
    return occasion


def require_active_public_occasion_by_code(access_code: str, db: Session) -> Occasion:
    """Look up an occasion by guest code and enforce active & unexpired status."""
    occ = db.scalar(select(Occasion).where(Occasion.accessCode == access_code.strip().upper()))
    return ensure_public_occasion_active(occ)


def get_approved_group_member(
    occasion_id: str,
    user_id: str,
    db: Session,
) -> OccasionGroupMember | None:
    """Return approved group membership row if user has been admitted to the occasion group."""
    return db.scalar(
        select(OccasionGroupMember).where(
            OccasionGroupMember.occasionId == occasion_id,
            OccasionGroupMember.userId == user_id,
            OccasionGroupMember.status == "APPROVED",
        )
    )


def sync_user_circle_invites(user_id: str, email: str, db: Session) -> None:
    """Attach any pending direct email Circle invitations matching the user's email."""
    normalized = email.strip().lower()
    if not normalized:
        return
    pending_rows = list(
        db.scalars(
            select(CircleMember).where(
                CircleMember.invitedEmail == normalized,
                CircleMember.userId.is_(None),
            )
        ).all()
    )
    if not pending_rows:
        return

    user = db.get(User, user_id)
    for row in pending_rows:
        existing = db.scalar(
            select(CircleMember).where(
                CircleMember.circleId == row.circleId,
                CircleMember.userId == user_id,
            )
        )
        if existing is not None:
            if row.status == "APPROVED" and existing.status != "APPROVED":
                existing.status = "APPROVED"
                if row.role == "ADMIN":
                    existing.role = "ADMIN"
                existing.reviewedById = row.reviewedById
                existing.reviewedAt = row.reviewedAt
            if not existing.invitedEmail:
                existing.invitedEmail = normalized
            db.delete(row)
        else:
            row.userId = user_id
            if user is not None and "@" in row.requestedName and user.name.strip():
                row.requestedName = user.name.strip()
    db.commit()


def get_approved_circle_member(
    circle_id: str,
    user_id: str,
    db: Session,
) -> CircleMember | None:
    """Return approved CircleMember row if the user belongs to the specified persistent Group."""
    return db.scalar(
        select(CircleMember).where(
            CircleMember.circleId == circle_id,
            CircleMember.userId == user_id,
            CircleMember.status == "APPROVED",
        )
    )


def generate_unique_circle_invite_code(db: Session) -> str:
    """Generate a unique 10-character shareable invite code for a persistent Group."""
    for _ in range(25):
        candidate = generate_code_token(10)
        exists = db.scalar(select(Circle.id).where(Circle.inviteCode == candidate))
        if exists is None:
            return candidate
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Could not generate unique group invite code",
    )


def is_occasion_circle_restricted(occasion: Occasion) -> bool:
    """Return True if occasion access is restricted to members of a persistent Group."""
    return bool(occasion.circleId or occasion.groupRestricted)


def user_has_circle_occasion_access(occasion: Occasion, user: User | None, db: Session) -> bool:
    """Check whether a user may access a group-restricted occasion."""
    if not is_occasion_circle_restricted(occasion):
        return True
    if user is None:
        return False
    access = get_occasion_access(occasion.id, user.id, db)
    if access is not None:
        return True
    if occasion.circleId:
        return get_approved_circle_member(occasion.circleId, user.id, db) is not None
    return get_approved_group_member(occasion.id, user.id, db) is not None


def require_occasion_circle_access_if_restricted(
    occasion: Occasion,
    current_user: User | None,
    db: Session,
) -> Occasion:
    """Enforce 403 Forbidden for non-members on any group-restricted occasion."""
    if not is_occasion_circle_restricted(occasion):
        return occasion
    if current_user is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "This occasion is private to its group members. "
                "Please sign in with an approved group account."
            ),
        )
    if not user_has_circle_occasion_access(occasion, current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This occasion is restricted to members of its group.",
        )
    return occasion


def has_approved_occasion_or_circle_access(
    occasion: Occasion,
    user_id: str,
    db: Session,
) -> bool:
    """Check approved membership on either the occasion's persistent Group or occasion group."""
    if occasion.circleId:
        return get_approved_circle_member(occasion.circleId, user_id, db) is not None
    return get_approved_group_member(occasion.id, user_id, db) is not None


def generate_unique_group_invite_code(db: Session) -> str:
    """Generate a unique uppercase code dedicated to occasion group join links."""
    for _ in range(12):
        code = generate_access_code(10)
        exists = db.scalar(select(Occasion.id).where(Occasion.groupInviteCode == code))
        if exists is None:
            return code
    raise HTTPException(status_code=500, detail="Unable to allocate unique group invite code")


def ensure_group_invite_code(occasion: Occasion, db: Session) -> str:
    """Lazily allocate and persist a groupInviteCode for legacy occasions."""
    if occasion.groupInviteCode:
        return occasion.groupInviteCode
    occasion.groupInviteCode = generate_unique_group_invite_code(db)
    db.commit()
    db.refresh(occasion)
    return occasion.groupInviteCode
