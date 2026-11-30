"""SQLAlchemy 2.0 engine, declarative base, and request session management."""

from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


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
