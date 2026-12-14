import { createWebTokenStorage, createWebVisitorIdProvider, SnapShareApiClient } from '@snapshare/api-client';
import { appendQueryToken } from '@snapshare/shared';

const envBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

export const tokenStorage = createWebTokenStorage();
export const visitorIdProvider = createWebVisitorIdProvider();

export const api = new SnapShareApiClient({
  baseUrl: envBaseUrl,
  tokenStorage,
  visitorIdProvider,
  onUnauthorized: () => {
    window.dispatchEvent(new Event('snapshare:unauthorized'));
  },
});

export function resolveMediaUrl(path: string | null | undefined, token?: string | null): string {
  if (!path) return '';
  const withToken = token ? appendQueryToken(path, token) : path;
  return api.resolveUrl(withToken);
}

/**
 * Resolves a browser-displayable photo URL (`?type=display`), converting HEIC/HEIF
 * originals on the backend while leaving downloads untouched.
 */
export function resolveDisplayMediaUrl(
  path: string | null | undefined,
  token?: string | null
): string {
  if (!path) return '';
  const hasType = /[?&]type=/.test(path);
  const displayPath = hasType
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}type=display`;
  return resolveMediaUrl(displayPath, token);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
