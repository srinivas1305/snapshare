"""Pydantic schemas for Email and WhatsApp photo delivery packs."""

from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class CreateDeliveryRequest(BaseModel):
    channel: Literal["EMAIL", "WHATSAPP"] = "EMAIL"
    recipientEmail: EmailStr | None = None
    recipientPhone: str | None = Field(default=None, max_length=32)
    photoIds: list[str] = Field(min_length=1, max_length=500)
    token: str | None = None


class DeliveryCreateResponse(BaseModel):
    deliveryId: str
    channel: str
    status: str
    photoCount: int
    deliveryUrl: str
    deliveryToken: str
    whatsappUrl: str | None = None
    mailtoUrl: str | None = None


class DeliveryPhotoItem(BaseModel):
    id: str
    fileName: str
    width: int | None
    height: int | None
    thumbnailUrl: str
    serveUrl: str


class DeliveryPackResponse(BaseModel):
    id: str
    channel: str
    status: str
    createdAt: str
    sentAt: str | None
    accessToken: str
    occasion: dict
    photos: list[DeliveryPhotoItem]
