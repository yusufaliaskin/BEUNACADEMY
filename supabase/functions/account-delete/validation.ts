export const DELETE_CONFIRMATION_PHRASE = 'HESABIMI SIL';
export const MAX_ACCOUNT_DELETE_BODY_BYTES = 8192;

/**
 * Normalizes Turkish dotted/dotless I and surrounding whitespace so both
 * "HESABIMI SIL" (mobile canonical) and "HESABIMI SİL" (web) match uniformly.
 */
export function normalizeDeletionConfirmation(value: string): string {
  return value.trim().replace(/[İı]/g, 'I').toUpperCase();
}

export function isDeletionConfirmationValid(value: unknown): boolean {
  return typeof value === 'string' && normalizeDeletionConfirmation(value) === DELETE_CONFIRMATION_PHRASE;
}

export function parseAllowedOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter((entry) => {
      if (!entry || entry === '*') return false;
      try {
        const parsed = new URL(entry);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    });
}

/**
 * A02-D7: "no allowlist configured" is only a hard configuration error for
 * Origin-carrying (browser) callers. Origin-less native calls proceed and rely
 * on JWT + body + captcha gating; foreign Origins keep failing (403) via the
 * normal allowlist comparison once a list exists.
 */
export function shouldRejectUnconfiguredOrigin(allowedOrigins: readonly string[], requestOrigin: string): boolean {
  return allowedOrigins.length === 0 && requestOrigin.trim().length > 0;
}

/**
 * CORS headers never echo an origin when none is allowed, and never use '*'.
 * An empty allowlist yields no Access-Control-Allow-Origin, which is the safe
 * default for the native path (browsers block, native ignores).
 */
export function buildCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

export type AccountDeleteParseResult =
  | {
      readonly ok: true;
      readonly confirmation: string;
      readonly password: string | null;
      readonly captchaToken: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: 'invalid_body' | 'confirmation_mismatch' | 'invalid_password_type';
    };

export function parseAccountDeleteRequest(body: string): AccountDeleteParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, reason: 'invalid_body' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'invalid_body' };
  }
  const obj = parsed as { confirmation?: unknown; password?: unknown; captchaToken?: unknown };
  if (!isDeletionConfirmationValid(obj.confirmation)) {
    return { ok: false, reason: 'confirmation_mismatch' };
  }
  if (obj.password !== undefined && obj.password !== null && typeof obj.password !== 'string') {
    return { ok: false, reason: 'invalid_password_type' };
  }
  const password = typeof obj.password === 'string' && obj.password.trim().length > 0
    ? obj.password
    : null;
  const captchaToken = typeof obj.captchaToken === 'string' && obj.captchaToken.trim().length > 0
    ? obj.captchaToken.trim()
    : null;
  return {
    ok: true,
    confirmation: normalizeDeletionConfirmation(obj.confirmation as string),
    password,
    captchaToken,
  };
}

export function hasEmailIdentity(
  identities: readonly { readonly provider?: string }[] | null | undefined,
): boolean {
  return Array.isArray(identities) && identities.some((identity) => identity.provider === 'email');
}

/**
 * Enforces AAL2 step-up when the account has at least one verified MFA factor.
 */
export function requiresMfaStepUp(
  factors: readonly { readonly status?: string }[] | null | undefined,
  aal: { readonly currentLevel?: string | null; readonly nextLevel?: string | null } | null | undefined,
): boolean {
  const hasVerifiedFactor = Array.isArray(factors) && factors.some((factor) => factor.status === 'verified');
  if (!hasVerifiedFactor && aal?.nextLevel !== 'aal2') {
    return false;
  }
  return aal?.currentLevel !== 'aal2';
}

/**
 * Cloudflare Turnstile server-side verification contract.
 * Docs: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 * The secret is read only from Edge Function env (TURNSTILE_SECRET_KEY) and is
 * never logged, returned to the client, or bundled in the app.
 */
export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export type TurnstileCaptchaMode = 'off' | 'enforce-if-token' | 'required';

export type TurnstileCaptchaOutcome =
  | { readonly kind: 'pass'; readonly reason: 'disabled' | 'optional_absent' | 'verified' }
  | {
      readonly kind: 'reject';
      readonly reason:
        | 'required_token_missing'
        | 'token_missing'
        | 'token_invalid'
        | 'hostname_not_allowed'
        | 'verification_unavailable';
      readonly errorCodes?: readonly string[];
    };

export interface TurnstileSiteverifyPayload {
  readonly success?: unknown;
  readonly 'error-codes'?: unknown;
  readonly hostname?: unknown;
}

/**
 * Decides the CAPTCHA contract from deployment configuration only (server-
 * controlled env, never request input):
 *  - secret unset            -> 'off': CAPTCHA is intentionally not deployed;
 *                               behaviour is unchanged and nothing is bypassed
 *                               silently because the mode is explicit.
 *  - secret + allowed hosts  -> 'required': every email-identity deletion
 *                               request must carry a valid token.
 *  - secret, hosts not set   -> 'enforce-if-token': fail closed on any token
 *                               presented, but do not lock out clients that
 *                               predate the widget until the owner configures
 *                               TURNSTILE_ALLOWED_HOSTNAMES.
 */
export function resolveTurnstileCaptchaMode(hasSecret: boolean, hasAllowedHosts: boolean): TurnstileCaptchaMode {
  if (!hasSecret) return 'off';
  return hasAllowedHosts ? 'required' : 'enforce-if-token';
}

export function parseTurnstileAllowedHostnames(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^[a-z0-9.-]+$/.test(entry));
}

export function sanitizeTurnstileErrorCodes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((code): code is string => typeof code === 'string')
    .map((code) => code.slice(0, 48))
    .slice(0, 8);
}

/**
 * Pure evaluation of a siteverify response. Fails closed: a non-OK payload,
 * unreadable JSON shape, or a hostname outside the allowlist is a reject.
 * Never receives the secret, and its output carries no token material.
 */
export function evaluateTurnstileSiteverify(
  payload: TurnstileSiteverifyPayload,
  allowedHosts: readonly string[],
): TurnstileCaptchaOutcome {
  if (payload.success !== true) {
    const errorCodes = sanitizeTurnstileErrorCodes(payload['error-codes']);
    return { kind: 'reject', reason: 'token_invalid', ...(errorCodes.length ? { errorCodes } : {}) };
  }
  if (allowedHosts.length > 0) {
    const hostname = typeof payload.hostname === 'string' ? payload.hostname.trim().toLowerCase() : '';
    if (!hostname || !allowedHosts.includes(hostname)) {
      return { kind: 'reject', reason: 'hostname_not_allowed' };
    }
  }
  return { kind: 'pass', reason: 'verified' };
}

/**
 * Pre-network decision for a request: applies the configured mode to the
 * (possibly absent) client token. 'off' keeps legacy behaviour explicit.
 */
export function decideTurnstileCaptcha(
  mode: TurnstileCaptchaMode,
  token: string | null,
): TurnstileCaptchaOutcome {
  if (mode === 'off') return { kind: 'pass', reason: 'disabled' };
  if (!token) {
    return mode === 'required'
      ? { kind: 'reject', reason: 'required_token_missing' }
      : { kind: 'pass', reason: 'optional_absent' };
  }
  return { kind: 'pass', reason: 'verified' };
}

export type AccountDeleteLogOutcome =
  | 'requested'
  | 'duplicate_pending'
  | 'mfa_required'
  | 'reauth_failed'
  | 'captcha_rejected'
  | 'captcha_verify_unavailable'
  | 'rpc_unavailable'
  | 'audit_insert_failed'
  | 'request_insert_failed'
  | 'server_error';

export interface AccountDeleteLogInput {
  readonly outcome: AccountDeleteLogOutcome;
  readonly userId?: string;
  readonly requestId?: string;
  readonly source?: 'web' | 'mobile';
  readonly errorCode?: string;
  readonly errorCodes?: readonly string[];
}

/**
 * Formats a structured, PII-free log line for account-delete observability.
 * Never logs email, password, JWT, or secret values.
 */
export function formatAccountDeleteLog(input: AccountDeleteLogInput): string {
  return JSON.stringify({
    fn: 'account-delete',
    outcome: input.outcome,
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.requestId ? { requestId: input.requestId } : {}),
    ...(input.source ? { source: input.source } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.errorCodes && input.errorCodes.length > 0 ? { errorCodes: [...input.errorCodes] } : {}),
  });
}
