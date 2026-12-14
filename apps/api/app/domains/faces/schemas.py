"""Pydantic schemas for face indexing, server AI jobs, matching, and Smart Albums."""

from typing import Literal

from pydantic import BaseModel, Field

from app.domains.photos.reaction_schemas import PhotoReactionSummary


class FaceBoxInput(BaseModel):
    descriptor: list[float] = Field(min_length=128, max_length=512)
    x: float
    y: float
    width: float
    height: float


class SaveFacesRequest(BaseModel):
    faces: list[FaceBoxInput] = Field(default_factory=list, max_length=100)
    replace: bool = True
    modelVersion: Literal["facenet_128", "arcface_512"] = "facenet_128"


class SaveFacesResponse(BaseModel):
    photoId: str
    faceProcessed: bool
    savedCount: int


class FaceMatchRequest(BaseModel):
    accessCode: str = Field(min_length=1, max_length=32)
    descriptor: list[float] = Field(min_length=128, max_length=512)
    sensitivity: Literal["strict", "balanced", "broad"] = "balanced"


class MatchedFaceBox(BaseModel):
    x: float
    y: float
    width: float
    height: float


class MatchedPhotoItem(BaseModel):
    id: str
    fileName: str
    width: int | None
    height: int | None
    distance: float
    confidence: int
    matchedFace: MatchedFaceBox | None = None
    thumbnailUrl: str
    serveUrl: str
    createdAt: str
    reactionSummary: PhotoReactionSummary = Field(default_factory=PhotoReactionSummary)


class FaceMatchResponse(BaseModel):
    occasionId: str
    sensitivity: str
    threshold: float
    matchToken: str
    indexedPhotoCount: int
    totalPhotoCount: int
    matches: list[MatchedPhotoItem]


class SmartAlbumPublic(BaseModel):
    id: str
    occasionId: str
    name: str
    type: str
    coverPhotoId: str | None
    coverUrl: str | None
    faceBox: MatchedFaceBox | None = None
    photoCount: int
    photoIds: list[str]
    faceBoxesByPhoto: dict[str, MatchedFaceBox] = Field(default_factory=dict)
    confidenceByPhoto: dict[str, int] = Field(default_factory=dict)
    createdAt: str


class RenameAlbumRequest(BaseModel):
    albumId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=120)


class ServerIndexRequest(BaseModel):
    photoIds: list[str] | None = Field(default=None, max_length=500)
    reindexAll: bool = False


class ServerIndexJobItem(BaseModel):
    id: str
    photoId: str
    status: str
    facesDetected: int
    error: str | None = None
    createdAt: str | None = None
    completedAt: str | None = None


class ServerIndexStatusResponse(BaseModel):
    occasionId: str
    totalPhotos: int
    indexedPhotos: int
    queuedJobs: int
    runningJobs: int
    completedJobs: int
    failedJobs: int
    jobs: list[ServerIndexJobItem]


class EnqueueIndexResponse(BaseModel):
    queuedCount: int
    snapshot: ServerIndexStatusResponse
