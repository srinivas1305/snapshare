"""Pydantic schemas for occasion group invites, join requests, and group galleries."""

from typing import Literal

from pydantic import BaseModel, Field

from app.domains.faces.schemas import SmartAlbumPublic
from app.domains.occasions.invitations import OccasionRsvpSummary
from app.domains.photos.reaction_schemas import PhotoReactionSummary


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
    venueName: str | None = None
    venueAddress: str | None = None
    venueLat: float | None = None
    venueLng: float | None = None
    venuePlaceId: str | None = None
    venueMapUrl: str | None = None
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
    notificationAt: str | None = None
    notificationMessage: str | None = None
    notificationSentAt: str | None = None
    sentNotificationsCount: int = 0
    notificationsMuted: bool = False
    members: list[GroupMemberPublic] = Field(default_factory=list)


class GroupNotifyRequest(BaseModel):
    message: str | None = Field(default=None, max_length=500)


class GroupNotifyResponse(BaseModel):
    sentCount: int
    emailSentCount: int
    notifiedNames: list[str] = Field(default_factory=list)
    triggeredAt: str


class GroupNotificationPublic(BaseModel):
    id: str
    occasionId: str
    occasionName: str
    circleId: str | None = None
    circleName: str | None = None
    title: str
    message: str
    triggerType: str
    emailSent: bool
    targetUrl: str
    occasionMuted: bool = False
    readAt: str | None = None
    createdAt: str


class NotificationListResponse(BaseModel):
    unreadCount: int
    notifications: list[GroupNotificationPublic] = Field(default_factory=list)


class GroupNotificationPreferenceUpdate(BaseModel):
    muted: bool


class GroupNotificationPreferenceResponse(BaseModel):
    occasionId: str
    muted: bool


class GroupInviteRotateResponse(BaseModel):
    inviteCode: str
    inviteUrl: str


class MyGroupSummary(BaseModel):
    membershipId: str
    occasionId: str
    occasionName: str
    venueName: str | None = None
    venueAddress: str | None = None
    venueMapUrl: str | None = None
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
    reactionSummary: PhotoReactionSummary = Field(default_factory=PhotoReactionSummary)


class GroupGalleryResponse(BaseModel):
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
    expiresAt: str | None = None
    isExpired: bool = False
    accessCode: str
    brandName: str | None
    accentColor: str
    logoUrl: str | None
    photographerBio: str | None
    circleId: str | None = None
    circleName: str | None = None
    groupRestricted: bool = False
    photoCount: int
    faceProcessedCount: int
    messageCount: int = 0
    notificationsMuted: bool = False
    mediaToken: str
    isStudioTeam: bool = False
    membership: GroupMemberPublic | None = None
    rsvp: OccasionRsvpSummary | None = None
    smartAlbums: list[SmartAlbumPublic] = Field(default_factory=list)
    photos: list[GroupGalleryPhotoItem] = Field(default_factory=list)


class GroupChatMessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class GroupChatMessagePublic(BaseModel):
    id: str
    occasionId: str
    userId: str
    senderName: str
    senderRole: Literal["HOST", "TEAM", "MEMBER"]
    body: str
    isMine: bool
    canDelete: bool
    createdAt: str


class GroupChatListResponse(BaseModel):
    occasionId: str
    occasionName: str
    participantCount: int
    notificationsMuted: bool = False
    messages: list[GroupChatMessagePublic] = Field(default_factory=list)
