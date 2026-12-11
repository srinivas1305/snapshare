"""Shared Pydantic models, access control, and aggregation helpers for photo reactions."""

import re
from collections import defaultdict
from datetime import UTC

from fastapi import HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import (
    ensure_public_occasion_active,
    get_occasion_access,
    has_approved_occasion_or_circle_access,
    is_occasion_circle_restricted,
    require_occasion_circle_access_if_restricted,
    to_iso,
)
from app.core.security import hash_ip, verify_photo_access_token
from app.domains.photos.reaction_schemas import (
    PhotoReactionCount,
    PhotoReactionSummary,
    PhotoReactionToggleRequest,
    PhotoReactionToggleResponse,
    PhotoReactorPublic,
)
from app.models.db_models import Occasion, OccasionGroupMember, Photo, PhotoReaction, User

ALLOWED_PHOTO_REACTIONS: tuple[str, ...] = ("👍", "❤️", "😍", "🔥", "😂", "🥳", "👏")
_EMOJI_ORDER: dict[str, int] = {emoji: idx for idx, emoji in enumerate(ALLOWED_PHOTO_REACTIONS)}
_EMOJI_ALIASES: dict[str, str] = {"❤": "❤️"}
_LIKE_EMOJIS: frozenset[str] = frozenset({"❤️", "👍"})
_VISITOR_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,80}$")

__all__ = [
    "ALLOWED_PHOTO_REACTIONS",
    "PhotoReactionCount",
    "PhotoReactionSummary",
    "PhotoReactionToggleRequest",
    "PhotoReactionToggleResponse",
    "PhotoReactorPublic",
    "build_reaction_summaries",
    "normalize_reaction_emoji",
    "require_photo_viewer_access",
    "resolve_reaction_actor",
    "resolve_reactor_display_name",
    "toggle_photo_reaction",
]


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

    is_group_member = current_user is not None and has_approved_occasion_or_circle_access(
        occ, current_user.id, db
    )
    if is_group_member:
        return photo, occ

    if is_occasion_circle_restricted(occ):
        require_occasion_circle_access_if_restricted(occ, current_user, db)

    if verify_photo_access_token(token, occ.id, photo_id=photo.id) is not None:
        return photo, occ

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Authorized gallery or group access required to react to this photo",
    )


def resolve_reactor_display_name(
    db: Session,
    occasion_id: str,
    current_user: User | None,
) -> str:
    """Resolve human-readable display name for reaction attribution."""
    if current_user is None:
        return "Gallery Guest"
    member = db.scalar(
        select(OccasionGroupMember).where(
            OccasionGroupMember.occasionId == occasion_id,
            OccasionGroupMember.userId == current_user.id,
        )
    )
    if member is not None and member.requestedName.strip():
        return member.requestedName.strip()
    return current_user.name.strip() or "Group Member"


def build_reaction_summaries(
    db: Session,
    photo_ids: list[str],
    actor_key: str | None = None,
    include_reactors: bool = False,
) -> dict[str, PhotoReactionSummary]:
    """Aggregate per-emoji reaction counts, people counts, and optional reactor list."""
    if not photo_ids:
        return {}

    counts_map: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    reacted_map: dict[str, set[str]] = defaultdict(set)
    actors_by_photo: dict[str, set[str]] = defaultdict(set)
    like_actors_by_photo: dict[str, set[str]] = defaultdict(set)
    reactor_entries: dict[str, dict[str, dict]] = defaultdict(dict)

    rows = db.scalars(
        select(PhotoReaction)
        .where(PhotoReaction.photoId.in_(photo_ids))
        .order_by(PhotoReaction.createdAt.desc())
    ).all()

    user_ids = {str(r.userId) for r in rows if r.userId} if include_reactors else set()
    users_by_id = (
        {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()}
        if user_ids
        else {}
    )

    for row in rows:
        pid_str = str(row.photoId)
        counts_map[pid_str][row.emoji] += 1
        actors_by_photo[pid_str].add(row.actorKey)
        if row.emoji in _LIKE_EMOJIS:
            like_actors_by_photo[pid_str].add(row.actorKey)
        if actor_key and row.actorKey == actor_key:
            reacted_map[pid_str].add(row.emoji)

        if include_reactors:
            entry = reactor_entries[pid_str].get(row.actorKey)
            if entry is None:
                fallback_user = users_by_id.get(row.userId) if row.userId else None
                display_name = (
                    (row.actorName or "").strip()
                    or (fallback_user.name if fallback_user else "")
                    or "Gallery Guest"
                )
                created_utc = (
                    row.createdAt.replace(tzinfo=UTC)
                    if row.createdAt.tzinfo is None
                    else row.createdAt.astimezone(UTC)
                )
                entry = {
                    "name": display_name,
                    "emojis": [row.emoji],
                    "latest": created_utc,
                    "reactedAt": to_iso(created_utc) or "",
                }
                reactor_entries[pid_str][row.actorKey] = entry
            elif row.emoji not in entry["emojis"]:
                entry["emojis"].append(row.emoji)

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
        reactors_list: list[PhotoReactorPublic] = []
        if include_reactors:
            sorted_entries = sorted(
                reactor_entries.get(pid, {}).values(),
                key=lambda e: e["latest"],
                reverse=True,
            )
            reactors_list = [
                PhotoReactorPublic(
                    name=e["name"],
                    emojis=sorted(e["emojis"], key=lambda em: _EMOJI_ORDER.get(em, 999)),
                    reactedAt=e["reactedAt"],
                )
                for e in sorted_entries
            ]

        summaries[pid] = PhotoReactionSummary(
            totalCount=sum(c.count for c in items),
            peopleCount=len(actors_by_photo.get(pid, set())),
            likePeopleCount=len(like_actors_by_photo.get(pid, set())),
            counts=items,
            reactors=reactors_list,
        )
    return summaries


def toggle_photo_reaction(
    db: Session,
    occasion: Occasion,
    photo: Photo,
    actor_key: str,
    user_id: str | None,
    reactor_name: str,
    raw_emoji: str,
) -> PhotoReactionToggleResponse:
    """Toggle a viewer's reaction, notify host when newly added, and return summary."""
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
                actorName=reactor_name,
                emoji=emoji,
            )
        )
        added = True

    db.commit()
    summary = build_reaction_summaries(
        db,
        [photo.id],
        actor_key=actor_key,
        include_reactors=(user_id is not None),
    ).get(photo.id, PhotoReactionSummary())

    if added:
        from app.domains.groups.notifications import send_photo_reaction_notification

        people_count = summary.likePeopleCount if emoji in _LIKE_EMOJIS else summary.peopleCount
        send_photo_reaction_notification(
            db=db,
            occasion=occasion,
            photo=photo,
            reactor_user_id=user_id,
            reactor_name=reactor_name,
            emoji=emoji,
            people_count=max(1, people_count),
        )

    return PhotoReactionToggleResponse(
        photoId=photo.id,
        occasionId=photo.occasionId,
        emoji=emoji,
        added=added,
        summary=summary,
    )
