import crypto from 'crypto';

interface PhotoTokenPayload {
  occasionId: string;
  photoIds: string[];
  exp: number;
}

const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecret(): string {
  return process.env.NEXTAUTH_SECRET || 'snapshare-photo-token-dev-secret';
}

function signDigest(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(encodedPayload)
    .digest('base64url');
}

export function signPhotoToken(params: {
  occasionId: string;
  photoIds: string[];
  ttlSeconds?: number;
}): string {
  const payload: PhotoTokenPayload = {
    occasionId: params.occasionId,
    photoIds: params.photoIds,
    exp: Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signDigest(encoded);
  return `${encoded}.${signature}`;
}

export function verifyPhotoToken(token: string | null | undefined): PhotoTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = signDigest(encoded);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as PhotoTokenPayload;

    if (
      !parsed ||
      typeof parsed.occasionId !== 'string' ||
      !Array.isArray(parsed.photoIds) ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }

    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
