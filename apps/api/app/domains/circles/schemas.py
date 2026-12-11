"""Pydantic schemas for persistent user Groups (Circles), invites, and group occasions."""

from typing import Literal

from pydantic import BaseModel, Field

from app.domains.occasions.invitations import OccasionInviteMemberPublic, OccasionRsvpSummary


class CircleCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    accentColor: str = Field(default="#18181b", pattern=r"^#[0-9a-fA-F]{6}$")
    allowMemberOccasions: bool = True


class CircleUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    accentColor: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    allowMemberOccasions: bool | None = None


class CircleInviteEmailRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    name: str | None = Field(default=None, max_length=120)
    role: Literal["ADMIN", "MEMBER"] = "MEMBER"


class CircleJoinRequestCreate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=500)


class CircleRequestReviewAction(BaseModel):
    action: Literal["approve", "decline"]
    role: Literal["ADMIN", "MEMBER"] | None = None


class CircleInviteRespondRequest(BaseModel):
    action: Literal["accept", "decline"]
    name: str | None = Field(default=None, max_length=120)


class CircleMemberPublic(BaseModel):
    id: str
    circleId: str
    userId: str | None = None
    invitedEmail: str | None = None
    userName: str
    userEmail: str
    requestedName: str
    role: Literal["ADMIN", "MEMBER"]
    status: Literal["INVITED", "PENDING", "APPROVED", "DECLINED"]
    note: str | None = None
    createdAt: str
    reviewedAt: str | None = None


class CircleSummary(BaseModel):
    id: str
    name: str
    description: str | None = None
    accentColor: str
    allowMemberOccasions: bool
    createdById: str
    creatorName: str
    myRole: Literal["ADMIN", "MEMBER"]
    myStatus: Literal["INVITED", "PENDING", "APPROVED", "DECLINED"]
    memberCount: int
    pendingCount: int
    occasionCount: int
    messageCount: int = 0
    inviteCode: str | None = None
    inviteUrl: str | None = None
    canCreateOccasion: bool
    createdAt: str
    updatedAt: str


class CirclePendingInviteItem(BaseModel):
    membershipId: str
    circleId: str
    circleName: str
    description: str | None = None
    accentColor: str
    invitedByName: str
    memberCount: int
    occasionCount: int
    role: Literal["ADMIN", "MEMBER"]
    createdAt: str


class PendingOccasionInviteItem(BaseModel):
    occasionId: str
    occasionName: str
    description: str | None = None
    circleId: str
    circleName: str
    accentColor: str
    hostName: str
    date: str
    venueName: str | None = None
    venueAddress: str | None = None
    venueMapUrl: str | None = None
    accessCode: str
    acceptedCount: int = 0
    attendees: list[OccasionInviteMemberPublic] = Field(default_factory=list)


class MyCirclesResponse(BaseModel):
    circles: list[CircleSummary] = Field(default_factory=list)
    invitations: list[CirclePendingInviteItem] = Field(default_factory=list)
    occasionInvitations: list[PendingOccasionInviteItem] = Field(default_factory=list)


class CircleOccasionItem(BaseModel):
    id: str
    name: str
    description: str | None = None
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
    accessCode: str
    isActive: bool
    brandName: str | None = None
    accentColor: str
    logoUrl: str | None = None
    photoCount: int
    faceProcessedCount: int
    userId: str
    creatorName: str
    isStudioTeam: bool = False
    role: str
    mediaToken: str | None = None
    previewPhotoIds: list[str] = Field(default_factory=list)
    rsvp: OccasionRsvpSummary | None = None
    createdAt: str


class CircleDetailResponse(BaseModel):
    circle: CircleSummary
    members: list[CircleMemberPublic] = Field(default_factory=list)
    occasions: list[CircleOccasionItem] = Field(default_factory=list)
    canCreateOccasion: bool


class CircleInvitePreviewResponse(BaseModel):
    circleId: str
    name: str
    description: str | None = None
    accentColor: str
    creatorName: str
    memberCount: int
    occasionCount: int
    inviteCode: str
    allowMemberOccasions: bool
    myMembership: CircleMemberPublic | None = None


class CircleInviteRotateResponse(BaseModel):
    inviteCode: str
    inviteUrl: str


CircleMessageType = Literal["TEXT", "OCCASION_INVITE"]


class CircleChatOccasionPreview(BaseModel):
    id: str
    name: str
    date: str
    venueName: str | None = None
    venueAddress: str | None = None
    accentColor: str
    accessCode: str
    photoCount: int = 0
    isExpired: bool = False
    rsvp: OccasionRsvpSummary


class CircleChatMessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class CircleChatMessagePublic(BaseModel):
    id: str
    circleId: str
    userId: str
    senderName: str
    senderRole: Literal["ADMIN", "MEMBER"]
    messageType: CircleMessageType = "TEXT"
    body: str
    occasionId: str | None = None
    occasion: CircleChatOccasionPreview | None = None
    isMine: bool
    canDelete: bool
    createdAt: str


class CircleChatListResponse(BaseModel):
    circleId: str
    circleName: str
    participantCount: int
    notificationsMuted: bool = False
    messages: list[CircleChatMessagePublic] = Field(default_factory=list)


class CircleNotificationPreferenceUpdate(BaseModel):
    muted: bool


class CircleNotificationPreferenceResponse(BaseModel):
    circleId: str
    muted: bool
