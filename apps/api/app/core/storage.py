"""Dual object storage service supporting Cloudflare R2 / AWS S3 and local filesystem."""

import io
import logging
import threading
import uuid
from dataclasses import dataclass
from pathlib import Path

import boto3
import pillow_heif
from botocore.client import Config as BotoConfig
from botocore.exceptions import ClientError
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings

pillow_heif.register_heif_opener()

logger = logging.getLogger(__name__)
ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".avif"}


@dataclass(frozen=True)
class StoredPhotoResult:
    """Metadata produced when storing or finalizing an uploaded photo."""

    original_path: str
    thumbnail_path: str | None
    width: int | None
    height: int | None
    file_size: int


@dataclass(frozen=True)
class PresignedPutResult:
    """Direct-to-R2/S3 presigned upload target."""

    key: str
    upload_url: str
    method: str
    content_type: str
    expires_in: int


def sanitize_extension(filename: str | None, content_type: str | None = None) -> str:
    """Determine a safe file extension matching supported image types."""
    if filename:
        ext = Path(filename).suffix.lower()
        if ext in ALLOWED_IMAGE_EXTENSIONS:
            return ext
    mapping = {
        "image/jpeg": ".jpg",
        "image/jpg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/heic": ".heic",
        "image/heif": ".heic",
        "image/avif": ".avif",
    }
    return mapping.get((content_type or "").lower(), ".jpg")


def _pillow_format_for_ext(ext: str) -> str:
    mapping = {
        ".jpg": "JPEG",
        ".jpeg": "JPEG",
        ".png": "PNG",
        ".webp": "WEBP",
    }
    return mapping.get(ext.lower(), "JPEG")


def _generate_thumbnail_and_dimensions(
    image_bytes: bytes,
    ext: str,
) -> tuple[bytes | None, int | None, int | None]:
    """Extract dimensions and create a max-400px thumbnail via Pillow."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            transposed = ImageOps.exif_transpose(img)
            width, height = transposed.size
            thumb = transposed.copy()
            thumb.thumbnail((400, 400), Image.Resampling.LANCZOS)

            fmt = _pillow_format_for_ext(ext)
            if fmt == "JPEG" and thumb.mode not in ("RGB", "L"):
                thumb = thumb.convert("RGB")

            buf = io.BytesIO()
            save_kwargs = {"quality": 80} if fmt in ("JPEG", "WEBP") else {}
            thumb.save(buf, format=fmt, **save_kwargs)
            return buf.getvalue(), width, height
    except (UnidentifiedImageError, OSError, ValueError):
        return None, None, None


def transcode_to_display_jpeg(image_bytes: bytes, max_dim: int = 2400) -> bytes | None:
    """Convert HEIC/HEIF or exotic photos into a browser-universal EXIF-oriented JPEG."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            transposed = ImageOps.exif_transpose(img)
            if max_dim > 0 and max(transposed.size) > max_dim:
                transposed.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
            if transposed.mode not in ("RGB", "L"):
                transposed = transposed.convert("RGB")
            buf = io.BytesIO()
            transposed.save(buf, format="JPEG", quality=91)
            return buf.getvalue()
    except (UnidentifiedImageError, OSError, ValueError):
        return None


def _normalize_logo_png(image_bytes: bytes) -> bytes:
    """Resize and convert a studio branding logo into <=256px RGBA PNG."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        transposed = ImageOps.exif_transpose(img).convert("RGBA")
        transposed.thumbnail((256, 256), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        transposed.save(buf, format="PNG")
        return buf.getvalue()


class StorageService:
    """Abstracts R2/S3 and local disk storage operations."""

    def __init__(self) -> None:
        self._s3_client = None
        self._client_lock = threading.Lock()

    def _client(self):
        settings = get_settings()
        if not settings.s3_enabled:
            return None
        with self._client_lock:
            if self._s3_client is None:
                addressing = "path" if settings.s3_force_path_style else "auto"
                kwargs = {
                    "service_name": "s3",
                    "region_name": settings.s3_region or "auto",
                    "aws_access_key_id": settings.s3_access_key_id,
                    "aws_secret_access_key": settings.s3_secret_access_key,
                    "config": BotoConfig(
                        signature_version="s3v4",
                        s3={"addressing_style": addressing},
                    ),
                }
                if settings.s3_endpoint.strip():
                    kwargs["endpoint_url"] = settings.s3_endpoint.strip()
                self._s3_client = boto3.client(**kwargs)
            return self._s3_client

    def _local_path(self, key: str) -> Path:
        root = get_settings().resolved_upload_dir
        clean = key.lstrip("/")
        candidate = (root / clean).resolve()
        if root.resolve() not in candidate.parents and candidate != root.resolve():
            raise ValueError("Invalid storage key")
        return candidate

    def _put_bytes(self, key: str, data: bytes, content_type: str) -> None:
        settings = get_settings()
        client = self._client()
        if client is not None:
            client.put_object(
                Bucket=settings.s3_bucket_name,
                Key=key,
                Body=data,
                ContentType=content_type,
            )
            return

        path = self._local_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def get_file_bytes(self, key: str) -> bytes | None:
        """Retrieve file bytes from S3/R2 or local disk, returning None if missing."""
        clean_key = key.lstrip("/")
        settings = get_settings()
        client = self._client()
        if client is not None:
            try:
                resp = client.get_object(Bucket=settings.s3_bucket_name, Key=clean_key)
                return resp["Body"].read()
            except ClientError:
                return None

        path = self._local_path(clean_key)
        if not path.is_file():
            return None
        return path.read_bytes()

    def _store_thumbnail_and_measure(
        self,
        data: bytes,
        ext: str,
        content_type: str,
        thumb_key: str,
    ) -> tuple[str | None, int | None, int | None]:
        """Generate and upload a browser-compatible thumbnail alongside dimensions."""
        thumb_bytes, width, height = _generate_thumbnail_and_dimensions(data, ext)
        if thumb_bytes is None:
            return None, width, height
        thumb_ext = ".jpg" if _pillow_format_for_ext(ext) == "JPEG" else ext
        final_thumb_key = str(Path(thumb_key).with_suffix(thumb_ext)).replace("\\", "/")
        thumb_ct = "image/jpeg" if _pillow_format_for_ext(ext) == "JPEG" else content_type
        self._put_bytes(final_thumb_key, thumb_bytes, thumb_ct)
        return final_thumb_key, width, height

    def save_photo(
        self,
        data: bytes,
        filename: str | None,
        content_type: str,
    ) -> StoredPhotoResult:
        """Store original photo bytes and generate a 400x400 thumbnail."""
        ext = sanitize_extension(filename, content_type)
        file_id = str(uuid.uuid4())
        original_key = f"originals/{file_id}{ext}"
        self._put_bytes(original_key, data, content_type)

        thumb_key, width, height = self._store_thumbnail_and_measure(
            data=data,
            ext=ext,
            content_type=content_type,
            thumb_key=f"thumbnails/thumb_{file_id}{ext}",
        )
        return StoredPhotoResult(
            original_path=original_key,
            thumbnail_path=thumb_key,
            width=width,
            height=height,
            file_size=len(data),
        )

    def ensure_thumbnail(
        self,
        original_key: str,
        content_type: str,
        data: bytes,
    ) -> tuple[str | None, int | None, int | None]:
        """Generate a JPEG/WebP/PNG thumbnail for an already stored object."""
        clean_key = original_key.lstrip("/")
        ext = sanitize_extension(clean_key, content_type)
        return self._store_thumbnail_and_measure(
            data=data,
            ext=ext,
            content_type=content_type,
            thumb_key=f"thumbnails/thumb_{Path(clean_key).name}",
        )

    def create_presigned_put(
        self,
        filename: str,
        content_type: str,
        expires_in: int = 900,
    ) -> PresignedPutResult:
        """Generate a direct-to-R2/S3 presigned PUT URL for web/mobile clients."""
        settings = get_settings()
        client = self._client()
        if client is None:
            raise RuntimeError(
                "Direct presigned uploads require S3/R2 configuration (S3_BUCKET_NAME, "
                "S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY). Use multipart POST /photos instead."
            )

        ext = sanitize_extension(filename, content_type)
        key = f"originals/{uuid.uuid4()}{ext}"
        url = client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": settings.s3_bucket_name,
                "Key": key,
                "ContentType": content_type,
            },
            ExpiresIn=expires_in,
        )
        return PresignedPutResult(
            key=key,
            upload_url=url,
            method="PUT",
            content_type=content_type,
            expires_in=expires_in,
        )

    def finalize_presigned_photo(
        self,
        original_key: str,
        content_type: str,
    ) -> StoredPhotoResult:
        """Validate an uploaded object in S3/local storage and create its 400x400 thumbnail."""
        clean_key = original_key.lstrip("/")
        if not clean_key.startswith("originals/"):
            raise ValueError("originalKey must point under originals/")

        data = self.get_file_bytes(clean_key)
        if data is None:
            raise FileNotFoundError(f"Uploaded object not found at key: {clean_key}")

        thumb_key, width, height = self.ensure_thumbnail(
            original_key=clean_key,
            content_type=content_type,
            data=data,
        )

        return StoredPhotoResult(
            original_path=clean_key,
            thumbnail_path=thumb_key,
            width=width,
            height=height,
            file_size=len(data),
        )

    def save_logo(self, data: bytes) -> str:
        """Process and store a <=256px transparent PNG logo mark."""
        png_bytes = _normalize_logo_png(data)
        key = f"logos/{uuid.uuid4()}.png"
        self._put_bytes(key, png_bytes, "image/png")
        return key

    def delete_files(self, keys: list[str]) -> None:
        """Delete multiple storage objects safely without failing on missing keys."""
        clean_keys = [k.lstrip("/") for k in keys if k and not k.startswith("http")]
        # Normalize /api/... prefixes if stored by older endpoints
        normalized_keys: list[str] = []
        for k in clean_keys:
            if k.startswith("api/v1/logos/"):
                normalized_keys.append(f"logos/{Path(k).name}")
            elif k.startswith("api/uploads/"):
                normalized_keys.append(k[len("api/uploads/") :])
            else:
                normalized_keys.append(k)

        if not normalized_keys:
            return

        settings = get_settings()
        client = self._client()
        if client is not None:
            for idx in range(0, len(normalized_keys), 1000):
                batch = [{"Key": k} for k in normalized_keys[idx : idx + 1000]]
                try:
                    client.delete_objects(
                        Bucket=settings.s3_bucket_name,
                        Delete={"Objects": batch, "Quiet": True},
                    )
                except ClientError as exc:
                    logger.warning("Failed to delete S3 batch: %s", exc)
            return

        for key in normalized_keys:
            try:
                path = self._local_path(key)
                if path.is_file():
                    path.unlink()
            except OSError as exc:
                logger.warning("Failed to delete local asset %s: %s", key, exc)
            except ValueError as exc:
                logger.warning("Skipped invalid storage key %s: %s", key, exc)


storage = StorageService()
