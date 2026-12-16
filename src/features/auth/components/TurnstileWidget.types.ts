import { env } from '@/config/env';

export type TurnstileAction =
  | 'login'
  | 'register'
  | 'reset_password'
  | 'forgot'
  | 'delete_account';

export interface TurnstileWidgetProps {
  readonly siteKey?: string | null;
  readonly onToken: (token: string | null) => void;
  readonly onExpire?: () => void;
  readonly onError?: (code?: string) => void;
  readonly resetKey?: number;
  readonly action?: TurnstileAction;
  readonly error?: string | null;
  readonly baseUrl?: string;
  readonly testID?: string;
}

export type TurnstileWebViewMessage =
  | { readonly type: 'token'; readonly token: string }
  | { readonly type: 'expired' }
  | { readonly type: 'error'; readonly code?: string }
  | { readonly type: 'height'; readonly height: number };

export const DEFAULT_TURNSTILE_BASE_URL = 'https://beun.academy';

/**
 * Cloudflare's explicit-render bundle. Only the public widget script is ever
 * loaded; no secret key is accepted, stored or bundled anywhere in the app.
 */
export const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * Navigation allowlist for the native WebView. The widget is rendered from an
 * inline HTML document, so the only remote origin it needs is Cloudflare's
 * challenge host plus the app's own origin (used as the document base URL).
 */
export const TURNSTILE_ORIGIN_WHITELIST = [
  'https://challenges.cloudflare.com',
  'https://*.challenges.cloudflare.com',
  'about:blank',
] as const;

/** User-facing copy shared by the platform implementations. */
export const TURNSTILE_MESSAGES = {
  label: 'Güvenlik doğrulaması',
  challengeFailed: 'Güvenlik doğrulaması tamamlanamadı. Lütfen tekrar deneyin.',
  loadFailed: 'Güvenlik doğrulaması yüklenemedi. İnternet bağlantınızı kontrol edin.',
  required: 'Güvenlik doğrulamasını tamamlayın.',
  retry: 'Yenile',
} as const;

/** Cloudflare tokens are base64url-ish blobs; anything else is rejected. */
const TURNSTILE_TOKEN_PATTERN = /^[A-Za-z0-9._~+/=-]{1,4096}$/;

/**
 * Resolves the public site key. An explicit override wins; otherwise only the
 * validated snapshot from `@/config/env` is read — that module owns the shape
 * and drops a malformed key, so re-deriving it from `process.env` here would
 * resurrect a value the configuration layer refused. A missing or refused key
 * disables the widget; whether the build still expects a CAPTCHA is answered by
 * `isTurnstileCaptchaExpected`, not by this function.
 */
export function resolveTurnstileSiteKey(override?: string | null): string | null {
  if (override !== undefined) {
    const trimmed = override?.trim();
    return trimmed ? trimmed : null;
  }
  const envRecord = env as Record<string, unknown>;
  if (envRecord.turnstileSiteKeyStatus === 'invalid') return null;
  const fromEnv =
    typeof envRecord.turnstileSiteKey === 'string' ? envRecord.turnstileSiteKey : '';
  const trimmed = fromEnv.trim();
  return trimmed ? trimmed : null;
}

export function isTurnstileEnabled(override?: string | null): boolean {
  return resolveTurnstileSiteKey(override) !== null;
}

/**
 * Validates a message posted from the widget document. Only the four known
 * shapes are accepted; unknown or malformed payloads are dropped so a hostile
 * document cannot drive the app.
 */
export function parseTurnstileWebViewMessage(raw: string): TurnstileWebViewMessage | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.type === 'token' && typeof parsed.token === 'string') {
      const token = parsed.token.trim();
      if (token.length === 0 || !TURNSTILE_TOKEN_PATTERN.test(token)) return null;
      return { type: 'token', token };
    }
    if (parsed.type === 'expired') {
      return { type: 'expired' };
    }
    if (parsed.type === 'error') {
      return {
        type: 'error',
        code: typeof parsed.code === 'string' ? parsed.code.slice(0, 64) : undefined,
      };
    }
    if (
      parsed.type === 'height' &&
      typeof parsed.height === 'number' &&
      Number.isFinite(parsed.height) &&
      parsed.height >= 40 &&
      parsed.height <= 400
    ) {
      return { type: 'height', height: Math.round(parsed.height) };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Guards WebView navigation: HTTPS only, Cloudflare challenge host (and its
 * subdomains) plus the widget's own base origin. Everything else is refused.
 */
export function isAllowedTurnstileNavigationUrl(url: string, baseUrl = DEFAULT_TURNSTILE_BASE_URL): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed === 'about:blank' || trimmed.startsWith('about:blank#')) return true;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'challenges.cloudflare.com' || host.endsWith('.challenges.cloudflare.com')) return true;
  try {
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    if (baseHost && host === baseHost) return true;
  } catch {
    // Ignore malformed baseUrl
  }
  return false;
}
