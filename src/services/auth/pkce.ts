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
        causeCode: errorParam,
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
