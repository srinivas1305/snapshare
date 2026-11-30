"""Pytest configuration and isolated app/database/storage fixtures."""

import io
import math
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.core.database import build_engine, ensure_phase3_schema, get_db
from app.core.storage import storage
from app.main import app


@pytest.fixture()
def test_env(tmp_path, monkeypatch) -> Generator[tuple[TestClient, sessionmaker], None, None]:
    """Spin up an isolated SQLite DB and temporary upload directory per test."""
    db_file = tmp_path / "test_snapshare.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("UPLOAD_DIR", str(upload_dir))
    monkeypatch.setenv("AUTH_SECRET", "test-auth-secret-32-chars-minimum-len")
    monkeypatch.setenv("PHOTO_TOKEN_SECRET", "test-photo-secret-shared-with-node")
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("S3_ACCESS_KEY_ID", "")
    monkeypatch.setenv("S3_SECRET_ACCESS_KEY", "")
    monkeypatch.setenv("RESEND_API_KEY", "")

    get_settings.cache_clear()
    storage._s3_client = None

    test_engine = build_engine(f"sqlite:///{db_file.as_posix()}")
    ensure_phase3_schema(test_engine)
    testing_session_local = sessionmaker(
        bind=test_engine, autoflush=False, autocommit=False, future=True
    )

    def override_get_db() -> Generator[Session, None, None]:
        db = testing_session_local()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as client:
        yield client, testing_session_local

    app.dependency_overrides.clear()
    storage._s3_client = None
    get_settings.cache_clear()
    test_engine.dispose()


@pytest.fixture()
def client(test_env) -> TestClient:
    """Return TestClient wired to the isolated test DB."""
    return test_env[0]


@pytest.fixture()
def db_session_factory(test_env) -> sessionmaker:
    """Return sessionmaker bound to the isolated test DB."""
    return test_env[1]


def make_test_image_bytes(
    width: int = 800,
    height: int = 600,
    fmt: str = "JPEG",
    color: tuple[int, ...] = (210, 120, 80),
) -> bytes:
    """Create valid synthetic JPEG or PNG image bytes via Pillow."""
    mode = "RGBA" if fmt == "PNG" else "RGB"
    img = Image.new(mode, (width, height), color=color)
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def make_facenet_vector(seed: int = 1, delta: float = 0.0) -> list[float]:
    """Build a valid signed 128-d FaceNet unit-like test vector."""
    base = [math.sin((i + 1) * (seed + 0.5)) * 0.08 for i in range(128)]
    if delta:
        step = delta / math.sqrt(128)
        base = [v + step for v in base]
    return base


def register_and_auth_headers(
    client: TestClient,
    name: str = "Alice Studio",
    email: str = "alice@example.com",
    password: str = "secret123",
) -> tuple[dict[str, str], dict]:
    """Helper to register a user and return Bearer headers + JSON payload."""
    resp = client.post(
        "/api/v1/auth/register",
        json={"name": name, "email": email, "password": password},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['accessToken']}"}, data
