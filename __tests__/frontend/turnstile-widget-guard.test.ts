import {
  env,
  isTurnstileCaptchaExpected,
  isTurnstileConfigured,
} from '@/config/env';
import {
  DEFAULT_TURNSTILE_BASE_URL,
  TURNSTILE_ORIGIN_WHITELIST,
  TURNSTILE_SCRIPT_SRC,
  isAllowedTurnstileNavigationUrl,
  isTurnstileEnabled,
  parseTurnstileWebViewMessage,
  resolveTurnstileSiteKey,
} from '@/features/auth/components/TurnstileWidget.types';

/** A production-shaped Cloudflare public site key. */
const HOST_SHAPED_KEY = '0x4AAAAAAADnPIDROrmt1Wwj';

type MutableEnv = Record<string, unknown>;

describe('Turnstile guard helpers', () => {
  describe('site key resolution', () => {
    test('an explicit override wins over the environment', () => {
      expect(resolveTurnstileSiteKey('  explicit-key  ')).toBe('explicit-key');
    });

    test('a blank or null override disables the captcha', () => {
      expect(resolveTurnstileSiteKey('')).toBeNull();
      expect(resolveTurnstileSiteKey('   ')).toBeNull();
      expect(resolveTurnstileSiteKey(null)).toBeNull();
    });

    test('no site key means the captcha stays disabled', () => {
      expect(resolveTurnstileSiteKey(undefined)).toBeNull();
      expect(isTurnstileEnabled(undefined)).toBe(false);
    });

    test('a configured site key enables the captcha', () => {
      expect(resolveTurnstileSiteKey('site-key')).toBe('site-key');
      expect(isTurnstileEnabled('site-key')).toBe(true);
    });
  });

  // P2-1 rail: env.ts is the single authority for the site key shape, so the
  // widget must read only the validated snapshot and never re-derive it.
  describe('site key resolution uses only the validated env snapshot', () => {
    const snapshot = { ...(env as unknown as MutableEnv) };

    afterEach(() => {
      Object.assign(env as unknown as MutableEnv, snapshot);
      delete process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
    });

    test('a host-shaped key survives validation and resolves', () => {
      (env as unknown as MutableEnv).turnstileSiteKey = HOST_SHAPED_KEY;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'valid';
      expect(resolveTurnstileSiteKey()).toBe(HOST_SHAPED_KEY);
      expect(resolveTurnstileSiteKey(undefined)).toBe(HOST_SHAPED_KEY);
      expect(isTurnstileEnabled()).toBe(true);
    });

    test('an unset validated key resolves to null', () => {
      (env as unknown as MutableEnv).turnstileSiteKey = undefined;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'unset';
      expect(resolveTurnstileSiteKey()).toBeNull();
      expect(isTurnstileEnabled()).toBe(false);
    });

    test('a raw build value refused by env.ts never reaches the widget', () => {
      process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = HOST_SHAPED_KEY;
      (env as unknown as MutableEnv).turnstileSiteKey = undefined;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'invalid';
      expect(resolveTurnstileSiteKey()).toBeNull();
      expect(isTurnstileEnabled()).toBe(false);
    });

    test('a malformed raw value is never returned to the inline document', () => {
      process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = '</script><script>x';
      (env as unknown as MutableEnv).turnstileSiteKey = undefined;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'invalid';
      const resolved = resolveTurnstileSiteKey();
      expect(resolved).toBeNull();
      expect(resolved ?? '').not.toContain('<');
    });

    test('an invalid status refuses a key that leaked into the snapshot', () => {
      (env as unknown as MutableEnv).turnstileSiteKey = HOST_SHAPED_KEY;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'invalid';
      expect(resolveTurnstileSiteKey()).toBeNull();
      expect(isTurnstileEnabled()).toBe(false);
    });

    test('disabling the widget keeps a malformed build CAPTCHA-intended', () => {
      (env as unknown as MutableEnv).turnstileSiteKey = undefined;
      (env as unknown as MutableEnv).turnstileSiteKeyStatus = 'invalid';
      expect(resolveTurnstileSiteKey()).toBeNull();
      expect(isTurnstileConfigured(env)).toBe(false);
      expect(isTurnstileCaptchaExpected(env)).toBe(true);
    });
  });

  describe('webview message schema', () => {
    test('accepts a well formed token', () => {
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'token', token: ' 0.abc-DEF_123 ' }))).toEqual({
        type: 'token',
        token: '0.abc-DEF_123',
      });
    });

    test('rejects tokens with unexpected characters', () => {
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'token', token: 'bad token" /><script>' }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'token', token: '' }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'token' }))).toBeNull();
    });

    test('rejects malformed, oversized and unknown payloads', () => {
      expect(parseTurnstileWebViewMessage('')).toBeNull();
      expect(parseTurnstileWebViewMessage('not-json')).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'unknown' }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'token', token: 'a'.repeat(5000) }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify(['token']))).toBeNull();
    });

    test('accepts expired and error payloads with a bounded code', () => {
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'expired' }))).toEqual({ type: 'expired' });
      expect(
        parseTurnstileWebViewMessage(JSON.stringify({ type: 'error', code: 'x'.repeat(200) })),
      ).toEqual({ type: 'error', code: 'x'.repeat(64) });
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'error' }))).toEqual({
        type: 'error',
        code: undefined,
      });
    });

    test('accepts only sane widget heights', () => {
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'height', height: 72 }))).toEqual({
        type: 'height',
        height: 72,
      });
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'height', height: 10 }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'height', height: 5000 }))).toBeNull();
      expect(parseTurnstileWebViewMessage(JSON.stringify({ type: 'height', height: Number.NaN }))).toBeNull();
    });
  });

  describe('navigation guard', () => {
    test('allows the Cloudflare challenge host over HTTPS', () => {
      expect(
        isAllowedTurnstileNavigationUrl('https://challenges.cloudflare.com/turnstile/v0/api.js'),
      ).toBe(true);
      expect(
        isAllowedTurnstileNavigationUrl('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x'),
      ).toBe(true);
    });

    test('allows the widget base origin and about:blank', () => {
      expect(isAllowedTurnstileNavigationUrl(`${DEFAULT_TURNSTILE_BASE_URL}/callback`)).toBe(true);
      expect(isAllowedTurnstileNavigationUrl('about:blank')).toBe(true);
    });

    test('refuses plaintext, script and foreign origins', () => {
      expect(isAllowedTurnstileNavigationUrl('http://challenges.cloudflare.com/')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('javascript:alert(1)')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('file:///etc/passwd')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('https://challenges.cloudflare.com.evil.example/')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('https://evil.example/')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('')).toBe(false);
      expect(isAllowedTurnstileNavigationUrl('not-a-url')).toBe(false);
    });

    test('refuses a foreign origin even when a different base url is used', () => {
      expect(isAllowedTurnstileNavigationUrl('https://evil.example/', 'https://beun.academy')).toBe(false);
    });
  });

  test('the allowlist and script origin stay on Cloudflare HTTPS', () => {
    expect(TURNSTILE_SCRIPT_SRC.startsWith('https://challenges.cloudflare.com/')).toBe(true);
    expect(TURNSTILE_ORIGIN_WHITELIST.every((origin) => origin.startsWith('https://') || origin === 'about:blank')).toBe(
      true,
    );
  });
});
