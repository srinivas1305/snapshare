"""Pydantic schemas for occasion group invites, join requests, and group galleries."""

from typing import Literal

from pydantic import BaseModel, Field


class GroupJoinRequestCreate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=500)


class GroupRequestReviewAction(BaseModel):
    action: Literal["approve", "decline"]


class GroupMemberPublic(BaseModel):
    id: str
    occasionId: str
    userId: str
    userName: str
    userEmail: str
    requestedName: str
    note: str | None = None
    status: Literal["PENDING", "APPROVED", "DECLINED"]
    createdAt: str
    reviewedAt: str | None = None


class GroupInvitePreviewResponse(BaseModel):
    occasionId: str
    name: str
    description: str | None
    date: str
    expiresAt: str | None = None
    isExpired: bool = False
    brandName: str | None
    accentColor: str
    logoUrl: str | None
    photographerBio: str | None
    ownerName: str
    photoCount: int
    faceProcessedCount: int
    inviteCode: str
    isStudioTeam: bool = False
    myMembership: GroupMemberPublic | None = None


class OccasionGroupManageResponse(BaseModel):
    occasionId: str
    inviteCode: str
    inviteUrl: str
    pendingCount: int
    approvedCount: int
    declinedCount: int
    members: list[GroupMemberPublic] = Field(default_factory=list)


class GroupInviteRotateResponse(BaseModel):
    inviteCode: str
    inviteUrl: str


class MyGroupSummary(BaseModel):
    membershipId: str
    occasionId: str
    occasionName: str
    occasionDate: str
    expiresAt: str | None = None
    isExpired: bool = False
    accessCode: str
    inviteCode: str | None = None
    brandName: str | None
    accentColor: str
    logoUrl: str | None
    ownerName: str
    status: Literal["PENDING", "APPROVED", "DECLINED"]
    requestedName: str
    photoCount: int
    faceProcessedCount: int
    previewThumbnailUrls: list[str] = Field(default_factory=list)
    mediaToken: str | None = None


class GroupGalleryPhotoItem(BaseModel):
    id: str
    fileName: str
    width: int | None
    height: int | None
    faceProcessed: bool
    faceCount: int
    thumbnailUrl: str
    serveUrl: str
    createdAt: str


class GroupGalleryResponse(BaseModel):
    id: str
    name: str
    description: str | None
    date: str
    expiresAt: str | None = None
    isExpired: bool = False
    accessCode: str
    brandName: str | None
    accentColor: str
    logoUrl: str | None
    photographerBio: str | None
    photoCount: int
    faceProcessedCount: int
    mediaToken: str
    isStudioTeam: bool = False
    membership: GroupMemberPublic | None = None
    photos: list[GroupGalleryPhotoItem] = Field(default_factory=list)
