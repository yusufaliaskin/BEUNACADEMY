import { Platform } from 'react-native';
import type { AuthSession } from '@/contracts';

/**
 * Non-secret session snapshot used only to keep an already-authenticated user
 * inside the app while the network is unavailable. Tokens are never stored here;
 * Supabase's own SecureStore adapter owns them.
 */
const CACHE_KEY = 'beun.auth.last_session.v1';

export interface SessionSnapshot {
  readonly user: {
    readonly id: string;
    readonly email: string | null;
    readonly emailConfirmedAt: string | null;
    readonly createdAt: string | null;
    readonly providers: readonly string[];
  };
  readonly expiresAtUnixSeconds: number;
  readonly savedAtUnixSeconds: number;
}

export interface SessionCacheStore {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
}

let webMemoryFallback: string | null = null;
let storeOverride: SessionCacheStore | null = null;

/** Test/host seam that bypasses the native module. */
export function __setSessionCacheStoreForTests(store: SessionCacheStore | null): void {
  storeOverride = store;
}

async function readRaw(): Promise<string | null> {
  if (storeOverride) return storeOverride.read();
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(CACHE_KEY) ?? webMemoryFallback;
    } catch {
      return webMemoryFallback;
    }
  }
  try {
    const SecureStore = await import('expo-secure-store');
    return await SecureStore.getItemAsync(CACHE_KEY);
  } catch {
    return null;
  }
}

async function writeRaw(value: string): Promise<void> {
  if (storeOverride) {
    await storeOverride.write(value);
    return;
  }
  if (Platform.OS === 'web') {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(CACHE_KEY, value);
      } else {
        webMemoryFallback = value;
      }
    } catch {
      webMemoryFallback = value;
    }
    return;
  }
  try {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(CACHE_KEY, value);
  } catch {
    // Best effort: a missing cache only means offline restore is unavailable.
  }
}

async function deleteRaw(): Promise<void> {
  webMemoryFallback = null;
  if (storeOverride) {
    await storeOverride.remove();
    return;
  }
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.removeItem(CACHE_KEY);
    } catch {
      // Ignore storage failures.
    }
    return;
  }
  try {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.deleteItemAsync(CACHE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function isSnapshot(value: unknown): value is SessionSnapshot {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const user = record.user as Record<string, unknown> | undefined;
  return Boolean(
    user &&
      typeof user.id === 'string' &&
      user.id.length > 0 &&
      (user.email === null || typeof user.email === 'string') &&
      Array.isArray(user.providers) &&
      typeof record.expiresAtUnixSeconds === 'number',
  );
}

export async function writeCachedSession(
  session: AuthSession,
  savedAtUnixSeconds = Math.floor(Date.now() / 1000),
): Promise<void> {
  const snapshot: SessionSnapshot = {
    user: {
      id: session.user.id,
      email: session.user.email,
      emailConfirmedAt: session.user.emailConfirmedAt ?? null,
      createdAt: session.user.createdAt ?? null,
      providers: [...(session.user.providers ?? [])],
    },
    expiresAtUnixSeconds: session.expiresAtUnixSeconds,
    savedAtUnixSeconds,
  };
  await writeRaw(JSON.stringify(snapshot));
}

export async function readCachedSession(): Promise<AuthSession | null> {
  const raw = await readRaw();
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isSnapshot(parsed)) return null;
    return {
      user: {
        id: parsed.user.id,
        email: parsed.user.email ?? null,
        emailConfirmedAt: parsed.user.emailConfirmedAt ?? null,
        createdAt: parsed.user.createdAt ?? null,
        providers: [...(parsed.user.providers ?? [])],
      },
      expiresAtUnixSeconds: parsed.expiresAtUnixSeconds,
      isOfflineCached: true,
    };
  } catch {
    return null;
  }
}

export async function clearCachedSession(): Promise<void> {
  await deleteRaw();
}
