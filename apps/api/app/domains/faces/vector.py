"""128-d FaceNet vector validation, Euclidean distance, and clustering math."""

import json
import math

FACE_MATCH_THRESHOLDS: dict[str, float] = {
    "strict": 0.50,
    "balanced": 0.56,
    "broad": 0.62,
}

SMART_ALBUM_ASSIGN_THRESHOLD = 0.54
VECTOR_DIMENSION = 128


def is_valid_facenet_vector(vec: object) -> bool:
    """Validate a 128-d signed FaceNet embedding (matches src/lib/face-vector.ts)."""
    if not isinstance(vec, list) or len(vec) != VECTOR_DIMENSION:
        return False
    has_negative = False
    for val in vec:
        if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val):
            return False
        if val < 0:
            has_negative = True
    return has_negative


def parse_descriptor_json(raw: str | None) -> list[float] | None:
    """Parse stored JSON vector string and reject malformed or legacy unsigned vectors."""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    if not is_valid_facenet_vector(parsed):
        return None
    return [float(x) for x in parsed]


def euclidean_distance(a: list[float], b: list[float]) -> float:
    """Compute Euclidean L2 distance between two 128-d embeddings."""
    if len(a) != len(b):
        return float("inf")
    return math.sqrt(sum((x - y) * (x - y) for x, y in zip(a, b, strict=True)))


def distance_to_confidence(distance: float) -> int:
    """Map FaceNet L2 distance to a user-friendly 0..100 confidence score."""
    if not math.isfinite(distance):
        return 0
    return max(0, min(100, round((1.0 - distance) * 100)))
