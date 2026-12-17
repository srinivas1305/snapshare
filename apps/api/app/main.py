"""SnapShare FastAPI application entrypoint."""

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import (
    SessionLocal,
    check_database_health,
    engine,
    ensure_phase3_schema,
    get_db,
)
from app.domains.analytics import router as analytics_router
from app.domains.auth import router as auth_router
from app.domains.circles.router import router as circles_router
from app.domains.delivery import router as delivery_router
from app.domains.faces import router as faces_router
from app.domains.faces.jobs import face_index_queue
from app.domains.ftp.router import router as ftp_router
from app.domains.ftp.server import camera_ftp_server
from app.domains.gallery import router as gallery_router
from app.domains.groups import router as groups_router
from app.domains.groups.notifications import notification_scheduler
from app.domains.occasions import router as occasions_router
from app.domains.photos import router as photos_router
from app.models import db_models  # noqa: F401  # Ensure all tables are registered


@asynccontextmanager
async def lifespan(application: FastAPI):
    """Initialize schema tables, pgvector extension, and background workers."""
    settings = get_settings()
    application.state.pgvector_ready = ensure_phase3_schema(engine)
    face_index_queue.recover_orphaned_jobs(SessionLocal)
    notification_scheduler.start()
    if settings.ftp_enabled:
        await camera_ftp_server.start(
            bind_host=settings.ftp_bind_host,
            port=settings.ftp_port,
            public_host=settings.effective_ftp_host,
            passive_port_min=settings.ftp_passive_port_min,
            passive_port_max=settings.ftp_passive_port_max,
            max_upload_bytes=settings.max_file_size_bytes,
            tls_cert_path=settings.ftp_tls_cert_path,
            tls_key_path=settings.ftp_tls_key_path,
            session_factory=SessionLocal,
        )
    yield
    await camera_ftp_server.stop()
    notification_scheduler.shutdown()
    face_index_queue.shutdown()


def create_app() -> FastAPI:
    """Create and configure the SnapShare FastAPI application."""
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Standalone Python REST API for SnapShare Web (React) and Mobile (Android / iOS)."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_origin_regex=settings.cors_origin_regex.strip() or None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    @app.get("/health", tags=["System"])
    def health(db: Session = Depends(get_db)):
        """Report service liveness, storage backend, Face AI, and database health."""
        db_ok = check_database_health(db)
        payload = {
            "status": "ok" if db_ok else "degraded",
            "database": "connected" if db_ok else "unreachable",
            "storage": "s3" if settings.s3_enabled else "local",
            "faceAi": "insightface-onnx" if settings.face_ai_enabled else "disabled",
            "ftpIngest": (
                "active"
                if camera_ftp_server.is_running
                else ("configured" if settings.ftp_enabled else "http-push-only")
            ),
            "pgvector": bool(getattr(app.state, "pgvector_ready", False)),
            "version": settings.app_version,
        }
        code = status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE
        return JSONResponse(status_code=code, content=payload)

    api_prefix = settings.api_v1_prefix
    app.include_router(auth_router, prefix=api_prefix)
    app.include_router(occasions_router, prefix=api_prefix)
    app.include_router(photos_router, prefix=api_prefix)
    app.include_router(faces_router, prefix=api_prefix)
    app.include_router(ftp_router, prefix=api_prefix)
    app.include_router(gallery_router, prefix=api_prefix)
    app.include_router(groups_router, prefix=api_prefix)
    app.include_router(circles_router, prefix=api_prefix)
    app.include_router(delivery_router, prefix=api_prefix)
    app.include_router(analytics_router, prefix=api_prefix)

    return app


app = create_app()
