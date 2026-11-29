"""Pydantic schemas for face indexing, selfie matching, and Smart Albums."""

from typing import Literal

from pydantic import BaseModel, Field


class FaceBoxInput(BaseModel):
    descriptor: list[float] = Field(min_length=128, max_length=128)
    x: float
    y: float
    width: float
    height: float


class SaveFacesRequest(BaseModel):
    faces: list[FaceBoxInput] = Field(default_factory=list, max_length=100)
    replace: bool = True


class SaveFacesResponse(BaseModel):
    photoId: str
    faceProcessed: bool
    savedCount: int


class FaceMatchRequest(BaseModel):
    accessCode: str = Field(min_length=1, max_length=32)
    descriptor: list[float] = Field(min_length=128, max_length=128)
    sensitivity: Literal["strict", "balanced", "broad"] = "balanced"


class MatchedPhotoItem(BaseModel):
    id: str
    fileName: str
    width: int | None
    height: int | None
    distance: float
    confidence: int
    thumbnailUrl: str
    serveUrl: str
    createdAt: str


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
    photoCount: int
    photoIds: list[str]
    createdAt: str


class RenameAlbumRequest(BaseModel):
    albumId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=120)
