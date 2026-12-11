import AsyncStorage from '@react-native-async-storage/async-storage';
import { MemoryTokenStorage, type TokenPair, type TokenStorage } from '@snapshare/api-client';
import * as SecureStore from 'expo-secure-store';

const TOKENS_KEY = 'snapshare.auth.tokens';
const VISITOR_KEY = 'snapshare.visitor.id';

function randomToken(len = 24): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Hardware-backed JWT token storage using Expo SecureStore (iOS Keychain / Android Keystore)
 * with an automatic in-memory fallback for non-native test runtimes.
 */
export function createMobileTokenStorage(): TokenStorage {
  const fallback = new MemoryTokenStorage();

  return {
    async getTokens(): Promise<TokenPair | null> {
      try {
        const raw = await SecureStore.getItemAsync(TOKENS_KEY);
        if (!raw) return await fallback.getTokens();
        const parsed = JSON.parse(raw) as Partial<TokenPair>;
        if (!parsed.accessToken || !parsed.refreshToken) return null;
        return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
      } catch {
        return fallback.getTokens();
      }
    },

    async setTokens(tokens: TokenPair): Promise<void> {
      await fallback.setTokens(tokens);
      try {
        await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
      } catch {
        // Safe fallback when SecureStore isn't available (e.g., web SSR/tests)
      }
    },

    async clearTokens(): Promise<void> {
      await fallback.clearTokens();
      try {
        await SecureStore.deleteItemAsync(TOKENS_KEY);
      } catch {
        // Ignore SecureStore availability errors
      }
    },
  };
}

let cachedVisitorId = `m_${randomToken(20)}`;
let visitorHydrated = false;

export async function hydrateVisitorId(): Promise<string> {
  if (visitorHydrated) return cachedVisitorId;
  try {
    const stored = await AsyncStorage.getItem(VISITOR_KEY);
    if (stored && /^[A-Za-z0-9_-]{8,80}$/.test(stored)) {
      cachedVisitorId = stored;
    } else {
      await AsyncStorage.setItem(VISITOR_KEY, cachedVisitorId);
    }
  } catch {
    // Keep memory visitor id on storage errors
  } finally {
    visitorHydrated = true;
  }
  return cachedVisitorId;
}

export function getMobileVisitorId(): string {
  return cachedVisitorId;
}
