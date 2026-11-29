export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface TokenStorage {
  getTokens(): Promise<TokenPair | null>;
  setTokens(tokens: TokenPair): Promise<void>;
  clearTokens(): Promise<void>;
}

const DEFAULT_STORAGE_KEY = 'snapshare.auth.tokens';

/** Safe in-memory storage fallback (also ideal for unit tests). */
export class MemoryTokenStorage implements TokenStorage {
  private tokens: TokenPair | null = null;

  async getTokens(): Promise<TokenPair | null> {
    return this.tokens;
  }

  async setTokens(tokens: TokenPair): Promise<void> {
    this.tokens = tokens;
  }

  async clearTokens(): Promise<void> {
    this.tokens = null;
  }
}

/** Browser localStorage-backed TokenStorage with SSR/private-mode guard. */
export function createWebTokenStorage(key: string = DEFAULT_STORAGE_KEY): TokenStorage {
  const memoryFallback = new MemoryTokenStorage();

  return {
    async getTokens() {
      if (typeof window === 'undefined' || !window.localStorage) {
        return memoryFallback.getTokens();
      }
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<TokenPair>;
        if (!parsed.accessToken || !parsed.refreshToken) return null;
        return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
      } catch {
        return memoryFallback.getTokens();
      }
    },

    async setTokens(tokens: TokenPair) {
      await memoryFallback.setTokens(tokens);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(key, JSON.stringify(tokens));
        } catch {
          // Ignore quota errors
        }
      }
    },

    async clearTokens() {
      await memoryFallback.clearTokens();
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore storage errors
        }
      }
    },
  };
}
