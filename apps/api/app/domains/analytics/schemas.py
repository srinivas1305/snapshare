"""Pydantic schemas for occasion analytics reporting."""

from pydantic import BaseModel


class DailyActivityPoint(BaseModel):
    date: str
    galleryViews: int
    photoViews: int
    downloads: int
    faceMatches: int
    shares: int


class TopPhotoMetric(BaseModel):
    photoId: str
    fileName: str
    thumbnailUrl: str
    views: int
    downloads: int
    totalScore: int


class ContributorMetric(BaseModel):
    userId: str
    name: str
    email: str
    photoCount: int
    totalBytes: int


class RecentEventItem(BaseModel):
    id: str
    eventType: str
    photoId: str | None
    createdAt: str


class OccasionAnalyticsResponse(BaseModel):
    occasionId: str
    occasionName: str
    mediaToken: str | None = None
    totalPhotos: int
    indexedPhotos: int
    totalFaces: int
    totalStorageBytes: int
    smartAlbumCount: int
    deliveryCount: int
    uniqueVisitors: int
    galleryViews: int
    photoViews: int
    downloads: int
    faceMatches: int
    qrScans: int
    shares: int
    dailyActivity: list[DailyActivityPoint]
    topPhotos: list[TopPhotoMetric]
    contributors: list[ContributorMetric]
    recentEvents: list[RecentEventItem]
