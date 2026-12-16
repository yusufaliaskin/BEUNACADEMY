import { AppError, err, ok, type Result } from '@/contracts/errors';
import { env } from '@/config/env';

/**
 * The development client and the standalone app must not share a deep-link scheme,
 * otherwise OAuth callbacks can be delivered to the wrong installation.
 */
export const AUTH_SCHEME =
  process.env.EXPO_PUBLIC_DISTRIBUTION_CHANNEL === 'internal' ? 'beunacademy-qa' :
    env.EXPO_PUBLIC_APP_ENV === 'production' ? 'beunacademy' : 'beunacademy-dev';

export const ALLOWED_AUTH_CALLBACK_URL = `${AUTH_SCHEME}://auth/callback`;

const ALLOWED_AUTH_CALLBACK_URLS = new Set([
  ALLOWED_AUTH_CALLBACK_URL,
  'beunacademy://auth/callback',
]);

export function authCallbackUrl(webOrigin?: string): string {
  return webOrigin ? `${webOrigin}/callback` : ALLOWED_AUTH_CALLBACK_URL;
}

export interface PkceCallbackPayload {
  readonly code: string;
  readonly state: string | null;
  readonly expiresAtUnixSeconds: number | null;
}

/** Only these Supabase auth callback params may be forwarded to the Expo `/callback` route. */
export const AUTH_CALLBACK_PARAM_KEYS = [
  'code',
  'token_hash',
  'type',
  'error',
  'error_description',
  'state',
  'expires_at',
  'exp',
] as const;

const AUTH_CALLBACK_PARAM_KEY_SET: ReadonlySet<string> = new Set(AUTH_CALLBACK_PARAM_KEYS);

/**
 * Extracts allowlisted auth params from the query and hash of an already validated
 * callback URL. Unknown params (e.g. `next`, `redirect`) are dropped so they can
 * never act as an open-redirect vector; a duplicated allowlisted key is removed
 * entirely instead of picking a winner; unparseable input returns null so callers
 * fail safely.
 */
export function extractAuthCallbackParams(callbackUrl: string): URLSearchParams | null {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return null;
  }
  const seen = new Map<string, string[]>();
  const collect = (source: URLSearchParams) => {
    source.forEach((value, key) => {
      if (!AUTH_CALLBACK_PARAM_KEY_SET.has(key)) return;
      const values = seen.get(key) ?? [];
      values.push(value);
      seen.set(key, values);
    });
  };
  collect(parsed.searchParams);
  if (parsed.hash && parsed.hash.length > 1) {
    collect(new URLSearchParams(parsed.hash.slice(1)));
  }
  const sanitized = new URLSearchParams();
  for (const key of AUTH_CALLBACK_PARAM_KEYS) {
    const values = seen.get(key);
    if (values && values.length === 1 && values[0] !== undefined) {
      sanitized.set(key, values[0]);
    }
  }
  return sanitized;
}

/**
 * Tracks exchanged PKCE authorization codes in memory to prevent replay attacks.
 */
export class PkceReplayTracker {
  private readonly usedCodes = new Set<string>();

  has(code: string): boolean {
    return this.usedCodes.has(code);
  }

  markUsed(code: string): void {
    this.usedCodes.add(code);
  }

  clear(): void {
    this.usedCodes.clear();
  }
}

/**
 * Validates an auth redirect/callback URL against the strict deep-link allowlist.
 * Blocks backslash bypasses (e.g. `/\evil.com`), userinfo `@` spoofing, and path traversal.
 * Web callbacks are accepted only when their exact origin is passed in `allowedWebOrigins`
 * by the caller (normally the current browser origin), never by pattern.
 */
export function validateAuthRedirectUrl(
  rawUrl: string,
  allowedWebOrigins: readonly string[] = [],
): Result<string> {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'Geçersiz yönlendirme adresi.',
        causeCode: 'REDIRECT_EMPTY',
      }),
    );
  }

  if (rawUrl.trim() !== rawUrl || /[\s\u0000-\u001F]/.test(rawUrl)) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'Geçersiz yönlendirme adresi.',
        causeCode: 'REDIRECT_WHITESPACE',
      }),
    );
  }

  // Block backslash bypasses such as `/\evil.com` or `beunacademy://auth/callback/\evil.com`
  if (rawUrl.includes('\\')) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'Güvenlik nedeniyle yönlendirme adresi reddedildi.',
        causeCode: 'REDIRECT_BACKSLASH_BYPASS',
      }),
    );
  }

  // React Native's URL implementation only exposes host/path for HTTP(S).
  if (ALLOWED_AUTH_CALLBACK_URLS.has(rawUrl.split(/[?#]/, 1)[0]!)) return ok(rawUrl);

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'Geçersiz yönlendirme adresi.',
        causeCode: 'REDIRECT_PARSE_ERROR',
      }),
    );
  }

  if (parsed.username || parsed.password || rawUrl.includes('@')) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'Güvenlik nedeniyle yönlendirme adresi reddedildi.',
        causeCode: 'REDIRECT_USERINFO_BLOCKED',
      }),
    );
  }

  const isAllowlistedWebCallback =
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    parsed.pathname === '/callback' &&
    allowedWebOrigins.includes(parsed.origin);

  if (!isAllowlistedWebCallback) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.invalidRedirectUrl',
        safeMessage: 'İzin verilmeyen yönlendirme adresi.',
        causeCode: 'REDIRECT_NOT_ALLOWLISTED',
      }),
    );
  }

  return ok(rawUrl);
}

/**
 * Validates a PKCE callback URL, checking allowlist, error params, code format,
 * expiry, and replay protection.
 */
export function validatePkceCallback(
  callbackUrl: string,
  replayTracker: PkceReplayTracker,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000),
  allowedWebOrigins: readonly string[] = [],
): Result<PkceCallbackPayload> {
  const urlResult = validateAuthRedirectUrl(callbackUrl, allowedWebOrigins);
  if (!urlResult.ok) {
    return urlResult;
  }

  const parsed = new URL(urlResult.data);
  const errorParam = parsed.searchParams.get('error');
  if (errorParam) {
    return err(
      new AppError({
        code: 'AUTH_REQUIRED',
        messageKey: 'auth.callbackDenied',
        safeMessage: 'Oturum doğrulama isteği reddedildi veya süresi doldu.',
        causeCode: /^[A-Za-z0-9._-]{1,64}$/.test(errorParam) ? errorParam : 'AUTH_CALLBACK_ERROR',
      }),
    );
  }

  const code = parsed.searchParams.get('code');
  if (parsed.searchParams.getAll('code').length !== 1 || !code || !/^[A-Za-z0-9._-]{4,512}$/.test(code)) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.malformedCallback',
        safeMessage: 'Doğrulama kodu eksik veya geçersiz.',
        causeCode: 'PKCE_CODE_MALFORMED',
      }),
    );
  }

  const expRaw = parsed.searchParams.get('expires_at') ?? parsed.searchParams.get('exp');
  let expiresAtUnixSeconds: number | null = null;
  if (expRaw !== null) {
    const parsedExp = Number(expRaw);
    if (!Number.isFinite(parsedExp) || parsedExp <= 0) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.malformedCallback',
          safeMessage: 'Doğrulama bağlantısı geçersiz.',
          causeCode: 'PKCE_EXP_MALFORMED',
        }),
      );
    }
    if (parsedExp <= nowUnixSeconds) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'auth.callbackExpired',
          safeMessage: 'Doğrulama bağlantısının süresi dolmuş.',
          causeCode: 'PKCE_CODE_EXPIRED',
        }),
      );
    }
    expiresAtUnixSeconds = parsedExp;
  }

  if (replayTracker.has(code)) {
    return err(
      new AppError({
        code: 'AUTH_REQUIRED',
        messageKey: 'auth.callbackReplayed',
        safeMessage: 'Bu doğrulama bağlantısı daha önce kullanıldı.',
        causeCode: 'PKCE_CODE_REPLAYED',
      }),
    );
  }

  replayTracker.markUsed(code);

  return ok({
    code,
    state: parsed.searchParams.get('state'),
    expiresAtUnixSeconds,
  });
}
