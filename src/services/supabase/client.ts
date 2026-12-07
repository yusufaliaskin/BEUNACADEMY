import { AppState, Platform } from 'react-native';
import { focusManager } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  env,
  isPrivilegedSupabaseKey,
  isSecureSupabaseUrl,
  usableSupabaseKeyKind,
} from '@/config/env';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { handleNetworkAppStateChange } from './networkStatus';
import { createTimedFetch } from './timedFetch';

/**
 * Safe UTF-8 byte ceiling per SecureStore entry (platform limit is 2048 bytes).
 */
const MAX_CHUNK_BYTES = 1800;

/**
 * Upper bound for a trusted chunk manifest. A corrupt manifest must never drive an
 * unbounded read loop.
 */
const MAX_CHUNK_COUNT = 256;

/**
 * Bounded sweep used to delete orphaned chunks when the manifest is missing or
 * corrupt (SecureStore cannot enumerate keys). Auth sessions need 1-3 chunks in
 * practice, so a small bound keeps sign-out cheap while still removing residue.
 */
const ORPHAN_SWEEP_LIMIT = 32;

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const WEB_MEMORY_STORAGE_LIMIT = 64;

function createWebStorageAdapter(): StorageAdapter {
  const memory = new Map<string, string>();
  const storage = (): Storage | null => {
    try {
      return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
    } catch {
      return null;
    }
  };
  return {
    async getItem(key) {
      const store = storage();
      return store ? store.getItem(key) : (memory.get(key) ?? null);
    },
    async setItem(key, value) {
      const store = storage();
      if (store) {
        store.setItem(key, value);
        return;
      }
      if (!memory.has(key) && memory.size >= WEB_MEMORY_STORAGE_LIMIT) {
        const oldest = memory.keys().next().value;
        if (oldest !== undefined) memory.delete(oldest);
      }
      memory.set(key, value);
    },
    async removeItem(key) {
      const store = storage();
      if (store) store.removeItem(key);
      else memory.delete(key);
    },
  };
}

export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function splitUtf8Chunks(value: string, maxBytes: number): string[] {
  if (value.length === 0) return [''];
  const chunks: string[] = [];
  let start = 0;
  let currentBytes = 0;

  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    let charBytes = 1;
    let step = 1;
    if (code < 0x80) {
      charBytes = 1;
    } else if (code < 0x800) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      charBytes = 4;
      step = 2;
    } else {
      charBytes = 3;
    }

    if (currentBytes + charBytes > maxBytes && i > start) {
      chunks.push(value.slice(start, i));
      start = i;
      currentBytes = 0;
    }
    currentBytes += charBytes;
    if (step === 2) {
      i += 1;
    }
  }

  if (start < value.length) {
    chunks.push(value.slice(start));
  }
  return chunks;
}

function parseChunkManifest(raw: string | null | undefined): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as { count?: unknown };
    if (
      typeof parsed.count === 'number' &&
      Number.isInteger(parsed.count) &&
      parsed.count > 0 &&
      parsed.count <= MAX_CHUNK_COUNT
    ) {
      return parsed.count;
    }
  } catch {
    // Ignore malformed manifest: callers fall back to the unchunked value.
  }
  return 0;
}

/**
 * Creates a SecureStore-backed storage adapter that transparently chunks values
 * exceeding the 2048-byte native SecureStore limit. Never logs keys or values.
 *
 * Crash safety: the manifest is written last and removed first, so an interrupted
 * write can only lose the session (forcing re-authentication), never resurrect a
 * stale token from orphaned chunks.
 */
export function createChunkedSecureStoreAdapter(
  store: SecureStoreLike = SecureStore,
): StorageAdapter {
  const manifestKey = (key: string) => `${key}.__chunks`;
  const chunkKey = (key: string, index: number) => `${key}.__chunk_${index}`;

  const readValue = async (key: string): Promise<string | null> => {
    const value = await store.getItemAsync(key);
    return value ?? null;
  };

  const clearChunks = async (key: string, count: number): Promise<void> => {
    await store.deleteItemAsync(manifestKey(key));
    for (let i = 0; i < count; i++) {
      await store.deleteItemAsync(chunkKey(key, i));
    }
  };

  return {
    async getItem(key: string): Promise<string | null> {
      try {
        const count = parseChunkManifest(await store.getItemAsync(manifestKey(key)));
        if (count > 0) {
          const parts: string[] = [];
          for (let i = 0; i < count; i++) {
            const part = await store.getItemAsync(chunkKey(key, i));
            if (part === null || part === undefined) {
              // Incomplete or torn write: behave as "no session" instead of resuming
              // from a partial value.
              return null;
            }
            parts.push(part);
          }
          return parts.join('');
        }
        return await readValue(key);
      } catch {
        // Corrupt KeyStore entry or transient native read failure must not crash or hang startup.
        return null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      try {
        const prevCount = parseChunkManifest(await store.getItemAsync(manifestKey(key)));

        if (utf8ByteLength(value) <= MAX_CHUNK_BYTES) {
          // Remove the chunked representation *before* writing the compact value so a
          // crash cannot leave a manifest pointing at an older session.
          await clearChunks(key, prevCount);
          await store.setItemAsync(key, value);
          return;
        }

        const chunks = splitUtf8Chunks(value, MAX_CHUNK_BYTES);
        await store.deleteItemAsync(key);
        await clearChunks(key, Math.max(prevCount, 0));
        for (let i = 0; i < chunks.length; i++) {
          await store.setItemAsync(chunkKey(key, i), chunks[i]!);
        }
        await store.setItemAsync(manifestKey(key), JSON.stringify({ count: chunks.length }));
      } catch (caught) {
        const storageError = new Error(
          caught instanceof Error ? caught.message : 'SecureStore write failed',
        );
        storageError.name = 'StorageError';
        throw storageError;
      }
    },

    async removeItem(key: string): Promise<void> {
      const rawManifest = await store.getItemAsync(manifestKey(key));
      const prevCount = parseChunkManifest(rawManifest);
      const rawValue = await store.getItemAsync(key);
      await store.deleteItemAsync(key);
      await clearChunks(key, prevCount);
      // A usable manifest lists every chunk, so the exact deletes above suffice.
      // Sweep only when the manifest is corrupt, or when nothing at all is stored
      // (a chunked write may have crashed before its manifest was written).
      const needsSweep = prevCount === 0 && (rawManifest !== null || rawValue === null);
      if (needsSweep) {
        for (let i = 0; i < ORPHAN_SWEEP_LIMIT; i++) {
          await store.deleteItemAsync(chunkKey(key, i));
        }
      }
    },
  };
}

export interface SupabaseClientConfig {
  readonly url?: string;
  readonly anonKey?: string;
  readonly storage?: StorageAdapter;
}

/** Injectable AppState surface so auto-refresh scheduling is testable. */
export interface AppStateSource {
  readonly currentState?: string | null;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

let appStateSource: AppStateSource = AppState;

/**
 * Replaces the AppState observer used to schedule token refresh (test/host seam).
 * Passing `null` restores the React Native `AppState`.
 */
export function setSupabaseAppStateSource(source: AppStateSource | null): void {
  appStateSource = source ?? AppState;
}

function configError(
  code: AppError['code'],
  messageKey: string,
  safeMessage: string,
  causeCode: string,
): AppError {
  return new AppError({
    code,
    messageKey,
    safeMessage,
    retryable: false,
    causeCode,
  });
}

let cachedClient: SupabaseClient<Database> | null = null;
let cachedSignature: string | null = null;
let autoRefreshSubscription: { remove(): void } | null = null;
let transportEpoch = 0;

/** Current transport epoch used to isolate in-flight coalesced reads across account changes. */
export function getSupabaseTransportEpoch(): number {
  return transportEpoch;
}

/** Increments the transport epoch on account switch, logout, or client reset. */
export function bumpSupabaseTransportEpoch(): number {
  transportEpoch += 1;
  return transportEpoch;
}

function removeAutoRefreshSubscription(): void {
  autoRefreshSubscription?.remove();
  autoRefreshSubscription = null;
}

/**
 * React Native never starts Supabase's refresh ticker on its own (`autoRefreshToken`
 * is only honored by the browser visibility hook). Without this wiring the access
 * token silently expires while the app is foregrounded.
 */
function attachAutoRefresh(client: SupabaseClient<Database>): void {
  removeAutoRefreshSubscription();
  const apply = (state: string) => {
    if (state === 'background' || state === 'inactive' || state === 'extension') {
      focusManager.setFocused(false);
      void client.auth.stopAutoRefresh().catch(() => undefined);
      return;
    }
    focusManager.setFocused(true);
    handleNetworkAppStateChange(state);
    void client.auth.startAutoRefresh().catch(() => undefined);
  };
  apply(appStateSource.currentState ?? 'active');
  autoRefreshSubscription = appStateSource.addEventListener('change', apply);
}

/**
 * Returns a typed Supabase client configured with PKCE and SecureStore chunked storage.
 * Returns a typed AppError if the public environment is missing, insecure, or carries
 * a privileged credential.
 */
export function getSupabaseClient(
  config?: SupabaseClientConfig,
): Result<SupabaseClient<Database>> {
  const useAppEnv = config === undefined;
  // Partial overrides fall back to the validated environment per field.
  const url = (config?.url ?? env.EXPO_PUBLIC_SUPABASE_URL)?.trim();
  const publicKey = (config?.anonKey ?? env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    env.EXPO_PUBLIC_SUPABASE_ANON_KEY)?.trim();

  if (!url || !publicKey) {
    return err(
      configError(
        'NETWORK',
        'config.supabaseMissing',
        'Sunucu bağlantısı yapılandırılmamış.',
        'SUPABASE_ENV_MISSING',
      ),
    );
  }

  if (isPrivilegedSupabaseKey(publicKey)) {
    // Never build a client from a service_role/secret credential, and never echo it.
    return err(
      configError(
        'UNKNOWN',
        'config.supabasePrivilegedKey',
        'Sunucu yapılandırması güvenli olmadığı için bağlantı kurulmadı.',
        'SUPABASE_PRIVILEGED_KEY',
      ),
    );
  }

  if (!isSecureSupabaseUrl(url, env.EXPO_PUBLIC_APP_ENV)) {
    return err(
      configError(
        'UNKNOWN',
        'config.supabaseInsecureUrl',
        'Sunucu adresi güvenli değil.',
        'SUPABASE_INSECURE_URL',
      ),
    );
  }

  if (!usableSupabaseKeyKind(publicKey, url, env.EXPO_PUBLIC_APP_ENV)) {
    return err(configError(
      'UNKNOWN',
      'config.supabaseInvalidPublicKey',
      'Sunucu bağlantısı için geçerli bir yayınlanabilir anahtar gerekiyor.',
      'SUPABASE_INVALID_PUBLIC_KEY',
    ));
  }

  const signature = `${url}::${publicKey}`;
  if (useAppEnv && cachedClient && cachedSignature === signature) {
    return ok(cachedClient);
  }

  const storage = config?.storage ??
    (Platform.OS === 'web' ? createWebStorageAdapter() : createChunkedSecureStoreAdapter());
  const client = createClient<Database>(url, publicKey, {
    global: {
      fetch: createTimedFetch(30_000, undefined, {
        coalesceGets: true,
        maxGetRetries: 1,
        trackConnectivity: true,
        getEpoch: getSupabaseTransportEpoch,
      }),
    },
    auth: {
      storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });

  // Only the environment-derived client is memoized; ad-hoc configs (custom storage,
  // alternate URL/key) must never poison the app singleton cache.
  if (useAppEnv) {
    const previous = cachedClient;
    if (previous && previous !== client) {
      void previous.auth.dispose().catch(() => undefined);
    }
    cachedClient = client;
    cachedSignature = signature;
    attachAutoRefresh(client);
  }

  return ok(client);
}

/** Resets the memoized client (tests/HMR) and releases its background resources. */
export function resetSupabaseClientCache(): void {
  removeAutoRefreshSubscription();
  bumpSupabaseTransportEpoch();
  focusManager.setFocused(undefined);
  const previous = cachedClient;
  cachedClient = null;
  cachedSignature = null;
  if (previous) {
    void previous.auth.dispose().catch(() => undefined);
  }
}
