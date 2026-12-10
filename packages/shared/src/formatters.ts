import { HEX_COLOR_REGEX } from './constants';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatEventDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_REGEX.test(value.trim());
}

export function getInitials(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return initials || 'S';
}

export function appendQueryToken(urlPath: string, token?: string | null): string {
  if (!token) return urlPath;
  const separator = urlPath.includes('?') ? '&' : '?';
  return `${urlPath}${separator}token=${encodeURIComponent(token)}`;
}

export function toDateInputValue(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toTimeInputValue(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function combineDateAndTimeToIso(dateYmd: string, timeHm = '18:00'): string {
  const [y, m, d] = dateYmd.split('-').map((v) => Number.parseInt(v, 10));
  const [hh, mm] = (timeHm || '18:00').split(':').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) {
    return new Date().toISOString();
  }
  const safeH = Number.isFinite(hh) ? hh : 18;
  const safeM = Number.isFinite(mm) ? mm : 0;
  return new Date(y, m - 1, d, safeH, safeM, 0, 0).toISOString();
}

export function shiftTimeHm(timeHm: string, deltaMinutes: number): string {
  const [hh, mm] = (timeHm || '18:00').split(':').map((v) => Number.parseInt(v, 10));
  const total = Math.max(0, Math.min(23 * 60 + 59, (hh || 0) * 60 + (mm || 0) + deltaMinutes));
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

export function formatEventDateTime(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const datePart = parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const timePart = parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} · ${timePart}`;
}

export function computeExpiryIso(
  occasionDateOrYmd: string,
  durationDays: number | null | undefined
): string | null {
  if (durationDays === null || durationDays === undefined || !Number.isFinite(durationDays) || durationDays < 1) {
    return null;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(occasionDateOrYmd)
    ? `${occasionDateOrYmd}T12:00:00Z`
    : occasionDateOrYmd;
  const base = new Date(normalized);
  if (Number.isNaN(base.getTime())) return null;
  const ms = base.getTime() + Math.round(durationDays) * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

export function formatExpiryCountdown(
  expiresAtIso: string | null | undefined,
  isExpired?: boolean,
  now: Date = new Date()
): string | null {
  if (!expiresAtIso) return null;
  const expiresAt = new Date(expiresAtIso);
  if (Number.isNaN(expiresAt.getTime())) return null;
  const diffMs = expiresAt.getTime() - now.getTime();
  if (isExpired || diffMs <= 0) return 'Expired';
  const diffHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (diffHours < 24) {
    return `${diffHours}h left`;
  }
  const diffDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return `${diffDays}d left`;
}

export function formatChatTime(isoDate: string, now: Date = new Date()): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();
  const timePart = parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (sameDay) return timePart;
  const dayPart = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${dayPart} · ${timePart}`;
}

export function buildGoogleMapsUrl(venue: {
  venueName?: string | null;
  venueAddress?: string | null;
  venueLat?: number | null;
  venueLng?: number | null;
  venuePlaceId?: string | null;
}): string | null {
  const { venueName, venueAddress, venueLat, venueLng, venuePlaceId } = venue;
  if (
    typeof venueLat === 'number' &&
    Number.isFinite(venueLat) &&
    typeof venueLng === 'number' &&
    Number.isFinite(venueLng)
  ) {
    let url = `https://www.google.com/maps/search/?api=1&query=${venueLat.toFixed(6)},${venueLng.toFixed(6)}`;
    if (venuePlaceId?.trim()) {
      url += `&query_place_id=${encodeURIComponent(venuePlaceId.trim())}`;
    }
    return url;
  }

  const cleanName = (venueName ?? '').trim();
  const cleanAddr = (venueAddress ?? '').trim();
  let queryText = '';
  if (cleanName && cleanAddr) {
    if (cleanAddr.toLowerCase().includes(cleanName.toLowerCase())) {
      queryText = cleanAddr;
    } else if (cleanName.toLowerCase().includes(cleanAddr.toLowerCase())) {
      queryText = cleanName;
    } else {
      queryText = `${cleanName}, ${cleanAddr}`;
    }
  } else {
    queryText = cleanName || cleanAddr;
  }

  if (!queryText) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;
}

export function buildOsmEmbedUrl(lat: number, lng: number, delta = 0.008): string {
  const left = (lng - delta).toFixed(6);
  const bottom = (lat - delta).toFixed(6);
  const right = (lng + delta).toFixed(6);
  const top = (lat + delta).toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${left}%2C${bottom}%2C${right}%2C${top}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lng.toFixed(6)}`;
}
