import { MemoryTokenStorage, SnapShareApiClient } from '@snapshare/api-client';
import { describe, expect, it, vi } from 'vitest';
import { destinationToHref, parseSnapShareInput } from '@/lib/deepLinks';

describe('SnapShare Mobile core navigation & API client compatibility', () => {
  it('parses bare access codes, HTTPS web QR URLs, snapshare:// URIs, and group invites cleanly', () => {
    expect(parseSnapShareInput('a7k9m2p4')).toEqual({ kind: 'gallery', code: 'A7K9M2P4' });
    expect(
      parseSnapShareInput('https://snapshare-v2-web.vercel.app/gallery/WED2026?photo=p-9')
    ).toEqual({ kind: 'gallery', code: 'WED2026', photoId: 'p-9' });
    expect(parseSnapShareInput('snapshare://gallery/wed2026')).toEqual({
      kind: 'gallery',
      code: 'WED2026',
      photoId: null,
    });
    expect(parseSnapShareInput('https://snapshare-v2-web.vercel.app/join/grp7788')).toEqual({
      kind: 'join',
      inviteCode: 'GRP7788',
    });
    expect(
      parseSnapShareInput('https://snapshare-v2-web.vercel.app/gallery/WED2026/delivery/del-1')
    ).toEqual({
      kind: 'delivery',
      code: 'WED2026',
      deliveryId: 'del-1',
    });
    expect(parseSnapShareInput('https://evil.example.com/phish')).toBeNull();

    expect(destinationToHref({ kind: 'gallery', code: 'ABC12345', photoId: 'p1' })).toBe(
      '/gallery/ABC12345?photo=p1'
    );
    expect(destinationToHref({ kind: 'join', inviteCode: 'INV99' })).toBe('/join/INV99');
    expect(parseSnapShareInput('https://snapshare-v2-web.vercel.app/circles/join/crew26')).toEqual({
      kind: 'circleJoin',
      inviteCode: 'CREW26',
    });
    expect(parseSnapShareInput('snapshare://circles/circle-1')).toEqual({
      kind: 'circle',
      circleId: 'circle-1',
    });
    expect(destinationToHref({ kind: 'circleJoin', inviteCode: 'CREW26' })).toBe(
      '/circles/join/CREW26'
    );
    expect(destinationToHref({ kind: 'circle', circleId: 'circle-1' })).toBe('/circles/circle-1');
    expect(parseSnapShareInput('/circles/circle-1?tab=chat')).toEqual({
      kind: 'circle',
      circleId: 'circle-1',
      tab: 'chat',
    });
    expect(destinationToHref({ kind: 'circle', circleId: 'circle-1', tab: 'chat' })).toBe(
      '/circles/circle-1?tab=chat'
    );
  });

  it('supports React Native { uri, name, type } multipart uploads and DELETE /auth/me account deletion', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'mob-tok', refreshToken: 'mob-ref' });

    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const originalAppend = FormData.prototype.append;
    const appended: Array<{ field: string; val: unknown }> = [];
    const appendSpy = vi
      .spyOn(FormData.prototype, 'append')
      .mockImplementation(function (this: FormData, name: string, value: unknown, fileName?: string) {
        appended.push({ field: name, val: value });
        if (typeof value === 'object' && value !== null && 'uri' in value) {
          return;
        }
        if (fileName === undefined) {
          return originalAppend.call(this, name, value as Blob);
        }
        return originalAppend.call(this, name, value as Blob, fileName);
      });

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      if (url.endsWith('/face/match-image')) {
        return new Response(
          JSON.stringify({
            occasionId: 'occ-1',
            sensitivity: 'balanced',
            threshold: 0.36,
            matchToken: 'mtok-1',
            indexedPhotoCount: 4,
            totalPhotoCount: 4,
            matches: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/auth/me') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const client = new SnapShareApiClient({
        baseUrl: 'https://api.example.com',
        tokenStorage: storage,
        fetchImpl: mockFetch as typeof fetch,
      });

      const matched = await client.faces.matchGuestSelfieImage({
        accessCode: 'WED2026',
        file: { uri: 'file:///var/mobile/selfie.jpg', name: 'selfie.jpg', type: 'image/jpeg' },
      });
      expect(matched.matchToken).toBe('mtok-1');
      expect(appended).toContainEqual({
        field: 'file',
        val: { uri: 'file:///var/mobile/selfie.jpg', name: 'selfie.jpg', type: 'image/jpeg' },
      });

      const deleted = await client.auth.deleteAccount('secret123');
      expect(deleted.deleted).toBe(true);
      expect(calls[1]).toMatchObject({
        url: 'https://api.example.com/api/v1/auth/me',
        method: 'DELETE',
      });
      expect(await storage.getTokens()).toBeNull();
    } finally {
      appendSpy.mockRestore();
    }
  });
});
