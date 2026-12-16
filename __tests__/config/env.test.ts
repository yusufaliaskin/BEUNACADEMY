import fs from 'node:fs';
import path from 'node:path';
import {
  buildEnvSnapshot,
  classifySupabasePublicKey,
  isPrivilegedSupabaseKey,
  isSecureSupabaseUrl,
  isSupabaseConfigured,
  isTurnstileCaptchaExpected,
  isTurnstileConfigured,
  parseEnv,
  resolveSupabasePublicConfig,
  turnstileSiteKeyStatus,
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

describe('V24 Turnstile public site key', () => {
  const base = {
    EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_value',
  };

  it('accepts a trimmed public site key and exposes turnstileSiteKey', () => {
    const parsed = parseEnv({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: '  0x4AAAAAAApublic  ' });
    expect(parsed.EXPO_PUBLIC_TURNSTILE_SITE_KEY).toBe('0x4AAAAAAApublic');
    expect(parsed.turnstileSiteKey).toBe('0x4AAAAAAApublic');
  });

  it('treats a blank site key as absent', () => {
    const parsed = parseEnv({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: '   ' });
    expect(parsed.EXPO_PUBLIC_TURNSTILE_SITE_KEY).toBeUndefined();
    expect(parsed.turnstileSiteKey).toBeUndefined();
  });

  it('derives isTurnstileConfigured from the public site key only', () => {
    expect(isTurnstileConfigured({ turnstileSiteKey: '0x4AAAAAAApublic' })).toBe(true);
    expect(isTurnstileConfigured({ turnstileSiteKey: '   ' })).toBe(false);
    expect(isTurnstileConfigured({})).toBe(false);
  });

  it('never reads or exposes a Turnstile secret key variable client-side', () => {
    const envSource = fs.readFileSync(path.join(__dirname, '../../src/config/env.ts'), 'utf8');
    expect(envSource).not.toMatch(/TURNSTILE_SECRET|CLOUDFLARE_SECRET/i);

    const example = fs.readFileSync(path.join(__dirname, '../../.env.example'), 'utf8');
    const keys = example
      .split(/\r?\n/)
      .filter((line) => /^[A-Z0-9_]+=/.test(line))
      .map((line) => line.split('=')[0]!);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).toContain('EXPO_PUBLIC_TURNSTILE_SITE_KEY');
    for (const key of keys) expect(key.startsWith('EXPO_PUBLIC_')).toBe(true);

    const parsed = parseEnv({
      ...base,
      TURNSTILE_SECRET_KEY: 'should-not-be-read',
      EXPO_PUBLIC_TURNSTILE_SECRET_KEY: 'should-not-be-read',
    } as Record<string, string>);
    expect(Object.keys(parsed).filter((key) => /secret/i.test(key))).toEqual([]);
    expect(JSON.stringify(parsed)).not.toContain('should-not-be-read');
  });
});

describe('V24 Turnstile site key shape is validated once, in src/config/env', () => {
  const base = {
    EXPO_PUBLIC_SUPABASE_URL: SHARED_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_value',
  };
  /** Cloudflare's documented always-passing / always-failing test site keys are 24 chars. */
  const CF_TEST_KEY = '1x00000000000000000000AA';

  it('classifies unset, valid and malformed raw values', () => {
    expect(turnstileSiteKeyStatus(undefined)).toBe('unset');
    expect(turnstileSiteKeyStatus('')).toBe('unset');
    expect(turnstileSiteKeyStatus('   ')).toBe('unset');
    expect(turnstileSiteKeyStatus('  0x4AAAAAAApublic  ')).toBe('valid');
    expect(turnstileSiteKeyStatus(CF_TEST_KEY)).toBe('valid');
    expect(turnstileSiteKeyStatus('0x4AAAAA</script><svg onload=x>')).toBe('invalid');
    expect(turnstileSiteKeyStatus('bad key with spaces')).toBe('invalid');
    expect(turnstileSiteKeyStatus('短键值短键值短键值')).toBe('invalid');
    expect(turnstileSiteKeyStatus('short')).toBe('invalid');
    expect(turnstileSiteKeyStatus('x'.repeat(33))).toBe('invalid');
  });

  it('rejects a malformed key loudly at strict parse time', () => {
    expect(() =>
      parseEnv({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAA</script>' }),
    ).toThrow(/EXPO_PUBLIC_TURNSTILE_SITE_KEY/);
    expect(parseEnv({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: CF_TEST_KEY }).turnstileSiteKey).toBe(
      CF_TEST_KEY,
    );
  });

  it('keeps the rest of the runtime env usable but records an invalid key instead of silently disabling', () => {
    const snapshot = buildEnvSnapshot({
      ...base,
      EXPO_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAA</script><script>alert(1)</script>',
    });
    expect(snapshot.turnstileSiteKey).toBeUndefined();
    expect(snapshot.EXPO_PUBLIC_TURNSTILE_SITE_KEY).toBeUndefined();
    expect(snapshot.turnstileSiteKeyStatus).toBe('invalid');
    expect(snapshot.EXPO_PUBLIC_SUPABASE_URL).toBe(SHARED_URL);
    expect(resolveSupabasePublicConfig(snapshot)).not.toBeNull();

    expect(buildEnvSnapshot(base).turnstileSiteKeyStatus).toBe('unset');
    expect(buildEnvSnapshot({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: CF_TEST_KEY })
      .turnstileSiteKeyStatus).toBe('valid');
  });

  it('never echoes the offending key value through the startup diagnostic', () => {
    const warn = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      buildEnvSnapshot({ ...base, EXPO_PUBLIC_TURNSTILE_SITE_KEY: 'broken0x4KEY!' });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toMatch(/TURNSTILE/i);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('broken0x4KEY');
    } finally {
      warn.mockRestore();
    }
  });

  it('treats a malformed key as captcha-expected so fallbacks fail closed', () => {
    expect(isTurnstileCaptchaExpected({})).toBe(false);
    expect(isTurnstileCaptchaExpected({ turnstileSiteKeyStatus: 'unset' })).toBe(false);
    expect(isTurnstileCaptchaExpected({ turnstileSiteKey: CF_TEST_KEY })).toBe(true);
    expect(isTurnstileCaptchaExpected({ turnstileSiteKeyStatus: 'invalid' })).toBe(true);
    // A blank key stays dormant: the widget is not rendered and nothing is enforced.
    expect(isTurnstileCaptchaExpected({ turnstileSiteKey: '   ', turnstileSiteKeyStatus: 'unset' })).toBe(false);
  });
});
