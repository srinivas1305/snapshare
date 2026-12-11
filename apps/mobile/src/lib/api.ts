import { SnapShareApiClient } from '@snapshare/api-client';
import { appendQueryToken } from '@snapshare/shared';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { createMobileTokenStorage, getMobileVisitorId, hydrateVisitorId } from './storage';

const DEFAULT_API_BASE = 'https://snapshare-production-135.up.railway.app';
const DEFAULT_WEB_BASE = 'https://snapshare-v2-web.vercel.app';

export function resolveApiBaseUrl(): string {
  const configured = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim();
  return (configured || DEFAULT_API_BASE).replace(/\/+$/, '');
}

export function resolveWebBaseUrl(): string {
  const configured = (process.env.EXPO_PUBLIC_WEB_BASE_URL || '').trim();
  return (configured || DEFAULT_WEB_BASE).replace(/\/+$/, '');
}

const unauthorizedListeners = new Set<() => void>();

export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export const tokenStorage = createMobileTokenStorage();
void hydrateVisitorId();

export const api = new SnapShareApiClient({
  baseUrl: resolveApiBaseUrl(),
  tokenStorage,
  visitorIdProvider: getMobileVisitorId,
  onUnauthorized: () => {
    for (const listener of unauthorizedListeners) {
      listener();
    }
  },
});

export function resolveMediaUrl(path: string | null | undefined, token?: string | null): string {
  if (!path) return '';
  const withToken = token ? appendQueryToken(path, token) : path;
  return api.resolveUrl(withToken);
}

/**
 * Download a full-resolution or matched image directly to the device Photos library
 * (or open the native share sheet fallback if Photos write permission is denied).
 */
export async function saveImageToDevice(
  remoteUrl: string,
  fileName: string
): Promise<'library' | 'shared'> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'snapshare-photo.jpg';
  const targetDir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
  const localUri = `${targetDir}${Date.now()}-${safeName}`;

  const downloaded = await FileSystem.downloadAsync(remoteUrl, localUri);
  if (downloaded.status < 200 || downloaded.status >= 300) {
    throw new Error(`Download failed (${downloaded.status})`);
  }

  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (perm.granted) {
    await MediaLibrary.saveToLibraryAsync(downloaded.uri);
    return 'library';
  }

  if (Platform.OS !== 'web' && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(downloaded.uri, {
      dialogTitle: 'Save or share photo',
    });
    return 'shared';
  }

  throw new Error('Photos permission is required to save this image');
}
