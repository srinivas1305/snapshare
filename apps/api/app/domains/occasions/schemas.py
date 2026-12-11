"""Pydantic schemas for Occasions, branding, QR codes, and collaborators."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

HEX_COLOR_PATTERN = r"^#[0-9a-fA-F]{6}$"


class OccasionCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    venueName: str | None = Field(default=None, max_length=200)
    venueAddress: str | None = Field(default=None, max_length=500)
    venueLat: float | None = Field(default=None, ge=-90.0, le=90.0)
    venueLng: float | None = Field(default=None, ge=-180.0, le=180.0)
    venuePlaceId: str | None = Field(default=None, max_length=200)
    date: datetime
    durationDays: int | None = Field(default=None, ge=1, le=3650)
    notificationAt: datetime | None = None
    notificationMessage: str | None = Field(default=None, max_length=500)
    brandName: str | None = Field(default=None, max_length=120)
    accentColor: str = Field(default="#18181b", pattern=HEX_COLOR_PATTERN)
    photographerBio: str | None = Field(default=None, max_length=1000)
    slideshowEnabled: bool = False
    slideshowInterval: int = Field(default=5, ge=2, le=30)
    circleId: str | None = Field(default=None, max_length=64)


class OccasionUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    venueName: str | None = Field(default=None, max_length=200)
    venueAddress: str | None = Field(default=None, max_length=500)
    venueLat: float | None = Field(default=None, ge=-90.0, le=90.0)
    venueLng: float | None = Field(default=None, ge=-180.0, le=180.0)
    venuePlaceId: str | None = Field(default=None, max_length=200)
    date: datetime | None = None
    durationDays: int | None = Field(default=None, ge=1, le=3650)
    notificationAt: datetime | None = None
    notificationMessage: str | None = Field(default=None, max_length=500)
    isActive: bool | None = None
    brandName: str | None = Field(default=None, max_length=120)
    accentColor: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)
    photographerBio: str | None = Field(default=None, max_length=1000)
    slideshowEnabled: bool | None = None
    slideshowInterval: int | None = Field(default=None, ge=2, le=30)


class OccasionSummary(BaseModel):
    id: str
    name: str
    description: str | None
    venueName: str | None = None
    venueAddress: str | None = None
    venueLat: float | None = None
    venueLng: float | None = None
    venuePlaceId: str | None = None
    venueMapUrl: str | None = None
    date: str
    durationDays: int | None = None
    expiresAt: str | None = None
    isExpired: bool = False
    notificationAt: str | None = None
    notificationMessage: str | None = None
    notificationSentAt: str | None = None
    accessCode: str
    groupInviteCode: str | None = None
    isActive: bool
    brandName: str | None
    accentColor: str
    logoUrl: str | None
    photographerBio: str | None
    slideshowEnabled: bool
    slideshowInterval: int
    circleId: str | None = None
    circleName: str | None = None
    groupRestricted: bool = False
    userId: str
    role: Literal["OWNER", "EDITOR"]
    isOwner: bool
    photoCount: int
    faceProcessedCount: int
    collaboratorCount: int
    pendingGroupRequestCount: int = 0
    previewThumbnailUrls: list[str] = Field(default_factory=list)
    mediaToken: str | None = None
    createdAt: str
    updatedAt: str


class OccasionQrResponse(BaseModel):
    accessCode: str
    guestUrl: str
    qrDataUrl: str


class LogoUploadResponse(BaseModel):
    logoUrl: str


class CollaboratorInviteRequest(BaseModel):
    email: EmailStr
    role: Literal["EDITOR", "OWNER"] = "EDITOR"


class CollaboratorPublic(BaseModel):
    id: str
    occasionId: str
    userId: str | None
    invitedEmail: str
    role: str
    status: str
    userName: str | None
    createdAt: str


class CollaborationInviteItem(BaseModel):
    id: str
    occasionId: str
    occasionName: str
    occasionDate: str
    accessCode: str
    ownerName: str
    ownerEmail: str
    role: str
    status: str
    createdAt: str


class CollaborationActionRequest(BaseModel):
    action: Literal["accept", "decline"]
