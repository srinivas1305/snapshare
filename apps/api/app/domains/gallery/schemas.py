"""Pydantic schemas for public gallery, slideshow, downloads, and analytics events."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.domains.photos.reaction_schemas import PhotoReactionSummary

VALID_EVENT_TYPES = {
    "GALLERY_VIEW",
    "PHOTO_VIEW",
    "DOWNLOAD",
    "FACE_MATCH",
    "QR_SCAN",
    "SHARE",
    "DELIVERY",
}


class GalleryPhotoItem(BaseModel):
    id: str
    fileName: str
    width: int | None
    height: int | None
    thumbnailUrl: str
    serveUrl: str
    createdAt: str
    reactionSummary: PhotoReactionSummary = Field(default_factory=PhotoReactionSummary)


class GalleryResponse(BaseModel):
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
    accessCode: str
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
    photoCount: int
    faceProcessedCount: int
    slideshowToken: str | None = None
    photos: list[GalleryPhotoItem] = Field(default_factory=list)


class DownloadRequest(BaseModel):
    photoIds: list[str] = Field(min_length=1, max_length=500)
    token: str | None = None


class EventRecordRequest(BaseModel):
    eventType: Literal[
        "GALLERY_VIEW",
        "PHOTO_VIEW",
        "DOWNLOAD",
        "FACE_MATCH",
        "QR_SCAN",
        "SHARE",
        "DELIVERY",
    ]
    photoId: str | None = None


class GallerySinceQuery(BaseModel):
    since: datetime | None = None
