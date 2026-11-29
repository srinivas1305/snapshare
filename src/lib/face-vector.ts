export type MatchSensitivity = 'strict' | 'balanced' | 'broad';

export const FACE_MATCH_THRESHOLDS: Record<MatchSensitivity, number> = {
  strict: 0.50,
  balanced: 0.56,
  broad: 0.62,
};

/**
 * Valid FaceNet embeddings are 128-dimension float arrays with signed weights.
 * Legacy pixel-histogram fallbacks produced strictly non-negative [0..1] arrays,
 * so requiring at least one negative finite value safely filters out corrupt rows.
 */
export function isValidFaceNetVector(vec: unknown): vec is number[] {
  return (
    Array.isArray(vec) &&
    vec.length === 128 &&
    vec.every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    vec.some((v) => v < 0)
  );
}

export function euclideanDistance(a: number[], b: number[]): number {
  if (a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function distanceToConfidence(distance: number): number {
  // FaceNet distance typically spans 0.25 (near-identical) to 0.62 (boundary)
  const clamped = Math.max(0.2, Math.min(0.8, distance));
  return Math.round(((0.8 - clamped) / 0.6) * 100);
}
