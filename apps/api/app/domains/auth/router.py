"""Authentication routes: register, login, refresh, and current user."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    get_current_user,
    sync_user_circle_invites,
    sync_user_collaborations,
    to_iso,
)
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_jwt_token,
    hash_password,
    verify_password,
)
from app.core.storage import storage
from app.domains.auth.schemas import (
    AuthTokenResponse,
    DeleteAccountRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    UserPublic,
)
from app.models.db_models import (
    Circle,
    CircleMember,
    Collaborator,
    Occasion,
    OccasionGroupMember,
    Photo,
    User,
)

router = APIRouter(prefix="/auth", tags=["Auth"])


def _build_token_response(user: User) -> AuthTokenResponse:
    settings = get_settings()
    return AuthTokenResponse(
        user=UserPublic(
            id=user.id,
            email=user.email,
            name=user.name,
            createdAt=to_iso(user.createdAt) or "",
        ),
        accessToken=create_access_token(user.id, user.email),
        refreshToken=create_refresh_token(user.id, user.email),
        tokenType="bearer",
        expiresIn=settings.jwt_access_ttl_minutes * 60,
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    """Register a photographer account, link any pending collaborator invites, and issue JWTs."""
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    user = User(
        name=payload.name.strip(),
        email=normalized_email,
        passwordHash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    sync_user_collaborations(user.id, user.email, db)
    sync_user_circle_invites(user.id, user.email, db)
    return _build_token_response(user)


@router.post("/login", response_model=AuthTokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    """Authenticate an email + password account (compatible with legacy bcrypt hashes)."""
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.passwordHash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    sync_user_collaborations(user.id, user.email, db)
    sync_user_circle_invites(user.id, user.email, db)
    return _build_token_response(user)


@router.post("/refresh", response_model=AuthTokenResponse)
def refresh_tokens(payload: RefreshRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    """Exchange a valid refresh JWT for a fresh access/refresh token pair."""
    decoded = decode_jwt_token(payload.refreshToken, expected_type="refresh")
    if decoded is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    user = db.get(User, str(decoded["sub"]))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User no longer exists",
        )
    return _build_token_response(user)


@router.get("/me", response_model=UserPublic)
def get_me(current_user: User = Depends(get_current_user)) -> UserPublic:
    """Return the authenticated user's profile."""
    return UserPublic(
        id=current_user.id,
        email=current_user.email,
        name=current_user.name,
        createdAt=to_iso(current_user.createdAt) or "",
    )


@router.delete("/me")
def delete_my_account(
    payload: DeleteAccountRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Permanently delete the authenticated account and all owned media assets."""
    if not verify_password(payload.password, current_user.passwordHash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password",
        )

    keys_to_delete: list[str] = []
    owned_occasions = list(
        db.scalars(select(Occasion).where(Occasion.userId == current_user.id)).all()
    )
    owned_ids = [occ.id for occ in owned_occasions]
    for occ in owned_occasions:
        if occ.logoUrl:
            keys_to_delete.append(occ.logoUrl)

    owned_circles = list(
        db.scalars(select(Circle).where(Circle.createdById == current_user.id)).all()
    )
    circle_ids = [c.id for c in owned_circles]
    circle_occ_ids: list[str] = []
    if circle_ids:
        circle_occ_ids = list(
            db.scalars(select(Occasion.id).where(Occasion.circleId.in_(circle_ids))).all()
        )
    all_owned_occ_ids = list(set(owned_ids + circle_occ_ids))
    photos_stmt = select(Photo).where(
        (Photo.uploadedById == current_user.id) | (Photo.occasionId.in_(all_owned_occ_ids))
        if all_owned_occ_ids
        else (Photo.uploadedById == current_user.id)
    )
    for photo in db.scalars(photos_stmt).all():
        keys_to_delete.append(photo.originalPath)
        if photo.thumbnailPath:
            keys_to_delete.append(photo.thumbnailPath)

    if keys_to_delete:
        storage.delete_files(keys_to_delete)

    db.execute(
        update(Collaborator).where(Collaborator.userId == current_user.id).values(userId=None)
    )
    db.execute(
        update(OccasionGroupMember)
        .where(OccasionGroupMember.reviewedById == current_user.id)
        .values(reviewedById=None)
    )
    db.execute(
        update(CircleMember)
        .where(CircleMember.invitedById == current_user.id)
        .values(invitedById=None)
    )
    db.execute(
        update(CircleMember)
        .where(CircleMember.reviewedById == current_user.id)
        .values(reviewedById=None)
    )
    db.delete(current_user)
    db.commit()
    return {"deleted": True}
