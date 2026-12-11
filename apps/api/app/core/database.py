"""SQLAlchemy 2.0 engine, declarative base, and request session management."""

import logging
from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """Declarative base shared by all SnapShare ORM models."""


def build_engine(database_url: str):
    """Create a configured SQLAlchemy engine for SQLite or PostgreSQL."""
    is_sqlite = database_url.startswith("sqlite")
    if is_sqlite:
        connect_args: dict = {"check_same_thread": False}
    elif "-pooler" in database_url or "pooler." in database_url:
        # Neon/PgBouncer transaction pooling does not support named prepared statements
        connect_args = {"prepare_threshold": None}
    else:
        connect_args = {}
    return create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=not is_sqlite,
        future=True,
    )


_settings = get_settings()
engine = build_engine(_settings.normalized_database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy Session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_database_health(db: Session) -> bool:
    """Execute a lightweight query to verify database connectivity."""
    try:
        db.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError:
        return False


def ensure_phase3_schema(target_engine) -> bool:
    """Create missing tables and idempotently add Phase 3 pgvector / modelVersion columns."""
    Base.metadata.create_all(bind=target_engine, checkfirst=True)
    pgvector_ready = False

    if target_engine.dialect.name == "postgresql":
        with target_engine.begin() as conn:
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "durationDays" INTEGER;')
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMPTZ;')
            )
            conn.execute(
                text(
                    'ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "notificationAt" TIMESTAMPTZ;'
                )
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "notificationMessage" TEXT;')
            )
            conn.execute(
                text(
                    'ALTER TABLE "Occasion" '
                    'ADD COLUMN IF NOT EXISTS "notificationSentAt" TIMESTAMPTZ;'
                )
            )
            conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "venueName" TEXT;'))
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "venueAddress" TEXT;')
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "venueLat" DOUBLE PRECISION;')
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "venueLng" DOUBLE PRECISION;')
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "venuePlaceId" TEXT;')
            )
            conn.execute(
                text('ALTER TABLE "Occasion" ADD COLUMN IF NOT EXISTS "groupInviteCode" TEXT;')
            )
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_occasion_groupinvitecode "
                    'ON "Occasion" ("groupInviteCode");'
                )
            )
            conn.execute(
                text(
                    'ALTER TABLE "Occasion" '
                    'ADD COLUMN IF NOT EXISTS "circleId" TEXT '
                    'REFERENCES "Circle"("id") ON DELETE CASCADE;'
                )
            )
            conn.execute(
                text('CREATE INDEX IF NOT EXISTS ix_occasion_circleid ON "Occasion" ("circleId");')
            )
            conn.execute(
                text(
                    'ALTER TABLE "Occasion" '
                    'ADD COLUMN IF NOT EXISTS "groupRestricted" BOOLEAN NOT NULL DEFAULT FALSE;'
                )
            )
            conn.execute(
                text('ALTER TABLE "GroupNotification" ADD COLUMN IF NOT EXISTS "targetUrl" TEXT;')
            )
            conn.execute(
                text('ALTER TABLE "PhotoReaction" ADD COLUMN IF NOT EXISTS "actorName" TEXT;')
            )
            conn.execute(
                text(
                    'ALTER TABLE "FaceDescriptor" '
                    "ADD COLUMN IF NOT EXISTS \"modelVersion\" TEXT NOT NULL DEFAULT 'facenet_128';"
                )
            )
            try:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))
                conn.execute(
                    text(
                        'ALTER TABLE "FaceDescriptor" '
                        'ADD COLUMN IF NOT EXISTS "embedding512" vector(512);'
                    )
                )
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS idx_facedescriptor_embedding512_hnsw "
                        'ON "FaceDescriptor" USING hnsw ("embedding512" vector_cosine_ops) '
                        "WITH (m = 16, ef_construction = 64);"
                    )
                )
                pgvector_ready = True
            except SQLAlchemyError as exc:
                logger.warning("pgvector extension setup skipped (%s); using JSON fallback", exc)
    elif target_engine.dialect.name == "sqlite":
        with target_engine.begin() as conn:
            occ_cols = {
                row[1] for row in conn.execute(text('PRAGMA table_info("Occasion")')).fetchall()
            }
            if "durationDays" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "durationDays" INTEGER;'))
            if "expiresAt" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "expiresAt" DATETIME;'))
            if "notificationAt" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "notificationAt" DATETIME;'))
            if "notificationMessage" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "notificationMessage" TEXT;'))
            if "notificationSentAt" not in occ_cols:
                conn.execute(
                    text('ALTER TABLE "Occasion" ADD COLUMN "notificationSentAt" DATETIME;')
                )
            if "venueName" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "venueName" TEXT;'))
            if "venueAddress" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "venueAddress" TEXT;'))
            if "venueLat" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "venueLat" FLOAT;'))
            if "venueLng" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "venueLng" FLOAT;'))
            if "venuePlaceId" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "venuePlaceId" TEXT;'))
            if "groupInviteCode" not in occ_cols:
                conn.execute(text('ALTER TABLE "Occasion" ADD COLUMN "groupInviteCode" TEXT;'))
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_occasion_groupinvitecode "
                    'ON "Occasion" ("groupInviteCode");'
                )
            )
            if "circleId" not in occ_cols:
                conn.execute(
                    text(
                        'ALTER TABLE "Occasion" '
                        'ADD COLUMN "circleId" TEXT REFERENCES "Circle"("id") ON DELETE CASCADE;'
                    )
                )
            conn.execute(
                text('CREATE INDEX IF NOT EXISTS ix_occasion_circleid ON "Occasion" ("circleId");')
            )
            if "groupRestricted" not in occ_cols:
                conn.execute(
                    text(
                        'ALTER TABLE "Occasion" '
                        'ADD COLUMN "groupRestricted" BOOLEAN NOT NULL DEFAULT 0;'
                    )
                )
            cols = {
                row[1]
                for row in conn.execute(text('PRAGMA table_info("FaceDescriptor")')).fetchall()
            }
            if "modelVersion" not in cols:
                conn.execute(
                    text(
                        'ALTER TABLE "FaceDescriptor" '
                        "ADD COLUMN \"modelVersion\" TEXT NOT NULL DEFAULT 'facenet_128';"
                    )
                )
            notif_cols = {
                row[1]
                for row in conn.execute(text('PRAGMA table_info("GroupNotification")')).fetchall()
            }
            if "targetUrl" not in notif_cols:
                conn.execute(text('ALTER TABLE "GroupNotification" ADD COLUMN "targetUrl" TEXT;'))
            react_cols = {
                row[1]
                for row in conn.execute(text('PRAGMA table_info("PhotoReaction")')).fetchall()
            }
            if "actorName" not in react_cols:
                conn.execute(text('ALTER TABLE "PhotoReaction" ADD COLUMN "actorName" TEXT;'))

    return pgvector_ready
