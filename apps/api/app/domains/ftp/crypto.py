"""Per-occasion Camera FTP credential generation and reversible authenticated encryption."""

import base64
import hashlib
import hmac
import secrets

from app.core.config import get_settings

CAMERA_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_camera_username(access_code: str, salt: str = "") -> str:
    """Build a short, keypad-friendly unique camera FTP username from an occasion code."""
    clean = "".join(ch for ch in access_code.lower() if ch.isalnum()) or "event"
    return f"cam-{clean}{salt}"


def generate_camera_password(length: int = 10) -> str:
    """Generate an unambiguous alphanumeric password easy to enter on camera LCD menus."""
    return "".join(secrets.choice(CAMERA_PASSWORD_ALPHABET) for _ in range(length))


def _derive_keys() -> tuple[bytes, bytes]:
    secret = get_settings().effective_jwt_secret.encode("utf-8")
    enc_key = hashlib.sha256(b"snapshare-ftp-enc-v1:" + secret).digest()
    mac_key = hashlib.sha256(b"snapshare-ftp-mac-v1:" + secret).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    chunks: list[bytes] = []
    counter = 0
    while sum(len(c) for c in chunks) < length:
        chunks.append(hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest())
        counter += 1
    return b"".join(chunks)[:length]


def encrypt_camera_password(plain: str) -> str:
    """Encrypt a camera FTP password using Encrypt-then-MAC (SHA-256 CTR + HMAC-SHA256)."""
    enc_key, mac_key = _derive_keys()
    raw = plain.encode("utf-8")
    nonce = secrets.token_bytes(16)
    stream = _keystream(enc_key, nonce, len(raw))
    ciphertext = bytes(a ^ b for a, b in zip(raw, stream, strict=True))
    tag = hmac.new(mac_key, b"v1:" + nonce + ciphertext, hashlib.sha256).digest()
    payload = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"v1:{payload}"


def decrypt_camera_password(token: str | None) -> str | None:
    """Decrypt and verify a stored camera FTP password ciphertext."""
    if not token or not token.startswith("v1:"):
        return None
    try:
        raw = base64.urlsafe_b64decode(token[3:].encode("ascii"))
    except (ValueError, TypeError):
        return None
    if len(raw) < 48:
        return None
    nonce, tag, ciphertext = raw[:16], raw[16:48], raw[48:]
    enc_key, mac_key = _derive_keys()
    expected_tag = hmac.new(mac_key, b"v1:" + nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        return None
    stream = _keystream(enc_key, nonce, len(ciphertext))
    plain_bytes = bytes(a ^ b for a, b in zip(ciphertext, stream, strict=True))
    try:
        return plain_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return None
