"""Pydantic schemas for Photo listing, uploads, presigned R2 URLs, and bulk delete."""

from pydantic import BaseModel, Field

from app.domains.photos.reaction_schemas import PhotoReactionSummary

ALLOWED_PHOTO_MIME_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/avif",
}


class PhotoFaceBox(BaseModel):
    x: float
    y: float
    width: float
    height: float


class PhotoPublic(BaseModel):
    id: str
    fileName: str
    fileSize: int
    mimeType: str
    width: int | None
    height: int | None
    faceProcessed: bool
    faceCount: int
    faces: list[PhotoFaceBox] = Field(default_factory=list)
    occasionId: str
    uploadedById: str
    thumbnailUrl: str
    serveUrl: str
    createdAt: str
    reactionSummary: PhotoReactionSummary = Field(default_factory=PhotoReactionSummary)


class OccasionPhotoListResponse(BaseModel):
    photos: list[PhotoPublic]
    total: int
    indexedCount: int
    unindexedCount: int
    mediaToken: str | None = None


class UploadErrorItem(BaseModel):
    fileName: str
    error: str


class BatchUploadResponse(BaseModel):
    uploaded: list[PhotoPublic]
    errors: list[UploadErrorItem]
    mediaToken: str | None = None


class PresignItemRequest(BaseModel):
    fileName: str = Field(min_length=1, max_length=255)
    contentType: str = Field(min_length=1, max_length=100)
    fileSize: int = Field(gt=0)


class PresignBatchRequest(BaseModel):
    files: list[PresignItemRequest] = Field(min_length=1, max_length=100)


class PresignTarget(BaseModel):
    fileName: str
    key: str
    uploadUrl: str
    method: str = "PUT"
    headers: dict[str, str]
    expiresIn: int


class PresignBatchResponse(BaseModel):
    targets: list[PresignTarget]


class CompleteUploadItem(BaseModel):
    key: str = Field(min_length=1)
    fileName: str = Field(min_length=1, max_length=255)
    contentType: str = Field(min_length=1, max_length=100)


class CompleteUploadRequest(BaseModel):
    items: list[CompleteUploadItem] = Field(min_length=1, max_length=100)


class BulkDeleteRequest(BaseModel):
    photoIds: list[str] = Field(min_length=1, max_length=500)


class BulkDeleteResponse(BaseModel):
    deletedCount: int
    deletedIds: list[str]
