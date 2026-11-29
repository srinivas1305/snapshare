export const FACENET_DIMENSIONS = 128;

/**
 * Validate a 128-dimensional signed FaceNet embedding vector.
 * Mirrors backend validation and rejects legacy unsigned (all >= 0) vectors.
 */
export function isValidFaceNetVector(vec: unknown): vec is number[] {
  if (!Array.isArray(vec) || vec.length !== FACENET_DIMENSIONS) {
    return false;
  }
  let hasNegative = false;
  for (let i = 0; i < vec.length; i++) {
    const val = vec[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return false;
    }
    if (val < 0) {
      hasNegative = true;
    }
  }
  return hasNegative;
}

export function euclideanDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function distanceToConfidence(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - distance) * 100)));
}
