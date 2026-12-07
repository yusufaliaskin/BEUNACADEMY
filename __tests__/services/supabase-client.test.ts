import {
  createChunkedSecureStoreAdapter,
  type SecureStoreLike,
  type StorageAdapter,
} from '@/services/supabase/client';

type ClientModule = typeof import('@/services/supabase/client');

const ENV_KEYS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_APP_ENV',
] as const;

type EnvKey = (typeof ENV_KEYS)[number];

class FakeSecureStore implements SecureStoreLike {
  readonly values = new Map<string, string>();

  getItemAsync = jest.fn(async (key: string): Promise<string | null> => {
    return this.values.get(key) ?? null;
  });

  setItemAsync = jest.fn(async (key: string, value: string): Promise<void> => {
    this.values.set(key, value);
  });

  deleteItemAsync = jest.fn(async (key: string): Promise<void> => {
    this.values.delete(key);
  });
}

function makeMemoryStorage(): StorageAdapter {
  const values = new Map<string, string>();
  return {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value);
    },
    removeItem: async (key) => {
      values.delete(key);
    },
  };
}

function base64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

/** Builds a JWT-shaped value; only the payload claim is read by the guards. */
function makeJwt(payload: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  return `${header}.${base64Url(JSON.stringify(payload))}.fake-signature`;
}

/**
 * Loads a fresh copy of env + client modules with a controlled process env so the
 * memoized singleton can be exercised exactly like a real build.
 */
function loadIsolated(values: Partial<Record<EnvKey, string | undefined>>): ClientModule {
  const previous = ENV_KEYS.map((key) => [key, process.env[key]] as const);
  let clientModule: ClientModule | null = null;

  jest.isolateModules(() => {
    for (const key of ENV_KEYS) {
      const next = values[key];
      if (typeof next === 'string') {
        process.env[key] = next;
      } else {
        delete process.env[key];
      }
    }
    clientModule = jest.requireActual<ClientModule>('@/services/supabase/client');
  });

  for (const [key, value] of previous) {
    if (typeof value === 'string') {
      process.env[key] = value;
    } else {
      delete process.env[key];
    }
  }

  if (!clientModule) throw new Error('Failed to load isolated Supabase client module');
  return clientModule;
}

const DISJUNCT_QUERY = new URLSearchParams({
  'select': 'id,title',
  'order': 'title.asc',
  'note': 'ıİşŞğĞüÜöÖçÇ kurs içeriği 🚀📚',
}).toString();

function chunkKeys(store: FakeSecureStore): string[] {
  return [...store.values.keys()].filter((key) => key.includes('.__chunk_'));
}

describe('chunked SecureStore adapter', () => {
  it('round-trips a UTF-8 value larger than the native limit without splitting characters', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    const value = `{"session":"${'ıİşŞğĞüÜöÖçÇ🚀'.repeat(220)}","q":"${DISJUNCT_QUERY}"}`;

    expect(Buffer.byteLength(value, 'utf8')).toBeGreaterThan(1800);

    await adapter.setItem('sb-auth-token', value);

    expect(await adapter.getItem('sb-auth-token')).toBe(value);
    expect(store.values.has('sb-auth-token')).toBe(false);
    expect(store.values.has('sb-auth-token.__chunks')).toBe(true);

    const chunks = chunkKeys(store).map((key) => store.values.get(key) ?? '');
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(Buffer.byteLength(chunk, 'utf8')).toBeLessThanOrEqual(1800);
      expect(chunk.isWellFormed()).toBe(true);
    }
    expect(chunks.join('')).toBe(value);
  });

  it('keeps a value of exactly the chunk ceiling in a single entry', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    const value = 'a'.repeat(1800);

    await adapter.setItem('token', value);

    expect(store.values.get('token')).toBe(value);
    expect(store.values.has('token.__chunks')).toBe(false);
  });

  it('deletes old chunks when a large value shrinks back to a single entry', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    await adapter.setItem('sb-auth-token', 'x'.repeat(6000));
    expect(chunkKeys(store).length).toBeGreaterThan(1);

    await adapter.setItem('sb-auth-token', 'short-session');

    expect(await adapter.getItem('sb-auth-token')).toBe('short-session');
    expect(store.values.has('sb-auth-token.__chunks')).toBe(false);
    expect(chunkKeys(store)).toEqual([]);
  });

  it('drops surplus chunks when a chunked value shrinks but stays chunked', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    await adapter.setItem('sb-auth-token', 'y'.repeat(9000));
    const before = chunkKeys(store).length;

    await adapter.setItem('sb-auth-token', 'z'.repeat(2500));

    expect(chunkKeys(store).length).toBeLessThan(before);
    expect(await adapter.getItem('sb-auth-token')).toBe('z'.repeat(2500));
  });

  it('removes the value, manifest and every chunk on removeItem', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    await adapter.setItem('sb-auth-token', 'w'.repeat(5000));

    await adapter.removeItem('sb-auth-token');

    expect(await adapter.getItem('sb-auth-token')).toBeNull();
    expect([...store.values.keys()]).toEqual([]);
  });

  it('treats a corrupt manifest as "unchunked value" instead of throwing', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    store.values.set('sb-auth-token.__chunks', '{not-json');
    store.values.set('sb-auth-token', 'plain-session');

    expect(await adapter.getItem('sb-auth-token')).toBe('plain-session');

    await adapter.setItem('sb-auth-token', 'y'.repeat(4000));
    expect(await adapter.getItem('sb-auth-token')).toBe('y'.repeat(4000));
  });

  it('never loops on an implausible manifest count', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    store.values.set('sb-auth-token.__chunks', JSON.stringify({ count: 1_000_000 }));
    store.values.set('sb-auth-token.__chunk_0', 'stale');
    store.values.set('sb-auth-token', 'plain-session');

    expect(await adapter.getItem('sb-auth-token')).toBe('plain-session');
    expect(store.getItemAsync).not.toHaveBeenCalledWith('sb-auth-token.__chunk_1_000_000');
  });

  it('returns null when a declared chunk is missing (torn write)', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    store.values.set('sb-auth-token.__chunks', JSON.stringify({ count: 3 }));
    store.values.set('sb-auth-token.__chunk_0', 'partial');

    expect(await adapter.getItem('sb-auth-token')).toBeNull();
  });

  it('sweeps orphaned chunks on removeItem when the manifest is unreadable', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    store.values.set('sb-auth-token.__manifest_garbage', 'noise');
    for (let i = 0; i < 4; i += 1) {
      store.values.set(`sb-auth-token.__chunk_${i}`, `secret-fragment-${i}`);
    }

    await adapter.removeItem('sb-auth-token');

    expect(chunkKeys(store)).toEqual([]);
  });

  it('handles empty and short values without creating a manifest', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);

    await adapter.setItem('empty', '');
    expect(await adapter.getItem('empty')).toBe('');

    await adapter.setItem('short', 'abc');
    expect(await adapter.getItem('short')).toBe('abc');
    expect(store.values.has('short.__chunks')).toBe(false);
  });

  it('skips the orphan sweep when a plain value was stored', async () => {
    const store = new FakeSecureStore();
    const adapter = createChunkedSecureStoreAdapter(store);
    await adapter.setItem('sb-auth-token', 'small-session');
    store.deleteItemAsync.mockClear();

    await adapter.removeItem('sb-auth-token');

    // Only the plain entry and its (absent) manifest are touched; no speculative
    // chunk deletions.
    const deletedKeys = store.deleteItemAsync.mock.calls.map(([key]) => key);
    expect(deletedKeys).toEqual(['sb-auth-token', 'sb-auth-token.__chunks']);
  });
});

describe('privileged credential rejection', () => {
  const url = 'https://example.supabase.co';

  it('refuses sb_secret_ keys and never echoes the secret', () => {
    const { getSupabaseClient } = loadIsolated({});
    const secret = 'sb_secret_FAKE_NOT_A_REAL_KEY_0001';
    const result = getSupabaseClient({ url, anonKey: secret });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('UNKNOWN');
    expect(result.error.messageKey).toBe('config.supabasePrivilegedKey');
    expect(result.error.causeCode).toBe('SUPABASE_PRIVILEGED_KEY');
    expect(result.error.retryable).toBe(false);
    const serialized = JSON.stringify(result.error.toJSON());
    expect(serialized).not.toContain('sb_secret_');
    expect(serialized).not.toContain(secret);
  });

  it('refuses a JWT whose payload role is service_role', () => {
    const { getSupabaseClient } = loadIsolated({});
    const serviceJwt = makeJwt({ iss: 'supabase', role: 'service_role', ref: 'demo' });
    const result = getSupabaseClient({ url, anonKey: serviceJwt });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.causeCode).toBe('SUPABASE_PRIVILEGED_KEY');
    expect(JSON.stringify(result.error.toJSON())).not.toContain(serviceJwt.slice(0, 24));
  });

  it('refuses management tokens prefixed with sbp_', () => {
    const { getSupabaseClient } = loadIsolated({});
    const result = getSupabaseClient({ url, anonKey: 'sbp_FAKE_MANAGEMENT_TOKEN' });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.causeCode).toBe('SUPABASE_PRIVILEGED_KEY');
  });

  it('accepts a hosted publishable key and a development loopback anon JWT', () => {
    const publishable = loadIsolated({}).getSupabaseClient({
      url,
      anonKey: 'sb_publishable_FAKE_PUBLIC_KEY',
    });
    expect(publishable.ok).toBe(true);

    const anon = loadIsolated({}).getSupabaseClient({
      url: 'http://localhost:54321',
      anonKey: makeJwt({ iss: 'supabase', role: 'anon', ref: 'demo' }),
    });
    expect(anon.ok).toBe(true);
  });

  it.each([makeJwt({ role: 'anon' }), 'opaque-key', 'sb_publishable_'])(
    'rejects a hosted client override without a publishable key',
    (key) => {
      const result = loadIsolated({}).getSupabaseClient({ url, anonKey: key });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.causeCode).toBe('SUPABASE_INVALID_PUBLIC_KEY');
    },
  );

  it('rejects plain http endpoints and reports missing configuration', () => {
    const { getSupabaseClient } = loadIsolated({});
    const insecure = getSupabaseClient({
      url: 'http://example.supabase.co',
      anonKey: 'sb_publishable_FAKE_PUBLIC_KEY',
    });
    expect(insecure.ok).toBe(false);
    if (!insecure.ok) {
      expect(insecure.error.causeCode).toBe('SUPABASE_INSECURE_URL');
    }

    const missing = getSupabaseClient({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.causeCode).toBe('SUPABASE_ENV_MISSING');
    }
  });

  it('rejects a privileged key supplied through the process env', () => {
    const mod = loadIsolated({
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_FAKE_ENV_KEY_0002',
    });

    const result = mod.getSupabaseClient();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.causeCode).toBe('SUPABASE_ENV_MISSING');
    }
  });
});

describe('singleton contract', () => {
  const envValues = {
    EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_FAKE_PUBLIC_KEY',
    EXPO_PUBLIC_APP_ENV: 'production',
  } as const;

  it('returns the same instance for the same environment and rotates after reset', () => {
    const mod = loadIsolated(envValues);
    const first = mod.getSupabaseClient();
    const second = mod.getSupabaseClient();

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.data).toBe(first.data);

    mod.resetSupabaseClientCache();

    const third = mod.getSupabaseClient();
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.data).not.toBe(first.data);
    mod.resetSupabaseClientCache();
  });

  it('never caches a client built with custom storage', () => {
    const mod = loadIsolated(envValues);
    const storage = makeMemoryStorage();

    const withStorageA = mod.getSupabaseClient({ storage });
    const withStorageB = mod.getSupabaseClient({ storage });
    const fromEnv = mod.getSupabaseClient();

    expect(withStorageA.ok && withStorageB.ok && fromEnv.ok).toBe(true);
    if (!withStorageA.ok || !withStorageB.ok || !fromEnv.ok) return;
    expect(withStorageA.data).not.toBe(withStorageB.data);
    expect(withStorageA.data).not.toBe(fromEnv.data);
    mod.resetSupabaseClientCache();
  });

  it('does not let an ad-hoc url/key override the memoized environment client', () => {
    const mod = loadIsolated(envValues);
    const fromEnvFirst = mod.getSupabaseClient();
    expect(fromEnvFirst.ok).toBe(true);
    if (!fromEnvFirst.ok) return;

    const adHoc = mod.getSupabaseClient({
      url: 'https://other.supabase.co',
      anonKey: 'sb_publishable_FAKE_OTHER_KEY',
    });
    expect(adHoc.ok).toBe(true);
    if (!adHoc.ok) return;
    expect(adHoc.data).not.toBe(fromEnvFirst.data);

    const fromEnvAgain = mod.getSupabaseClient();
    expect(fromEnvAgain.ok).toBe(true);
    if (!fromEnvAgain.ok) return;
    expect(fromEnvAgain.data).toBe(fromEnvFirst.data);
    mod.resetSupabaseClientCache();
  });

  it('wires one AppState listener for token refresh and removes it on reset', () => {
    const mod = loadIsolated(envValues);
    const listeners: ((state: string) => void)[] = [];
    let removed = 0;
    mod.setSupabaseAppStateSource({
      currentState: 'active',
      addEventListener: (_type, listener) => {
        listeners.push(listener);
        return {
          remove: () => {
            removed += 1;
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          },
        };
      },
    });

    const first = mod.getSupabaseClient();
    const second = mod.getSupabaseClient();
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    // One memoized instance -> exactly one subscription (no listener leak).
    expect(listeners).toHaveLength(1);

    const startSpy = jest.spyOn(second.data.auth, 'startAutoRefresh');
    const stopSpy = jest.spyOn(second.data.auth, 'stopAutoRefresh');

    listeners[0]?.('background');
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).not.toHaveBeenCalled();

    listeners[0]?.('active');
    expect(startSpy).toHaveBeenCalledTimes(1);

    mod.resetSupabaseClientCache();
    expect(listeners).toHaveLength(0);
    expect(removed).toBe(1);
    mod.setSupabaseAppStateSource(null);
  });

  it('syncs TanStack focusManager, clears stale native offline state on active, and rotates transport epoch on reset', () => {
    const previous = ENV_KEYS.map((key) => [key, process.env[key]] as const);
    let mod!: ClientModule;
    let focusManager!: typeof import('@tanstack/react-query').focusManager;
    let netMod!: typeof import('@/services/supabase/networkStatus');
    const envOverride: Partial<Record<EnvKey, string | undefined>> = envValues;
    jest.isolateModules(() => {
      for (const key of ENV_KEYS) {
        const next = envOverride[key];
        if (typeof next === 'string') process.env[key] = next;
        else delete process.env[key];
      }
      mod = jest.requireActual<ClientModule>('@/services/supabase/client');
      focusManager = jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query').focusManager;
      netMod = jest.requireActual<typeof import('@/services/supabase/networkStatus')>('@/services/supabase/networkStatus');
    });
    for (const [key, value] of previous) {
      if (typeof value === 'string') process.env[key] = value;
      else delete process.env[key];
    }

    const listeners: ((state: string) => void)[] = [];
    mod.setSupabaseAppStateSource({
      currentState: 'active',
      addEventListener: (_type, listener) => {
        listeners.push(listener);
        return { remove: jest.fn() };
      },
    });

    const epochBefore = mod.getSupabaseTransportEpoch();
    const res = mod.getSupabaseClient();
    expect(res.ok).toBe(true);
    expect(focusManager.isFocused()).toBe(true);

    netMod.recordNetworkFailure();
    listeners[0]?.('background');
    expect(focusManager.isFocused()).toBe(false);

    listeners[0]?.('active');
    expect(focusManager.isFocused()).toBe(true);
    expect(netMod.isNetworkOnline()).toBe(true);

    mod.resetSupabaseClientCache();
    expect(mod.getSupabaseTransportEpoch()).toBeGreaterThan(epochBefore);
    mod.setSupabaseAppStateSource(null);
    netMod.resetNetworkStatusForTests();
  });
});
