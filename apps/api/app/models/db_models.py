"""SQLAlchemy 2.0 ORM models matching prisma/schema.prisma table and column names."""

from datetime import UTC, datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.security import generate_id


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(UTC)


class User(Base):
    """Registered photographer or collaborator account."""

    __tablename__ = "User"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    email: Mapped[str] = mapped_column("email", String, unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column("name", String, nullable=False)
    passwordHash: Mapped[str] = mapped_column("passwordHash", String, nullable=False)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    occasions: Mapped[list["Occasion"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan"
    )
    uploadedPhotos: Mapped[list["Photo"]] = relationship(
        back_populates="uploadedBy", cascade="all, delete-orphan"
    )
    collaborations: Mapped[list["Collaborator"]] = relationship(back_populates="user")
    groupMemberships: Mapped[list["OccasionGroupMember"]] = relationship(
        foreign_keys="[OccasionGroupMember.userId]",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    groupNotifications: Mapped[list["GroupNotification"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    groupMessages: Mapped[list["GroupMessage"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    photoReactions: Mapped[list["PhotoReaction"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    notificationPreferences: Mapped[list["GroupNotificationPreference"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    createdCircles: Mapped[list["Circle"]] = relationship(
        back_populates="createdBy", cascade="all, delete-orphan"
    )
    circleMemberships: Mapped[list["CircleMember"]] = relationship(
        foreign_keys="[CircleMember.userId]",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    occasionInvitations: Mapped[list["OccasionInvitation"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    circleMessages: Mapped[list["CircleMessage"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    circleNotificationPreferences: Mapped[list["CircleNotificationPreference"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    circleNotifications: Mapped[list["CircleNotification"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Circle(Base):
    """Persistent social group/circle that owns group-restricted occasions."""

    __tablename__ = "Circle"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    name: Mapped[str] = mapped_column("name", String, nullable=False)
    description: Mapped[str | None] = mapped_column("description", Text, nullable=True)
    inviteCode: Mapped[str] = mapped_column(
        "inviteCode", String, unique=True, nullable=False, index=True
    )
    accentColor: Mapped[str] = mapped_column(
        "accentColor", String, nullable=False, default="#18181b"
    )
    allowMemberOccasions: Mapped[bool] = mapped_column(
        "allowMemberOccasions", Boolean, nullable=False, default=True
    )
    createdById: Mapped[str] = mapped_column(
        "createdById",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    createdBy: Mapped["User"] = relationship(back_populates="createdCircles")
    members: Mapped[list["CircleMember"]] = relationship(
        back_populates="circle", cascade="all, delete-orphan"
    )
    occasions: Mapped[list["Occasion"]] = relationship(
        back_populates="circle", cascade="all, delete-orphan"
    )
    messages: Mapped[list["CircleMessage"]] = relationship(
        back_populates="circle", cascade="all, delete-orphan"
    )
    notificationPreferences: Mapped[list["CircleNotificationPreference"]] = relationship(
        back_populates="circle", cascade="all, delete-orphan"
    )
    notifications: Mapped[list["CircleNotification"]] = relationship(
        back_populates="circle", cascade="all, delete-orphan"
    )


class CircleMember(Base):
    """Membership or invitation record linking a user/email to a persistent Group (Circle)."""

    __tablename__ = "CircleMember"
    __table_args__ = (
        UniqueConstraint("circleId", "userId", name="uq_circle_member_user"),
        UniqueConstraint("circleId", "invitedEmail", name="uq_circle_member_email"),
    )

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    circleId: Mapped[str] = mapped_column(
        "circleId",
        String,
        ForeignKey("Circle.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str | None] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    invitedEmail: Mapped[str | None] = mapped_column(
        "invitedEmail", String, nullable=True, index=True
    )
    requestedName: Mapped[str] = mapped_column("requestedName", String, nullable=False)
    role: Mapped[str] = mapped_column("role", String, nullable=False, default="MEMBER")
    status: Mapped[str] = mapped_column(
        "status", String, nullable=False, default="PENDING", index=True
    )
    note: Mapped[str | None] = mapped_column("note", Text, nullable=True)
    invitedById: Mapped[str | None] = mapped_column(
        "invitedById",
        String,
        ForeignKey("User.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewedById: Mapped[str | None] = mapped_column(
        "reviewedById",
        String,
        ForeignKey("User.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewedAt: Mapped[datetime | None] = mapped_column(
        "reviewedAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    circle: Mapped["Circle"] = relationship(back_populates="members")
    user: Mapped["User | None"] = relationship(
        foreign_keys=[userId], back_populates="circleMemberships"
    )


class Occasion(Base):
    """Event gallery created by a photographer."""

    __tablename__ = "Occasion"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    name: Mapped[str] = mapped_column("name", String, nullable=False)
    description: Mapped[str | None] = mapped_column("description", Text, nullable=True)
    venueName: Mapped[str | None] = mapped_column("venueName", String, nullable=True)
    venueAddress: Mapped[str | None] = mapped_column("venueAddress", Text, nullable=True)
    venueLat: Mapped[float | None] = mapped_column("venueLat", Float, nullable=True)
    venueLng: Mapped[float | None] = mapped_column("venueLng", Float, nullable=True)
    venuePlaceId: Mapped[str | None] = mapped_column("venuePlaceId", String, nullable=True)
    date: Mapped[datetime] = mapped_column("date", DateTime(timezone=True), nullable=False)
    durationDays: Mapped[int | None] = mapped_column("durationDays", Integer, nullable=True)
    expiresAt: Mapped[datetime | None] = mapped_column(
        "expiresAt", DateTime(timezone=True), nullable=True
    )
    notificationAt: Mapped[datetime | None] = mapped_column(
        "notificationAt", DateTime(timezone=True), nullable=True, index=True
    )
    notificationMessage: Mapped[str | None] = mapped_column(
        "notificationMessage", Text, nullable=True
    )
    notificationSentAt: Mapped[datetime | None] = mapped_column(
        "notificationSentAt", DateTime(timezone=True), nullable=True
    )
    accessCode: Mapped[str] = mapped_column(
        "accessCode", String, unique=True, nullable=False, index=True
    )
    groupInviteCode: Mapped[str | None] = mapped_column(
        "groupInviteCode", String, unique=True, nullable=True, index=True
    )
    coverImage: Mapped[str | None] = mapped_column("coverImage", String, nullable=True)
    isActive: Mapped[bool] = mapped_column("isActive", Boolean, nullable=False, default=True)
    brandName: Mapped[str | None] = mapped_column("brandName", String, nullable=True)
    accentColor: Mapped[str] = mapped_column(
        "accentColor", String, nullable=False, default="#18181b"
    )
    logoUrl: Mapped[str | None] = mapped_column("logoUrl", String, nullable=True)
    photographerBio: Mapped[str | None] = mapped_column("photographerBio", Text, nullable=True)
    slideshowEnabled: Mapped[bool] = mapped_column(
        "slideshowEnabled", Boolean, nullable=False, default=False
    )
    slideshowInterval: Mapped[int] = mapped_column(
        "slideshowInterval", Integer, nullable=False, default=5
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
    userId: Mapped[str] = mapped_column(
        "userId", String, ForeignKey("User.id", ondelete="CASCADE"), nullable=False, index=True
    )
    circleId: Mapped[str | None] = mapped_column(
        "circleId",
        String,
        ForeignKey("Circle.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    groupRestricted: Mapped[bool] = mapped_column(
        "groupRestricted", Boolean, nullable=False, default=False
    )

    owner: Mapped["User"] = relationship(back_populates="occasions")
    circle: Mapped["Circle | None"] = relationship(back_populates="occasions")
    photos: Mapped[list["Photo"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    collaborators: Mapped[list["Collaborator"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    viewEvents: Mapped[list["ViewEvent"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    smartAlbums: Mapped[list["SmartAlbum"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    deliveries: Mapped[list["PhotoDelivery"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    indexJobs: Mapped[list["FaceIndexJob"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    groupMembers: Mapped[list["OccasionGroupMember"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    groupNotifications: Mapped[list["GroupNotification"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    groupMessages: Mapped[list["GroupMessage"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    photoReactions: Mapped[list["PhotoReaction"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    notificationPreferences: Mapped[list["GroupNotificationPreference"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    invitations: Mapped[list["OccasionInvitation"]] = relationship(
        back_populates="occasion", cascade="all, delete-orphan"
    )
    circleMessages: Mapped[list["CircleMessage"]] = relationship(
        back_populates="occasion", passive_deletes=True
    )
    cameraFtpCredential: Mapped["CameraFtpCredential | None"] = relationship(
        back_populates="occasion", cascade="all, delete-orphan", uselist=False
    )


class Photo(Base):
    """Uploaded full-resolution photograph belonging to an Occasion."""

    __tablename__ = "Photo"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    fileName: Mapped[str] = mapped_column("fileName", String, nullable=False)
    originalPath: Mapped[str] = mapped_column("originalPath", String, nullable=False)
    thumbnailPath: Mapped[str | None] = mapped_column("thumbnailPath", String, nullable=True)
    fileSize: Mapped[int] = mapped_column("fileSize", Integer, nullable=False)
    mimeType: Mapped[str] = mapped_column("mimeType", String, nullable=False)
    width: Mapped[int | None] = mapped_column("width", Integer, nullable=True)
    height: Mapped[int | None] = mapped_column("height", Integer, nullable=True)
    faceProcessed: Mapped[bool] = mapped_column(
        "faceProcessed", Boolean, nullable=False, default=False
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    uploadedById: Mapped[str] = mapped_column(
        "uploadedById",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="photos")
    uploadedBy: Mapped["User"] = relationship(back_populates="uploadedPhotos")
    faceDescriptors: Mapped[list["FaceDescriptor"]] = relationship(
        back_populates="photo", cascade="all, delete-orphan"
    )
    indexJobs: Mapped[list["FaceIndexJob"]] = relationship(
        back_populates="photo", cascade="all, delete-orphan"
    )
    reactions: Mapped[list["PhotoReaction"]] = relationship(
        back_populates="photo", cascade="all, delete-orphan"
    )


class FaceDescriptor(Base):
    """Face embedding (128-d FaceNet or 512-d ArcFace) and normalized box."""

    __tablename__ = "FaceDescriptor"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    descriptor: Mapped[str] = mapped_column("descriptor", Text, nullable=False)
    modelVersion: Mapped[str] = mapped_column(
        "modelVersion", String, nullable=False, default="facenet_128", index=True
    )
    x: Mapped[float] = mapped_column("x", Float, nullable=False)
    y: Mapped[float] = mapped_column("y", Float, nullable=False)
    width: Mapped[float] = mapped_column("width", Float, nullable=False)
    height: Mapped[float] = mapped_column("height", Float, nullable=False)
    photoId: Mapped[str] = mapped_column(
        "photoId", String, ForeignKey("Photo.id", ondelete="CASCADE"), nullable=False, index=True
    )

    photo: Mapped["Photo"] = relationship(back_populates="faceDescriptors")


class Collaborator(Base):
    """Multi-photographer collaboration membership or invitation."""

    __tablename__ = "Collaborator"
    __table_args__ = (Index("idx_collaborator_occasion_email", "occasionId", "invitedEmail"),)

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str | None] = mapped_column(
        "userId", String, ForeignKey("User.id", ondelete="SET NULL"), nullable=True, index=True
    )
    invitedEmail: Mapped[str] = mapped_column("invitedEmail", String, nullable=False, index=True)
    role: Mapped[str] = mapped_column("role", String, nullable=False, default="EDITOR")
    status: Mapped[str] = mapped_column("status", String, nullable=False, default="PENDING")
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="collaborators")
    user: Mapped["User | None"] = relationship(back_populates="collaborations")


class ViewEvent(Base):
    """Engagement and analytics event emitted by guest and studio actions."""

    __tablename__ = "ViewEvent"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    photoId: Mapped[str | None] = mapped_column("photoId", String, nullable=True)
    eventType: Mapped[str] = mapped_column("eventType", String, nullable=False, index=True)
    ipHash: Mapped[str | None] = mapped_column("ipHash", String, nullable=True)
    userAgent: Mapped[str | None] = mapped_column("userAgent", String, nullable=True)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="viewEvents")


class SmartAlbum(Base):
    """Automatically clustered person or scene smart album."""

    __tablename__ = "SmartAlbum"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column("name", String, nullable=False)
    type: Mapped[str] = mapped_column("type", String, nullable=False, default="PERSON")
    faceDescriptorId: Mapped[str | None] = mapped_column("faceDescriptorId", String, nullable=True)
    centroidDescriptor: Mapped[str | None] = mapped_column(
        "centroidDescriptor", Text, nullable=True
    )
    coverPhotoId: Mapped[str | None] = mapped_column("coverPhotoId", String, nullable=True)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="smartAlbums")


class PhotoDelivery(Base):
    """Recorded Email or WhatsApp personal photo delivery pack."""

    __tablename__ = "PhotoDelivery"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    channel: Mapped[str] = mapped_column("channel", String, nullable=False, default="EMAIL")
    recipientEmail: Mapped[str | None] = mapped_column("recipientEmail", String, nullable=True)
    recipientPhone: Mapped[str | None] = mapped_column("recipientPhone", String, nullable=True)
    photoIds: Mapped[str] = mapped_column("photoIds", Text, nullable=False)
    status: Mapped[str] = mapped_column("status", String, nullable=False, default="PENDING")
    sentAt: Mapped[datetime | None] = mapped_column(
        "sentAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="deliveries")


class FaceIndexJob(Base):
    """Background server-side face indexing job status per uploaded photo."""

    __tablename__ = "FaceIndexJob"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    photoId: Mapped[str] = mapped_column(
        "photoId",
        String,
        ForeignKey("Photo.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        "status", String, nullable=False, default="QUEUED", index=True
    )
    facesDetected: Mapped[int] = mapped_column("facesDetected", Integer, nullable=False, default=0)
    error: Mapped[str | None] = mapped_column("error", Text, nullable=True)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
    completedAt: Mapped[datetime | None] = mapped_column(
        "completedAt", DateTime(timezone=True), nullable=True
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="indexJobs")
    photo: Mapped["Photo"] = relationship(back_populates="indexJobs")


class OccasionGroupMember(Base):
    """Guest account membership or pending join request for an occasion group."""

    __tablename__ = "OccasionGroupMember"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    requestedName: Mapped[str] = mapped_column("requestedName", String, nullable=False)
    note: Mapped[str | None] = mapped_column("note", Text, nullable=True)
    status: Mapped[str] = mapped_column(
        "status", String, nullable=False, default="PENDING", index=True
    )
    reviewedById: Mapped[str | None] = mapped_column(
        "reviewedById",
        String,
        ForeignKey("User.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewedAt: Mapped[datetime | None] = mapped_column(
        "reviewedAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="groupMembers")
    user: Mapped["User"] = relationship(foreign_keys=[userId], back_populates="groupMemberships")

    __table_args__ = (
        UniqueConstraint("occasionId", "userId", name="uq_occasion_group_member_user"),
    )


class GroupNotification(Base):
    """Scheduled or manual event reminder sent to approved occasion group members."""

    __tablename__ = "GroupNotification"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column("title", String, nullable=False)
    message: Mapped[str] = mapped_column("message", Text, nullable=False)
    triggerType: Mapped[str] = mapped_column(
        "triggerType", String, nullable=False, default="MANUAL"
    )
    targetUrl: Mapped[str | None] = mapped_column("targetUrl", String, nullable=True)
    emailSent: Mapped[bool] = mapped_column("emailSent", Boolean, nullable=False, default=False)
    readAt: Mapped[datetime | None] = mapped_column(
        "readAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="groupNotifications")
    user: Mapped["User"] = relationship(back_populates="groupNotifications")


class GroupMessage(Base):
    """Chat message posted inside an occasion group by the host or an approved member."""

    __tablename__ = "GroupMessage"
    __table_args__ = (Index("idx_groupmessage_occasion_created", "occasionId", "createdAt"),)

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    body: Mapped[str] = mapped_column("body", Text, nullable=False)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="groupMessages")
    user: Mapped["User"] = relationship(back_populates="groupMessages")


class PhotoReaction(Base):
    """Like or emoji reaction attached to a photo by an authorized viewer or group member."""

    __tablename__ = "PhotoReaction"
    __table_args__ = (
        UniqueConstraint("photoId", "actorKey", "emoji", name="uq_photo_reaction_actor_emoji"),
    )

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    photoId: Mapped[str] = mapped_column(
        "photoId",
        String,
        ForeignKey("Photo.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str | None] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    actorKey: Mapped[str] = mapped_column("actorKey", String, nullable=False)
    actorName: Mapped[str | None] = mapped_column("actorName", String, nullable=True)
    emoji: Mapped[str] = mapped_column("emoji", String(16), nullable=False)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )

    photo: Mapped["Photo"] = relationship(back_populates="reactions")
    occasion: Mapped["Occasion"] = relationship(back_populates="photoReactions")
    user: Mapped["User | None"] = relationship(back_populates="photoReactions")


class GroupNotificationPreference(Base):
    """Per-occasion notification mute setting for host, team, or group members."""

    __tablename__ = "GroupNotificationPreference"
    __table_args__ = (
        UniqueConstraint("occasionId", "userId", name="uq_group_notif_pref_occ_user"),
    )

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    muted: Mapped[bool] = mapped_column("muted", Boolean, nullable=False, default=False)
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="notificationPreferences")
    user: Mapped["User"] = relationship(back_populates="notificationPreferences")


class OccasionInvitation(Base):
    """Per-member occasion invitation / RSVP status (with optional note) inside a Group."""

    __tablename__ = "OccasionInvitation"
    __table_args__ = (UniqueConstraint("occasionId", "userId", name="uq_occasion_invitation_user"),)

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        "status", String, nullable=False, default="PENDING", index=True
    )
    note: Mapped[str | None] = mapped_column("note", Text, nullable=True)
    respondedAt: Mapped[datetime | None] = mapped_column(
        "respondedAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="invitations")
    user: Mapped["User"] = relationship(back_populates="occasionInvitations")


class CircleMessage(Base):
    """Unified Group (Circle) chat message, including interactive occasion invite cards."""

    __tablename__ = "CircleMessage"
    __table_args__ = (Index("idx_circlemessage_circle_created", "circleId", "createdAt"),)

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    circleId: Mapped[str] = mapped_column(
        "circleId",
        String,
        ForeignKey("Circle.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    occasionId: Mapped[str | None] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    messageType: Mapped[str] = mapped_column(
        "messageType", String(32), nullable=False, default="TEXT"
    )
    body: Mapped[str] = mapped_column("body", Text, nullable=False)
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    circle: Mapped["Circle"] = relationship(back_populates="messages")
    user: Mapped["User"] = relationship(back_populates="circleMessages")
    occasion: Mapped["Occasion | None"] = relationship(back_populates="circleMessages")


class CircleNotificationPreference(Base):
    """Per-group (Circle) notification mute setting for a member."""

    __tablename__ = "CircleNotificationPreference"
    __table_args__ = (UniqueConstraint("circleId", "userId", name="uq_circle_notif_pref_user"),)

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    circleId: Mapped[str] = mapped_column(
        "circleId",
        String,
        ForeignKey("Circle.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    muted: Mapped[bool] = mapped_column("muted", Boolean, nullable=False, default=False)
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    circle: Mapped["Circle"] = relationship(back_populates="notificationPreferences")
    user: Mapped["User"] = relationship(back_populates="circleNotificationPreferences")


class CircleNotification(Base):
    """In-app notification for unified Group (Circle) chat activity."""

    __tablename__ = "CircleNotification"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    circleId: Mapped[str] = mapped_column(
        "circleId",
        String,
        ForeignKey("Circle.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    userId: Mapped[str] = mapped_column(
        "userId",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column("title", String, nullable=False)
    message: Mapped[str] = mapped_column("message", Text, nullable=False)
    triggerType: Mapped[str] = mapped_column(
        "triggerType", String, nullable=False, default="CIRCLE_CHAT"
    )
    targetUrl: Mapped[str | None] = mapped_column("targetUrl", String, nullable=True)
    readAt: Mapped[datetime | None] = mapped_column(
        "readAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )

    circle: Mapped["Circle"] = relationship(back_populates="notifications")
    user: Mapped["User"] = relationship(back_populates="circleNotifications")


class CameraFtpCredential(Base):
    """Per-occasion FTP ingest credentials and live transfer metrics for cameras."""

    __tablename__ = "CameraFtpCredential"

    id: Mapped[str] = mapped_column("id", String, primary_key=True, default=generate_id)
    occasionId: Mapped[str] = mapped_column(
        "occasionId",
        String,
        ForeignKey("Occasion.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    createdById: Mapped[str] = mapped_column(
        "createdById",
        String,
        ForeignKey("User.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    username: Mapped[str] = mapped_column(
        "username", String, unique=True, nullable=False, index=True
    )
    passwordHash: Mapped[str] = mapped_column("passwordHash", String, nullable=False)
    passwordEncrypted: Mapped[str] = mapped_column("passwordEncrypted", String, nullable=False)
    enabled: Mapped[bool] = mapped_column("enabled", Boolean, nullable=False, default=True)
    autoIndex: Mapped[bool] = mapped_column("autoIndex", Boolean, nullable=False, default=True)
    ignoreRawFiles: Mapped[bool] = mapped_column(
        "ignoreRawFiles", Boolean, nullable=False, default=True
    )
    uploadedCount: Mapped[int] = mapped_column("uploadedCount", Integer, nullable=False, default=0)
    rawSkippedCount: Mapped[int] = mapped_column(
        "rawSkippedCount", Integer, nullable=False, default=0
    )
    failedCount: Mapped[int] = mapped_column("failedCount", Integer, nullable=False, default=0)
    lastFileName: Mapped[str | None] = mapped_column("lastFileName", String, nullable=True)
    lastClientIp: Mapped[str | None] = mapped_column("lastClientIp", String, nullable=True)
    lastUploadAt: Mapped[datetime | None] = mapped_column(
        "lastUploadAt", DateTime(timezone=True), nullable=True
    )
    createdAt: Mapped[datetime] = mapped_column(
        "createdAt", DateTime(timezone=True), nullable=False, default=utcnow
    )
    updatedAt: Mapped[datetime] = mapped_column(
        "updatedAt", DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    occasion: Mapped["Occasion"] = relationship(back_populates="cameraFtpCredential")
    createdBy: Mapped["User"] = relationship()
