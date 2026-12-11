export type ParsedSnapShareDestination =
  | { kind: 'gallery'; code: string; photoId?: string | null }
  | { kind: 'join'; inviteCode: string }
  | { kind: 'group'; occasionId: string }
  | { kind: 'circle'; circleId: string; tab?: string | null }
  | { kind: 'circleJoin'; inviteCode: string }
  | { kind: 'delivery'; code: string; deliveryId: string };

/**
 * Parse a scanned QR payload, SnapShare HTTPS link, snapshare:// URI, or raw 8-char access code
 * into a concrete mobile route destination.
 */
export function parseSnapShareInput(rawInput: string): ParsedSnapShareDestination | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare access code (e.g. A7K9M2P4)
  if (/^[A-Za-z0-9]{4,16}$/.test(trimmed)) {
    return { kind: 'gallery', code: trimmed.toUpperCase() };
  }

  let normalized = trimmed;
  if (normalized.startsWith('/')) {
    normalized = `https://snapshare.local${normalized}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const parsed = new URL(normalized);
    // For snapshare://gallery/CODE, URL treats "gallery" as hostname on non-http schemes
    const rawSegments =
      parsed.protocol === 'snapshare:' && parsed.hostname
        ? [parsed.hostname, ...parsed.pathname.split('/').filter(Boolean)]
        : parsed.pathname.split('/').filter(Boolean);

    if (rawSegments[0] === 'gallery' && rawSegments[1]) {
      const code = rawSegments[1].trim().toUpperCase();
      if (rawSegments[2] === 'delivery' && rawSegments[3]) {
        return { kind: 'delivery', code, deliveryId: rawSegments[3].trim() };
      }
      const photoId = parsed.searchParams.get('photo');
      return { kind: 'gallery', code, photoId };
    }

    if (rawSegments[0] === 'circles' && rawSegments[1] === 'join' && rawSegments[2]) {
      return { kind: 'circleJoin', inviteCode: rawSegments[2].trim().toUpperCase() };
    }

    if (rawSegments[0] === 'circles' && rawSegments[1]) {
      const tab = parsed.searchParams.get('tab');
      return tab
        ? { kind: 'circle', circleId: rawSegments[1].trim(), tab }
        : { kind: 'circle', circleId: rawSegments[1].trim() };
    }

    if (rawSegments[0] === 'join' && rawSegments[1]) {
      return { kind: 'join', inviteCode: rawSegments[1].trim().toUpperCase() };
    }

    if (rawSegments[0] === 'groups' && rawSegments[1]) {
      return { kind: 'group', occasionId: rawSegments[1].trim() };
    }
  } catch {
    return null;
  }

  return null;
}

export function destinationToHref(dest: ParsedSnapShareDestination): string {
  switch (dest.kind) {
    case 'gallery':
      return dest.photoId
        ? `/gallery/${encodeURIComponent(dest.code)}?photo=${encodeURIComponent(dest.photoId)}`
        : `/gallery/${encodeURIComponent(dest.code)}`;
    case 'delivery':
      return `/gallery/${encodeURIComponent(dest.code)}/delivery/${encodeURIComponent(dest.deliveryId)}`;
    case 'join':
      return `/join/${encodeURIComponent(dest.inviteCode)}`;
    case 'group':
      return `/groups/${encodeURIComponent(dest.occasionId)}`;
    case 'circleJoin':
      return `/circles/join/${encodeURIComponent(dest.inviteCode)}`;
    case 'circle':
      return dest.tab
        ? `/circles/${encodeURIComponent(dest.circleId)}?tab=${encodeURIComponent(dest.tab)}`
        : `/circles/${encodeURIComponent(dest.circleId)}`;
  }
}
