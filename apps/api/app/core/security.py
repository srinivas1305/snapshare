"""Password hashing, JWT session tokens, and HMAC photo match tokens."""

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from app.core.config import get_settings

PHOTO_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60


def generate_id(prefix: str = "c") -> str:
    """Generate a compact CUID-compatible string identifier."""
    return f"{prefix}{uuid.uuid4().hex[:24]}"


def generate_access_code(length: int = 8) -> str:
    """Generate an easy-to-type uppercase alphanumeric gallery access code."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt ($2b$, cost 12)."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(plain_password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify plaintext password against bcrypt hashes ($2a$/$2b$ from NextAuth or Python)."""
    if not plain_password or not password_hash:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def _create_jwt(user_id: str, email: str, token_type: str, ttl: timedelta) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": user_id,
        "email": email,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
    }
    return jwt.encode(payload, settings.effective_jwt_secret, algorithm="HS256")


def create_access_token(user_id: str, email: str) -> str:
    """Create a short-lived Bearer access JWT for API calls."""
    settings = get_settings()
    return _create_jwt(
        user_id=user_id,
        email=email,
        token_type="access",
        ttl=timedelta(minutes=settings.jwt_access_ttl_minutes),
    )


def create_refresh_token(user_id: str, email: str) -> str:
    """Create a long-lived refresh JWT for obtaining new access tokens."""
    settings = get_settings()
    return _create_jwt(
        user_id=user_id,
        email=email,
        token_type="refresh",
        ttl=timedelta(days=settings.jwt_refresh_ttl_days),
    )


def decode_jwt_token(token: str, expected_type: str = "access") -> dict[str, Any] | None:
    """Decode and validate a signed SnapShare JWT token of expected_type."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.effective_jwt_secret,
            algorithms=["HS256"],
        )
    except jwt.PyJWTError:
        return None

    if payload.get("type") != expected_type or not payload.get("sub"):
        return None
    return payload


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * ((4 - len(encoded) % 4) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def _sign_hmac_payload(payload: dict[str, Any]) -> str:
    settings = get_settings()
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        settings.effective_photo_token_secret.encode("utf-8"),
        encoded.encode("utf-8"),
        hashlib.sha256,
    ).digest()
    return f"{encoded}.{_b64url_encode(sig)}"


def _decode_hmac_payload(token: str | None) -> dict[str, Any] | None:
    if not token or "." not in token:
        return None
    settings = get_settings()
    try:
        encoded, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            settings.effective_photo_token_secret.encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256,
        ).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
        exp = payload.get("exp")
        if not isinstance(exp, (int, float)) or exp < int(time.time() * 1000):
            return None
        return payload
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def create_photo_access_token(
    occasion_id: str,
    photo_ids: list[str],
    ttl_seconds: int = PHOTO_TOKEN_TTL_SECONDS,
) -> str:
    """Mint an HMAC-SHA256 photo match token matching Next.js access-token.ts format."""
    unique_ids = list(dict.fromkeys(pid for pid in photo_ids if pid))
    return _sign_hmac_payload(
        {
            "occasionId": occasion_id,
            "photoIds": unique_ids,
            "exp": int(time.time() * 1000) + ttl_seconds * 1000,
        }
    )


def verify_photo_access_token(
    token: str | None,
    occasion_id: str,
    photo_id: str | None = None,
) -> list[str] | None:
    """Verify an HMAC photo match token and optionally check membership of photo_id."""
    payload = _decode_hmac_payload(token)
    if payload is None or payload.get("occasionId") != occasion_id:
        return None

    allowed_ids = payload.get("photoIds")
    if not isinstance(allowed_ids, list):
        return None
    allowed_strs = [str(item) for item in allowed_ids]
    if photo_id is not None and photo_id not in allowed_strs:
        return None
    return allowed_strs


def _create_scoped_media_token(
    scope: str,
    occasion_id: str,
    user_id: str,
    ttl_seconds: int = 12 * 60 * 60,
) -> str:
    """Mint a compact signed token scoped to a user & occasion."""
    return _sign_hmac_payload(
        {
            "scope": scope,
            "occasionId": occasion_id,
            "userId": user_id,
            "exp": int(time.time() * 1000) + ttl_seconds * 1000,
        }
    )


def _verify_scoped_media_token(token: str | None, scope: str, occasion_id: str) -> str | None:
    """Verify a scoped HMAC media token and return userId if valid and unexpired."""
    payload = _decode_hmac_payload(token)
    if payload is None or payload.get("scope") != scope or payload.get("occasionId") != occasion_id:
        return None
    user_id = payload.get("userId")
    return str(user_id) if user_id else None


def create_studio_media_token(
    occasion_id: str,
    user_id: str,
    ttl_seconds: int = 12 * 60 * 60,
) -> str:
    """Mint a compact signed token allowing <img> elements to fetch studio occasion assets."""
    return _create_scoped_media_token("studio", occasion_id, user_id, ttl_seconds)


def verify_studio_media_token(token: str | None, occasion_id: str) -> str | None:
    """Verify a compact studio media token and return userId if valid and unexpired."""
    return _verify_scoped_media_token(token, "studio", occasion_id)


def create_group_media_token(
    occasion_id: str,
    user_id: str,
    ttl_seconds: int = 12 * 60 * 60,
) -> str:
    """Mint a compact signed token allowing approved group members to render occasion images."""
    return _create_scoped_media_token("group", occasion_id, user_id, ttl_seconds)


def verify_group_media_token(token: str | None, occasion_id: str) -> str | None:
    """Verify a compact group media token and return userId if valid and unexpired."""
    return _verify_scoped_media_token(token, "group", occasion_id)


def hash_ip(ip_address: str | None) -> str | None:
    """Hash a client IP address with SHA-256 (16 hex chars) for privacy-safe analytics."""
    if not ip_address:
        return None
    return hashlib.sha256(ip_address.encode("utf-8")).hexdigest()[:16]
