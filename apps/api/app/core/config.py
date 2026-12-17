"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = API_ROOT.parent.parent


class Settings(BaseSettings):
    """Typed runtime settings for SnapShare FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=(".env", str(REPO_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SnapShare API"
    app_version: str = "0.1.0"
    api_v1_prefix: str = "/api/v1"
    debug: bool = False

    # Database
    database_url: str = f"sqlite:///{(REPO_ROOT / 'prisma' / 'dev.db').as_posix()}"

    # Auth & Security
    auth_secret: str = ""
    nextauth_secret: str = ""
    photo_token_secret: str = ""
    jwt_access_ttl_minutes: int = 15
    jwt_refresh_ttl_days: int = 30

    # URLs & CORS
    app_base_url: str = "http://localhost:3000"
    api_base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:3000,http://localhost:5173,http://localhost:8081"
    cors_origin_regex: str = ""

    # Storage
    upload_dir: str = str(REPO_ROOT / "uploads")
    max_file_size_bytes: int = 50 * 1024 * 1024  # 50 MB default
    s3_bucket_name: str = ""
    s3_region: str = "auto"
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_endpoint: str = ""
    s3_force_path_style: bool = True

    # Delivery (Resend) & Maps
    resend_api_key: str = ""
    email_from: str = "SnapShare <onboarding@resend.dev>"
    google_maps_api_key: str = ""
    geoapify_api_key: str = ""
    locationiq_api_key: str = ""

    # Phase 3: Server-Side Face AI & Background Indexing
    model_cache_dir: str = str(API_ROOT / "models_cache")
    face_index_workers: int = 2
    face_ai_enabled: bool = True

    # Camera Built-in FTP/FTPS Ingest (Sony / Canon / Nikon / Fujifilm)
    ftp_enabled: bool = False
    ftp_bind_host: str = "0.0.0.0"
    ftp_port: int = 2121
    ftp_public_host: str = ""
    ftp_passive_port_min: int = 50000
    ftp_passive_port_max: int = 50050
    ftp_tls_cert_path: str = ""
    ftp_tls_key_path: str = ""

    @property
    def normalized_database_url(self) -> str:
        """Normalize Prisma/Heroku/Postgres connection strings into SQLAlchemy URLs."""
        raw = self.database_url.strip()
        if raw.startswith("file:"):
            file_part = raw[len("file:") :]
            candidate = Path(file_part)
            if not candidate.is_absolute():
                prisma_candidate = (REPO_ROOT / "prisma" / candidate).resolve()
                if prisma_candidate.exists() or (REPO_ROOT / "prisma").exists():
                    candidate = prisma_candidate
                else:
                    candidate = (API_ROOT / candidate).resolve()
            return f"sqlite:///{candidate.as_posix()}"
        if raw.startswith("postgres://"):
            return "postgresql+psycopg://" + raw[len("postgres://") :]
        if raw.startswith("postgresql://"):
            return "postgresql+psycopg://" + raw[len("postgresql://") :]
        return raw

    @property
    def is_sqlite(self) -> bool:
        return self.normalized_database_url.startswith("sqlite")

    @property
    def effective_jwt_secret(self) -> str:
        return (
            self.auth_secret.strip()
            or self.nextauth_secret.strip()
            or "snapshare-dev-jwt-secret-change-in-production"
        )

    @property
    def effective_photo_token_secret(self) -> str:
        return (
            self.photo_token_secret.strip()
            or self.nextauth_secret.strip()
            or self.auth_secret.strip()
            or "snapshare-dev-token-secret"
        )

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        if self.app_base_url.strip() and self.app_base_url.strip() not in origins:
            origins.append(self.app_base_url.strip())
        return origins

    @property
    def s3_enabled(self) -> bool:
        return bool(
            self.s3_bucket_name.strip()
            and self.s3_access_key_id.strip()
            and self.s3_secret_access_key.strip()
        )

    @property
    def resolved_upload_dir(self) -> Path:
        raw = Path(self.upload_dir)
        if raw.is_absolute():
            return raw
        return (API_ROOT / raw).resolve()

    @property
    def effective_ftp_host(self) -> str:
        if self.ftp_public_host.strip():
            return self.ftp_public_host.strip()
        parsed_host = urlparse(self.api_base_url).hostname
        return parsed_host or "localhost"

    @property
    def resolved_model_cache_dir(self) -> Path:
        raw = Path(self.model_cache_dir)
        if raw.is_absolute():
            return raw
        return (API_ROOT / raw).resolve()


@lru_cache
def get_settings() -> Settings:
    """Return cached singleton Settings instance."""
    return Settings()
