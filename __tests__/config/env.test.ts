import {
  classifySupabasePublicKey,
  isPrivilegedSupabaseKey,
  isSecureSupabaseUrl,
  isSupabaseConfigured,
  parseEnv,
  resolveSupabasePublicConfig,
} from '@/config/env';

function base64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function makeJwt(payload: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  return `${header}.${base64Url(JSON.stringify(payload))}.fake-signature`;
}

const SHARED_URL = 'https://example.supabase.co';

describe('public Supabase environment adapter', () => {
  it('accepts the shared publishable key name for the client key', () => {
    const parsed = parseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://uyallpcykygkdcezpgym.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_value',
    });
    expect(parsed.EXPO_PUBLIC_SUPABASE_URL).toBe('https://uyallpcykygkdcezpgym.supabase.co');
    expect(parsed.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBe('sb_publishable_test_value');
  });

  it('keeps the explicit legacy variable available to local callers and rejects malformed URLs', () => {
    const anon = makeJwt({ role: 'anon' });
    const parsed = parseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://uyallpcykygkdcezpgym.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: anon,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_current',
    });
    expect(parsed.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBe(anon);
    expect(() => parseEnv({ EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'opaque-key' })).toThrow(/key format/);
    expect(() => parseEnv({ EXPO_PUBLIC_SUPABASE_URL: 'not-a-url' })).toThrow();
  });

  it('trims surrounding whitespace from URLs and keys', () => {
    const parsed = parseEnv({
      EXPO_PUBLIC_SUPABASE_URL: `  ${SHARED_URL}  `,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '  sb_publishable_padded  ',
      EXPO_PUBLIC_APP_ENV: ' production ',
    });

    expect(parsed.EXPO_PUBLIC_SUPABASE_URL).toBe(SHARED_URL);
    expect(parsed.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBe('sb_publishable_padded');
    expect(parsed.EXPO_PUBLIC_APP_ENV).toBe('production');
  });

  it('treats blank values as absent', () => {
    const parsed = parseEnv({
      EXPO_PUBLIC_SUPABASE_URL: '   ',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: '   ',
    });

    expect(parsed.EXPO_PUBLIC_SUPABASE_URL).toBeUndefined();
    expect(parsed.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBeUndefined();
    expect(isSupabaseConfigured(parsed)).toBe(false);
  });
});

describe('URL transport policy', () => {
  it('requires https outside local development', () => {
    expect(isSecureSupabaseUrl('https://example.supabase.co', 'production')).toBe(true);
    expect(isSecureSupabaseUrl('http://example.supabase.co', 'production')).toBe(false);
    expect(isSecureSupabaseUrl('http://localhost:54321', 'production')).toBe(false);
    expect(isSecureSupabaseUrl('http://localhost:54321', 'staging')).toBe(false);

    expect(() =>
      parseEnv({ EXPO_PUBLIC_SUPABASE_URL: 'http://example.supabase.co' }),
    ).toThrow(/https/);
  });

  it('allows plain http only for loopback hosts in development', () => {
    expect(isSecureSupabaseUrl('http://localhost:54321', 'development')).toBe(true);
    expect(isSecureSupabaseUrl('http://127.0.0.1:54321', 'development')).toBe(true);
    expect(isSecureSupabaseUrl('http://192.168.1.20:54321', 'development')).toBe(false);

    const parsed = parseEnv({
      EXPO_PUBLIC_APP_ENV: 'development',
      EXPO_PUBLIC_SUPABASE_URL: 'http://localhost:54321',
    });
    expect(parsed.EXPO_PUBLIC_SUPABASE_URL).toBe('http://localhost:54321');
  });

  it('rejects non-http protocols and unparsable values', () => {
    expect(isSecureSupabaseUrl('postgres://user:pass@db:5432/postgres', 'development')).toBe(
      false,
    );
    expect(isSecureSupabaseUrl('', 'development')).toBe(false);
    expect(isSecureSupabaseUrl(undefined, 'development')).toBe(false);
    expect(isSecureSupabaseUrl('https://user:password@example.supabase.co')).toBe(false);
  });
});

describe('privileged credential rejection', () => {
  it('flags sb_secret_, sbp_ and service_role values', () => {
    expect(isPrivilegedSupabaseKey('sb_secret_FAKE_NOT_REAL')).toBe(true);
    expect(isPrivilegedSupabaseKey('sbp_FAKE_MANAGEMENT_TOKEN')).toBe(true);
    expect(isPrivilegedSupabaseKey('service_role')).toBe(true);
    expect(isPrivilegedSupabaseKey(makeJwt({ role: 'service_role' }))).toBe(true);
    expect(isPrivilegedSupabaseKey(makeJwt({ role: 'supabase_admin' }))).toBe(true);
  });

  it('accepts publishable keys and anon JWTs', () => {
    expect(isPrivilegedSupabaseKey('sb_publishable_FAKE_PUBLIC')).toBe(false);
    expect(isPrivilegedSupabaseKey(makeJwt({ role: 'anon' }))).toBe(false);
    expect(isPrivilegedSupabaseKey(undefined)).toBe(false);

    expect(classifySupabasePublicKey('sb_publishable_FAKE_PUBLIC')).toBe('publishable');
    expect(classifySupabasePublicKey(makeJwt({ role: 'anon' }))).toBe('anon');
    expect(classifySupabasePublicKey('legacy-opaque-key')).toBe('opaque');
    expect(classifySupabasePublicKey('sb_secret_FAKE_NOT_REAL')).toBe('privileged');
    expect(classifySupabasePublicKey('   ')).toBeNull();
  });

  it('fails loudly when a privileged key is placed in a public variable', () => {
    expect(() =>
      parseEnv({
        EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_FAKE_NOT_REAL',
      }),
    ).toThrow(/privileged/i);

    expect(() =>
      parseEnv({
        EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: makeJwt({ role: 'service_role' }),
      }),
    ).toThrow(/privileged/i);
  });
});

describe('derived configuration flags', () => {
  it('reports configured only for a secure URL plus a public key', () => {
    const base = {
      EXPO_PUBLIC_APP_ENV: 'production' as const,
      EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_FAKE_PUBLIC',
    };

    expect(isSupabaseConfigured(base)).toBe(true);
    expect(isSupabaseConfigured({ ...base, EXPO_PUBLIC_SUPABASE_ANON_KEY: undefined })).toBe(
      false,
    );
    expect(isSupabaseConfigured({ ...base, EXPO_PUBLIC_SUPABASE_URL: undefined })).toBe(false);
    expect(
      isSupabaseConfigured({ ...base, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_FAKE' }),
    ).toBe(false);
    expect(
      isSupabaseConfigured({ ...base, EXPO_PUBLIC_SUPABASE_URL: 'http://example.supabase.co' }),
    ).toBe(false);
  });

  it('prefers the publishable variable and requires a publishable key for hosted endpoints', () => {
    const hosted = {
      EXPO_PUBLIC_APP_ENV: 'production' as const,
      EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: makeJwt({ role: 'anon' }),
    };
    expect(resolveSupabasePublicConfig(hosted)).toBeNull();
    expect(resolveSupabasePublicConfig({
      ...hosted,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_current',
    })).toEqual({ url: SHARED_URL, key: 'sb_publishable_current', keyKind: 'publishable' });
  });

  it('resolves a development loopback key with its key kind', () => {
    const localUrl = 'http://localhost:54321';
    const resolved = resolveSupabasePublicConfig({
      EXPO_PUBLIC_APP_ENV: 'development',
      EXPO_PUBLIC_SUPABASE_URL: ` ${localUrl} `,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: makeJwt({ role: 'anon' }),
    });

    expect(resolved).toEqual({
      url: localUrl,
      key: makeJwt({ role: 'anon' }),
      keyKind: 'anon',
    });
    expect(
      resolveSupabasePublicConfig({
        EXPO_PUBLIC_APP_ENV: 'production',
        EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_FAKE',
      }),
    ).toBeNull();
  });
});
