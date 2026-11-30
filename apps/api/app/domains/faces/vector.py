"""Face vector validation and distance/similarity math (128-d FaceNet & 512-d ArcFace)."""

import json
import math

import numpy as np

FACE_MATCH_THRESHOLDS: dict[str, float] = {
    "strict": 0.50,
    "balanced": 0.56,
    "broad": 0.62,
}

# ArcFace L2-normalized cosine similarity minimums (higher = stricter match)
ARCFACE_SIMILARITY_THRESHOLDS: dict[str, float] = {
    "strict": 0.45,
    "balanced": 0.36,
    "broad": 0.28,
}

SMART_ALBUM_ASSIGN_THRESHOLD = 0.54
SMART_ALBUM_ARCFACE_SIMILARITY = 0.40
FACENET_DIMENSION = 128
ARCFACE_DIMENSION = 512
MODEL_FACENET_128 = "facenet_128"
MODEL_ARCFACE_512 = "arcface_512"


def is_valid_facenet_vector(vec: object) -> bool:
    """Validate a 128-d signed FaceNet embedding (matches packages/shared)."""
    if not isinstance(vec, list) or len(vec) != FACENET_DIMENSION:
        return False
    has_negative = False
    for val in vec:
        if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val):
            return False
        if val < 0:
            has_negative = True
    return has_negative


def is_valid_arcface_vector(vec: object) -> bool:
    """Validate a 512-d finite ArcFace embedding."""
    if not isinstance(vec, list) or len(vec) != ARCFACE_DIMENSION:
        return False
    return all(
        isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in vec
    )


def l2_normalize(vec: list[float]) -> list[float]:
    """Return unit L2-normalized vector."""
    arr = np.asarray(vec, dtype=np.float32)
    norm = float(np.linalg.norm(arr))
    if norm <= 1e-12:
        return [0.0] * len(vec)
    return (arr / norm).astype(float).tolist()


def parse_descriptor_json(
    raw: str | None, expected_dim: int = FACENET_DIMENSION
) -> list[float] | None:
    """Parse stored JSON embedding string matching expected dimension."""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    if expected_dim == FACENET_DIMENSION and is_valid_facenet_vector(parsed):
        return [float(x) for x in parsed]
    if expected_dim == ARCFACE_DIMENSION and is_valid_arcface_vector(parsed):
        return [float(x) for x in parsed]
    return None


def euclidean_distance(a: list[float], b: list[float]) -> float:
    """Compute Euclidean L2 distance between equal-length vectors."""
    if len(a) != len(b):
        return float("inf")
    return math.sqrt(sum((x - y) * (x - y) for x, y in zip(a, b, strict=True)))


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Compute cosine similarity [-1.0, 1.0] between equal-length vectors."""
    if len(a) != len(b) or not a:
        return -1.0
    arr_a = np.asarray(a, dtype=np.float32)
    arr_b = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(arr_a) * np.linalg.norm(arr_b))
    if denom <= 1e-12:
        return 0.0
    return float(np.dot(arr_a, arr_b) / denom)


def format_pgvector_literal(vec: list[float]) -> str:
    """Format a float vector into PostgreSQL pgvector text literal."""
    return "[" + ",".join(f"{float(v):.8f}" for v in vec) + "]"


def distance_to_confidence(distance: float) -> int:
    """Map FaceNet L2 distance to a 0..100 confidence percentage."""
    if not math.isfinite(distance):
        return 0
    return max(0, min(100, round((1.0 - distance) * 100)))


def similarity_to_confidence(similarity: float) -> int:
    """Map ArcFace cosine similarity to a 0..100 confidence percentage."""
    if not math.isfinite(similarity):
        return 0
    return max(0, min(100, round(similarity * 100)))
