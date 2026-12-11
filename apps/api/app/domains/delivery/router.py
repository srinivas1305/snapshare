"""Email (Resend / mailto) and WhatsApp personal photo delivery pack routes."""

import json
import re
from datetime import UTC, datetime
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    ensure_public_occasion_active,
    get_occasion_access,
    get_optional_user,
    has_approved_occasion_or_circle_access,
    is_occasion_circle_restricted,
    logo_public_url,
    require_active_public_occasion_by_code,
    require_occasion_circle_access_if_restricted,
    resolve_frontend_base_url,
    to_iso,
)
from app.core.security import create_photo_access_token, hash_ip, verify_photo_access_token
from app.domains.delivery.schemas import (
    CreateDeliveryRequest,
    DeliveryCreateResponse,
    DeliveryPackResponse,
    DeliveryPhotoItem,
)
from app.models.db_models import Occasion, Photo, PhotoDelivery, User, ViewEvent

router = APIRouter(tags=["Delivery"])


def _send_resend_email(
    recipient: str,
    occasion_name: str,
    delivery_url: str,
    photo_count: int,
) -> bool:
    settings = get_settings()
    if not settings.resend_api_key.strip():
        return False
    html_body = (
        f"<div style='font-family:sans-serif;max-width:560px;margin:0 auto'>"
        f"<h2>Your photos from {occasion_name}</h2>"
        f"<p>{photo_count} matched high-resolution photo(s) are ready for you.</p>"
        f"<p><a href='{delivery_url}' style='display:inline-block;padding:12px 20px;"
        f"background:#18181b;color:#fff;text-decoration:none;border-radius:8px'>"
        f"Open Personal Photo Pack</a></p>"
        f"<p style='color:#666;font-size:12px'>Link: {delivery_url}</p>"
        f"</div>"
    )
    try:
        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.resend_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.email_from,
                "to": [recipient],
                "subject": f"Your photos from {occasion_name}",
                "html": html_body,
            },
            timeout=10.0,
        )
        return resp.status_code in (200, 201, 202)
    except (httpx.HTTPError, OSError):
        return False


@router.post(
    "/gallery/{access_code}/deliver",
    response_model=DeliveryCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_delivery_pack(
    access_code: str,
    payload: CreateDeliveryRequest,
    request: Request,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> DeliveryCreateResponse:
    """Create a permanent Email or WhatsApp personal photo delivery pack."""
    occ = require_active_public_occasion_by_code(access_code, db)
    require_occasion_circle_access_if_restricted(occ, current_user, db)

    requested_ids = list(dict.fromkeys(payload.photoIds))
    is_team = (
        current_user is not None and get_occasion_access(occ.id, current_user.id, db) is not None
    )
    is_group_member = current_user is not None and has_approved_occasion_or_circle_access(
        occ, current_user.id, db
    )
    if not (is_team or is_group_member):
        allowed_ids = verify_photo_access_token(payload.token, occ.id)
        if allowed_ids is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Valid face-match token required to create delivery packs",
            )
        allowed_set = set(allowed_ids)
        if any(pid not in allowed_set for pid in requested_ids):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Delivery pack contains photos not authorized by your selfie match",
            )

    if payload.channel == "EMAIL" and not payload.recipientEmail:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="recipientEmail is required for EMAIL deliveries",
        )

    valid_photos = list(
        db.scalars(
            select(Photo).where(Photo.occasionId == occ.id, Photo.id.in_(requested_ids))
        ).all()
    )
    if not valid_photos:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No valid photos found")

    verified_ids = [p.id for p in valid_photos]
    delivery = PhotoDelivery(
        occasionId=occ.id,
        channel=payload.channel,
        recipientEmail=str(payload.recipientEmail) if payload.recipientEmail else None,
        recipientPhone=payload.recipientPhone.strip() if payload.recipientPhone else None,
        photoIds=json.dumps(verified_ids),
        status="PENDING",
    )
    db.add(delivery)
    db.commit()
    db.refresh(delivery)

    frontend_base = resolve_frontend_base_url(request)
    delivery_url = f"{frontend_base}/gallery/{occ.accessCode}/delivery/{delivery.id}"
    delivery_token = create_photo_access_token(occ.id, verified_ids)

    whatsapp_url: str | None = None
    mailto_url: str | None = None

    if payload.channel == "EMAIL" and payload.recipientEmail:
        sent = _send_resend_email(
            recipient=str(payload.recipientEmail),
            occasion_name=occ.name,
            delivery_url=delivery_url,
            photo_count=len(verified_ids),
        )
        if sent:
            delivery.status = "SENT"
            delivery.sentAt = datetime.now(UTC)
        else:
            delivery.status = "READY"
        mailto_subject = quote(f"Your photos from {occ.name}")
        mailto_body = quote(
            f"Hi! Here are your {len(verified_ids)} photo(s) from {occ.name}: {delivery_url}"
        )
        mailto_url = f"mailto:{payload.recipientEmail}?subject={mailto_subject}&body={mailto_body}"
    else:
        digits = re.sub(r"[^0-9]", "", payload.recipientPhone or "")
        text = quote(
            f"Hi! Here is your SnapShare photo pack ({len(verified_ids)} photos) "
            f"from {occ.name}: {delivery_url}"
        )
        whatsapp_url = (
            f"https://wa.me/{digits}?text={text}" if digits else f"https://wa.me/?text={text}"
        )
        delivery.status = "READY"

    client_ip = request.client.host if request.client else None
    db.add(
        ViewEvent(
            occasionId=occ.id,
            eventType="DELIVERY",
            ipHash=hash_ip(client_ip),
            userAgent=(request.headers.get("user-agent") or "")[:300] or None,
        )
    )
    db.commit()
    db.refresh(delivery)

    return DeliveryCreateResponse(
        deliveryId=delivery.id,
        channel=delivery.channel,
        status=delivery.status,
        photoCount=len(verified_ids),
        deliveryUrl=delivery_url,
        deliveryToken=delivery_token,
        whatsappUrl=whatsapp_url,
        mailtoUrl=mailto_url,
    )


@router.get("/delivery/{delivery_id}", response_model=DeliveryPackResponse)
def get_delivery_pack(
    delivery_id: str,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> DeliveryPackResponse:
    """Retrieve a shared Personal Photo Pack with scoped access token for downloads."""
    delivery = db.get(PhotoDelivery, delivery_id)
    if delivery is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Delivery pack not found",
        )
    occ = ensure_public_occasion_active(db.get(Occasion, delivery.occasionId))
    if is_occasion_circle_restricted(occ):
        require_occasion_circle_access_if_restricted(occ, current_user, db)

    try:
        photo_ids = [str(pid) for pid in json.loads(delivery.photoIds)]
    except (json.JSONDecodeError, TypeError):
        photo_ids = []

    photos = (
        list(
            db.scalars(
                select(Photo).where(Photo.occasionId == occ.id, Photo.id.in_(photo_ids))
            ).all()
        )
        if photo_ids
        else []
    )
    valid_ids = [p.id for p in photos]
    access_token = create_photo_access_token(occ.id, valid_ids)

    return DeliveryPackResponse(
        id=delivery.id,
        channel=delivery.channel,
        status=delivery.status,
        createdAt=to_iso(delivery.createdAt) or "",
        sentAt=to_iso(delivery.sentAt),
        accessToken=access_token,
        occasion={
            "id": occ.id,
            "name": occ.name,
            "date": to_iso(occ.date) or "",
            "accessCode": occ.accessCode,
            "brandName": occ.brandName,
            "accentColor": occ.accentColor,
            "logoUrl": logo_public_url(occ.logoUrl),
            "photographerBio": occ.photographerBio,
        },
        photos=[
            DeliveryPhotoItem(
                id=p.id,
                fileName=p.fileName,
                width=p.width,
                height=p.height,
                thumbnailUrl=f"/api/v1/photos/{p.id}/serve?type=thumb&token={access_token}",
                serveUrl=f"/api/v1/photos/{p.id}/serve?token={access_token}",
            )
            for p in photos
        ],
    )
