"""Shared Pydantic models, access control, and aggregation helpers for photo reactions."""

import re
from collections import defaultdict

from fastapi import HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import (
    ensure_public_occasion_active,
    get_approved_group_member,
    get_occasion_access,
)
from app.core.security import hash_ip, verify_photo_access_token
from app.models.db_models import Occasion, Photo, PhotoReaction, User

ALLOWED_PHOTO_REACTIONS: tuple[str, ...] = ("👍", "❤️", "😍", "🔥", "😂", "🥳", "👏")
_EMOJI_ORDER: dict[str, int] = {emoji: idx for idx, emoji in enumerate(ALLOWED_PHOTO_REACTIONS)}
_EMOJI_ALIASES: dict[str, str] = {"❤": "❤️"}
_VISITOR_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,80}$")


class PhotoReactionCount(BaseModel):
    emoji: str
    count: int
    reacted: bool = False


class PhotoReactionSummary(BaseModel):
    totalCount: int = 0
    counts: list[PhotoReactionCount] = Field(default_factory=list)


class PhotoReactionToggleRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)
    token: str | None = Field(default=None, max_length=4096)


class PhotoReactionToggleResponse(BaseModel):
    photoId: str
    occasionId: str
    emoji: str
    added: bool
    summary: PhotoReactionSummary


def normalize_reaction_emoji(raw: str) -> str:
    """Validate and canonicalize a reaction emoji against the curated gallery set."""
    cleaned = raw.strip()
    canonical = _EMOJI_ALIASES.get(cleaned, cleaned)
    if canonical not in _EMOJI_ORDER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported reaction emoji",
        )
    return canonical


def resolve_reaction_actor(
    request: Request | None,
    current_user: User | None,
) -> tuple[str, str | None]:
    """Resolve deterministic actorKey and optional userId for deduplicated reactions."""
    if current_user is not None:
        return f"user:{current_user.id}", current_user.id

    visitor_header = (request.headers.get("x-visitor-id") or "").strip() if request else ""
    if visitor_header and _VISITOR_ID_RE.fullmatch(visitor_header):
        return f"guest:{visitor_header}", None

    client_ip = request.client.host if request and request.client else None
    ip_h = hash_ip(client_ip) or "anonymous"
    return f"ip:{ip_h}", None


def require_photo_viewer_access(
    photo_id: str,
    token: str | None,
    current_user: User | None,
    db: Session,
) -> tuple[Photo, Occasion]:
    """Ensure caller has permission to view/react to this specific occasion photo."""
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found")

    occ = db.get(Occasion, photo.occasionId)
    if occ is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Occasion not found")

    is_team = (
        current_user is not None and get_occasion_access(occ.id, current_user.id, db) is not None
    )
    if is_team:
        if not occ.isActive:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Gallery not found or inactive",
            )
        return photo, occ

    occ = ensure_public_occasion_active(occ)

    is_group_member = (
        current_user is not None
        and get_approved_group_member(occ.id, current_user.id, db) is not None
    )
    if is_group_member:
        return photo, occ

    if verify_photo_access_token(token, occ.id, photo_id=photo.id) is not None:
        return photo, occ

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Authorized gallery or group access required to react to this photo",
    )


def build_reaction_summaries(
    db: Session,
    photo_ids: list[str],
    actor_key: str | None = None,
) -> dict[str, PhotoReactionSummary]:
    """Aggregate per-emoji reaction counts and caller state for a batch of photo IDs."""
    if not photo_ids:
        return {}

    counts_map: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    reacted_map: dict[str, set[str]] = defaultdict(set)

    rows = db.execute(
        select(PhotoReaction.photoId, PhotoReaction.emoji, PhotoReaction.actorKey).where(
            PhotoReaction.photoId.in_(photo_ids)
        )
    ).all()

    for pid, emoji, row_actor in rows:
        pid_str = str(pid)
        counts_map[pid_str][emoji] += 1
        if actor_key and row_actor == actor_key:
            reacted_map[pid_str].add(emoji)

    summaries: dict[str, PhotoReactionSummary] = {}
    for pid in photo_ids:
        emoji_counts = counts_map.get(pid)
        if not emoji_counts:
            summaries[pid] = PhotoReactionSummary()
            continue

        viewer_set = reacted_map.get(pid, set())
        ordered = sorted(
            emoji_counts.items(),
            key=lambda kv: (-kv[1], _EMOJI_ORDER.get(kv[0], 999)),
        )
        items = [
            PhotoReactionCount(emoji=emoji, count=cnt, reacted=(emoji in viewer_set))
            for emoji, cnt in ordered
        ]
        summaries[pid] = PhotoReactionSummary(
            totalCount=sum(c.count for c in items),
            counts=items,
        )
    return summaries


def toggle_photo_reaction(
    db: Session,
    photo: Photo,
    actor_key: str,
    user_id: str | None,
    raw_emoji: str,
) -> PhotoReactionToggleResponse:
    """Toggle a single viewer's emoji reaction on a photo and return the updated summary."""
    emoji = normalize_reaction_emoji(raw_emoji)
    existing = db.scalar(
        select(PhotoReaction).where(
            PhotoReaction.photoId == photo.id,
            PhotoReaction.actorKey == actor_key,
            PhotoReaction.emoji == emoji,
        )
    )

    if existing is not None:
        db.delete(existing)
        added = False
    else:
        db.add(
            PhotoReaction(
                photoId=photo.id,
                occasionId=photo.occasionId,
                userId=user_id,
                actorKey=actor_key,
                emoji=emoji,
            )
        )
        added = True

    db.commit()
    summary = build_reaction_summaries(db, [photo.id], actor_key=actor_key).get(
        photo.id, PhotoReactionSummary()
    )
    return PhotoReactionToggleResponse(
        photoId=photo.id,
        occasionId=photo.occasionId,
        emoji=emoji,
        added=added,
        summary=summary,
    )
