import { MemoryTokenStorage, SnapShareApiClient } from '@snapshare/api-client';
import {
  appendQueryToken,
  buildGoogleMapsUrl,
  buildOsmEmbedUrl,
  combineDateAndTimeToIso,
  computeExpiryIso,
  distanceToConfidence,
  euclideanDistance,
  formatBytes,
  formatChatTime,
  formatEventDateTime,
  formatExpiryCountdown,
  isValidFaceNetVector,
  isValidHexColor,
  PHOTO_REACTION_OPTIONS,
  resolveSupportedPhotoMimeType,
  shiftTimeHm,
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

  it('computes expiry dates from occasion date and formats remaining countdowns', () => {
    expect(computeExpiryIso('2026-12-07', 3)).toBe('2026-12-10T12:00:00.000Z');
    expect(computeExpiryIso('2026-12-07', null)).toBeNull();
    expect(
      formatExpiryCountdown(
        '2026-12-10T12:00:00.000Z',
        false,
        new Date('2026-12-07T12:00:00.000Z')
      )
    ).toBe('3d left');
    expect(
      formatExpiryCountdown(
        '2026-12-06T12:00:00.000Z',
        true,
        new Date('2026-12-07T12:00:00.000Z')
      )
    ).toBe('Expired');

    const combined = combineDateAndTimeToIso('2026-12-15', '18:30');
    expect(new Date(combined).getHours()).toBe(18);
    expect(new Date(combined).getMinutes()).toBe(30);
    expect(combined).toBeTruthy();
    expect(shiftTimeHm('18:30', -60)).toBe('17:30');
    expect(formatEventDateTime(combined)).toContain('2026');

    expect(
      buildGoogleMapsUrl({
        venueName: 'Taj Palace',
        venueLat: 17.3313,
        venueLng: 78.4675,
        venuePlaceId: 'place_1',
      })
    ).toBe(
      'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500&query_place_id=place_1'
    );
    expect(
      buildGoogleMapsUrl({ venueName: 'Grand Hall', venueAddress: 'Hyderabad' })
    ).toBe('https://www.google.com/maps/search/?api=1&query=Grand%20Hall%2C%20Hyderabad');
    expect(buildOsmEmbedUrl(17.3313, 78.4675)).toContain('openstreetmap.org/export/embed.html');

    expect(resolveSupportedPhotoMimeType('IMG_4021.JPG')).toBe('image/jpeg');
    expect(resolveSupportedPhotoMimeType('portrait.heic')).toBe('image/heic');
    expect(resolveSupportedPhotoMimeType('IMG_4021.CR3')).toBeNull();
    expect(resolveSupportedPhotoMimeType('DSC_1102.NEF')).toBeNull();
    expect(resolveSupportedPhotoMimeType('notes.xmp')).toBeNull();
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

  it('sends Phase 3 server face indexing, autoIndex query param, and selfie image matching', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-1', refreshToken: 'ref-1' });

    const seen: Array<{ url: string; method: string; hasAuth: boolean; body: unknown }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seen.push({
        url,
        method: init?.method ?? 'GET',
        hasAuth: headers.has('Authorization'),
        body: init?.body,
      });

      if (url.includes('/uploads/complete')) {
        return new Response(
          JSON.stringify({ uploaded: [], errors: [], mediaToken: 'mtok' }),
          { status: 201 }
        );
      }
      if (url.endsWith('/occasions/occ-1/index')) {
        return new Response(
          JSON.stringify({
            queuedCount: 3,
            snapshot: {
              occasionId: 'occ-1',
              totalPhotos: 3,
              indexedPhotos: 0,
              queuedJobs: 3,
              runningJobs: 0,
              completedJobs: 0,
              failedJobs: 0,
              jobs: [],
            },
          }),
          { status: 202 }
        );
      }
      if (url.endsWith('/face/match-image')) {
        return new Response(
          JSON.stringify({
            matchToken: 'signed-match',
            matches: [],
            indexedPhotoCount: 3,
            sensitivity: 'strict',
            threshold: 0.45,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/occasions/occ-1/qr')) {
        return new Response(
          JSON.stringify({
            accessCode: 'WED2026',
            guestUrl: 'https://snapshare-v2-web.vercel.app/gallery/WED2026',
            qrDataUrl: 'data:image/png;base64,ZmFrZQ==',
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

    await client.photos.completeUploads(
      'occ-1',
      [{ key: 'uploads/1.jpg', fileName: '1.jpg', contentType: 'image/jpeg' }],
      { autoIndex: true }
    );
    expect(seen[0].url).toBe('https://api.example.com/api/v1/occasions/occ-1/uploads/complete?autoIndex=true');
    expect(seen[0].hasAuth).toBe(true);

    const queued = await client.faces.enqueueServerIndex('occ-1', { reindexAll: true });
    expect(queued.queuedCount).toBe(3);
    expect(seen[1].url).toBe('https://api.example.com/api/v1/occasions/occ-1/index');
    expect(seen[1].method).toBe('POST');

    const selfie = new File([new Uint8Array([255, 216, 255])], 'guest.jpg', { type: 'image/jpeg' });
    const matched = await client.faces.matchGuestSelfieImage({
      accessCode: 'WED2026',
      file: selfie,
      sensitivity: 'strict',
    });
    expect(matched.matchToken).toBe('signed-match');
    expect(seen[2].url).toBe('https://api.example.com/api/v1/face/match-image');
    expect(seen[2].hasAuth).toBe(false);
    expect(seen[2].body).toBeInstanceOf(FormData);
    const form = seen[2].body as FormData;
    expect(form.get('accessCode')).toBe('WED2026');
    expect(form.get('sensitivity')).toBe('strict');
    expect(form.get('file')).toBeTruthy();

    const qr = await client.occasions.qr('occ-1', 'https://snapshare-v2-web.vercel.app');
    expect(qr.guestUrl).toBe('https://snapshare-v2-web.vercel.app/gallery/WED2026');
    expect(seen[3].url).toBe(
      'https://api.example.com/api/v1/occasions/occ-1/qr?baseUrl=https%3A%2F%2Fsnapshare-v2-web.vercel.app'
    );
  });

  it('forwards X-Visitor-Id header, photo reactions, and group chat endpoints', async () => {
    expect(PHOTO_REACTION_OPTIONS.map((o) => o.emoji)).toContain('❤️');
    expect(PHOTO_REACTION_OPTIONS.map((o) => o.emoji)).toContain('👍');
    expect(formatChatTime('2026-12-15T18:30:00Z', new Date('2026-12-15T20:00:00Z'))).not.toBe('');

    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-chat', refreshToken: 'ref-chat' });

    const seen: Array<{ url: string; method: string; visitorId: string | null; hasAuth: boolean }> =
      [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(input),
        method: init?.method ?? 'GET',
        visitorId: headers.get('X-Visitor-Id'),
        hasAuth: headers.has('Authorization'),
      });
      const url = String(input);
      if (url.endsWith('/photos/p1/reactions')) {
        return new Response(
          JSON.stringify({
            photoId: 'p1',
            occasionId: 'occ-1',
            emoji: '👍',
            added: true,
            summary: { totalCount: 1, counts: [{ emoji: '👍', count: 1, reacted: true }] },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/groups/occ-1/messages') && (init?.method ?? 'GET') === 'GET') {
        return new Response(
          JSON.stringify({
            occasionId: 'occ-1',
            occasionName: 'Sangeet',
            participantCount: 3,
            messages: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/groups/occ-1/messages') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'msg-1',
            occasionId: 'occ-1',
            userId: 'u1',
            senderName: 'Riya',
            senderRole: 'MEMBER',
            body: 'Hey everyone!',
            isMine: true,
            canDelete: true,
            createdAt: '2026-12-15T18:30:00Z',
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/groups/occ-1/notifications/preference')) {
        return new Response(JSON.stringify({ occasionId: 'occ-1', muted: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ deleted: true, id: 'msg-1' }), { status: 200 });
    });

    const client = new SnapShareApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: storage,
      visitorIdProvider: () => 'visitor_abc_1234',
      fetchImpl: mockFetch as typeof fetch,
    });

    const reacted = await client.photos.toggleReaction('p1', { emoji: '👍', token: 'mt-1' }, false);
    expect(reacted.added).toBe(true);
    expect(seen[0].hasAuth).toBe(false);
    expect(seen[0].visitorId).toBe('visitor_abc_1234');

    const thread = await client.groups.listMessages('occ-1', { limit: 50 });
    expect(thread.participantCount).toBe(3);
    expect(seen[1].url).toBe('https://api.example.com/api/v1/groups/occ-1/messages?limit=50');

    const sent = await client.groups.postMessage('occ-1', 'Hey everyone!');
    expect(sent.id).toBe('msg-1');

    const mutedPref = await client.groups.setNotificationPreference('occ-1', true);
    expect(mutedPref.muted).toBe(true);

    const removed = await client.groups.deleteMessage('occ-1', 'msg-1');
    expect(removed.deleted).toBe(true);
  });

  it('queries backend location suggestions, reverse geocode, and link resolver endpoints cleanly', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-loc', refreshToken: 'ref-loc' });
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/locations/reverse')) {
        return new Response(
          JSON.stringify({
            name: 'Gachibowli Road',
            address: 'Gachibowli Circle, Hyderabad, India',
            lat: 17.44229,
            lng: 78.34887,
            placeId: null,
            mapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.442290,78.348870',
            source: 'openstreetmap',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/locations/resolve-link')) {
        return new Response(
          JSON.stringify({
            resolvedFrom: 'google_maps_url',
            suggestion: {
              name: 'Sandhya Convention',
              address: 'Gachibowli Circle, Hyderabad, India',
              lat: 17.44229,
              lng: 78.34887,
              placeId: null,
              mapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.442290,78.348870',
              source: 'openstreetmap',
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          provider: 'openstreetmap',
          suggestions: [
            {
              name: 'Taj Falaknuma Palace',
              address: 'Hyderabad, India',
              lat: 17.3313,
              lng: 78.4675,
              placeId: null,
              mapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.331300,78.467500',
              source: 'openstreetmap',
              category: 'Hotel',
              distanceKm: 5.2,
            },
          ],
        }),
        { status: 200 }
      );
    });
    const client = new SnapShareApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: storage,
      fetchImpl: mockFetch as typeof fetch,
    });
    const res = await client.locations.suggest('Taj', { limit: 6, lat: 17.385, lng: 78.4867, countryCode: 'IN' });
    expect(res.suggestions[0].name).toBe('Taj Falaknuma Palace');
    expect(res.suggestions[0].category).toBe('Hotel');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/locations/suggest?q=Taj&limit=6&lat=17.385000&lng=78.486700&countryCode=in',
      expect.anything()
    );

    const rev = await client.locations.reverse(17.44229, 78.34887);
    expect(rev.address).toContain('Gachibowli');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/locations/reverse?lat=17.442290&lng=78.348870&lang=en',
      expect.anything()
    );

    const linkRes = await client.locations.resolveLink('https://maps.app.goo.gl/Test123');
    expect(linkRes.resolvedFrom).toBe('google_maps_url');
    expect(linkRes.suggestion?.name).toBe('Sandhya Convention');
  });

  it('calls persistent group (circles) SDK endpoints cleanly', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-circle', refreshToken: 'ref-circle' });
    const calls: Array<{ url: string; method: string }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (url.includes('/circles/invite/')) {
        return new Response(
          JSON.stringify({
            circleId: 'c1',
            name: 'College Crew',
            accentColor: '#18181b',
            creatorName: 'Rohan',
            memberCount: 2,
            occasionCount: 1,
            inviteCode: 'CREW2026',
            allowMemberOccasions: true,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/circles/c1/invite')) {
        return new Response(
          JSON.stringify({
            id: 'cm-2',
            circleId: 'c1',
            userName: 'Ananya',
            userEmail: 'ananya@example.com',
            requestedName: 'Ananya',
            role: 'MEMBER',
            status: 'INVITED',
            createdAt: '2026-12-10T10:00:00Z',
          }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ circles: [], invitations: [] }), { status: 200 });
    });

    const client = new SnapShareApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: storage,
      fetchImpl: mockFetch as typeof fetch,
    });

    await client.circles.list('https://app.snapshare.io');
    await client.circles.create({ name: 'College Crew' }, 'https://app.snapshare.io');
    await client.circles.inviteEmail('c1', { email: 'ananya@example.com', role: 'MEMBER' });
    const preview = await client.circles.previewInvite('CREW2026');

    expect(preview.name).toBe('College Crew');
    expect(calls[0].url).toBe(
      'https://api.example.com/api/v1/circles?baseUrl=https%3A%2F%2Fapp.snapshare.io'
    );
    expect(calls[1].method).toBe('POST');
    expect(calls[2].url).toBe('https://api.example.com/api/v1/circles/c1/invite');
  });

  it('calls occasion RSVP endpoints with accept and optional decline note', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-rsvp', refreshToken: 'ref-rsvp' });
    const bodies: unknown[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      if (url.endsWith('/occasions/occ-1/rsvps') || url.endsWith('/occasions/occ-1/rsvp')) {
        return new Response(
          JSON.stringify({
            occasionId: 'occ-1',
            myStatus: 'DECLINED',
            myNote: 'Out of town',
            acceptedCount: 1,
            pendingCount: 0,
            declinedCount: 1,
            attendees: [
              {
                userId: 'u1',
                name: 'Rohan',
                email: 'rohan@snap.io',
                isHost: true,
                status: 'ACCEPTED',
              },
            ],
            invitations: [],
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

    const summary = await client.occasions.getRsvps('occ-1');
    expect(summary.acceptedCount).toBe(1);
    const declined = await client.occasions.respondRsvp('occ-1', 'DECLINED', 'Out of town');
    expect(declined.myStatus).toBe('DECLINED');
    expect(bodies[0]).toEqual({ status: 'DECLINED', note: 'Out of town' });
  });

  it('calls unified Circle chat and notification mute endpoints cleanly', async () => {
    const storage = new MemoryTokenStorage();
    await storage.setTokens({ accessToken: 'tok-chat', refreshToken: 'ref-chat' });
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body: parsedBody });
      if (url.endsWith('/circles/c1/notifications/preference')) {
        return new Response(JSON.stringify({ circleId: 'c1', muted: true }), { status: 200 });
      }
      if (url.endsWith('/circles/c1/messages') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'cm-1',
            circleId: 'c1',
            userId: 'u1',
            senderName: 'Rohan',
            senderRole: 'ADMIN',
            messageType: 'TEXT',
            body: 'See you all at 7pm!',
            isMine: true,
            canDelete: true,
            createdAt: '2026-12-10T12:00:00Z',
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/circles/c1/messages/cm-1') && method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true, id: 'cm-1' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          circleId: 'c1',
          circleName: 'College Crew',
          participantCount: 4,
          notificationsMuted: false,
          messages: [],
        }),
        { status: 200 }
      );
    });

    const client = new SnapShareApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: storage,
      fetchImpl: mockFetch as typeof fetch,
    });

    const thread = await client.circles.listMessages('c1', { limit: 50 });
    expect(thread.circleName).toBe('College Crew');
    const created = await client.circles.postMessage('c1', 'See you all at 7pm!');
    expect(created.body).toBe('See you all at 7pm!');
    const pref = await client.circles.setNotificationPreference('c1', true);
    expect(pref.muted).toBe(true);
    const del = await client.circles.deleteMessage('c1', 'cm-1');
    expect(del.deleted).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://api.example.com/api/v1/circles/c1/messages?limit=50',
      'POST https://api.example.com/api/v1/circles/c1/messages',
      'PUT https://api.example.com/api/v1/circles/c1/notifications/preference',
      'DELETE https://api.example.com/api/v1/circles/c1/messages/cm-1',
    ]);
  });
});
