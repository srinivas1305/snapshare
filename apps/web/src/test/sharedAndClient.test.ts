import { MemoryTokenStorage, SnapShareApiClient } from '@snapshare/api-client';
import {
  appendQueryToken,
  distanceToConfidence,
  euclideanDistance,
  formatBytes,
  isValidFaceNetVector,
  isValidHexColor,
} from '@snapshare/shared';
import { describe, expect, it, vi } from 'vitest';

describe('@snapshare/shared utilities', () => {
  it('validates signed 128-d FaceNet vectors and rejects unsigned ones', () => {
    const valid = Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? 0.12 : -0.15));
    const unsigned = Array.from({ length: 128 }, () => 0.1);
    const short = [-0.1, 0.2];

    expect(isValidFaceNetVector(valid)).toBe(true);
    expect(isValidFaceNetVector(unsigned)).toBe(false);
    expect(isValidFaceNetVector(short)).toBe(false);
    expect(euclideanDistance(valid, valid)).toBe(0);
    expect(distanceToConfidence(0.4)).toBe(60);
  });

  it('formats bytes, hex colors, and token query strings cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(isValidHexColor('#8b5cf6')).toBe(true);
    expect(isValidHexColor('blue')).toBe(false);
    expect(appendQueryToken('/api/v1/photos/1/serve?type=thumb', 'abc.sig')).toBe(
      '/api/v1/photos/1/serve?type=thumb&token=abc.sig'
    );
  });
});

describe('@snapshare/api-client auth refresh & requests', () => {
  it('refreshes expired access token once on 401 and retries request cleanly', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'old-access', refreshToken: 'valid-refresh' });

    const calls: Array<{ url: string; authHeader: string | null }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');
      calls.push({ url, authHeader });

      if (url.endsWith('/api/v1/auth/me') && authHeader === 'Bearer old-access') {
        return new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u1', email: 'a@b.com', name: 'Alice', createdAt: '2026-01-01T00:00:00Z' },
            accessToken: 'fresh-access',
            refreshToken: 'fresh-refresh',
            tokenType: 'bearer',
            expiresIn: 900,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/auth/me') && authHeader === 'Bearer fresh-access') {
        return new Response(
          JSON.stringify({
            id: 'u1',
            email: 'a@b.com',
            name: 'Alice',
            createdAt: '2026-01-01T00:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const client = new SnapShareApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: storage,
      fetchImpl: mockFetch as typeof fetch,
    });

    const me = await client.auth.me();
    expect(me.email).toBe('a@b.com');
    expect(calls).toHaveLength(3);
    expect(await storage.getTokens()).toEqual({
      accessToken: 'fresh-access',
      refreshToken: 'fresh-refresh',
    });
  });
});
