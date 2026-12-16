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

/**
 * A03-W4 — reconciliation with GoTrue's own hosted CAPTCHA protection.
 *
 * Verified from primary sources (not memory):
 *  - GoTrue v2.199.0 wraps `POST /token` in `verifyCaptcha`
 *    (internal/api/middleware.go:288-308) and `grant_type=password` is NOT in the
 *    ignored-route list, so with `security.captcha.enabled=true` the Edge's
 *    user-credential re-auth (`verifier.auth.signInWithPassword`) is refused
 *    unless it carries a fresh Turnstile token.
 *  - `verifyCaptcha` is skipped when the caller presents admin credentials
 *    (middleware.go:254-257 -> auth.go:187-232 -> requireAdmin auth.go:79-93,
 *    default JWT.AdminRoles ["service_role","supabase_admin"],
 *    internal/conf/configuration.go:1168-1170).
 *  - A missing/expired/already-spent token answers HTTP 400 with
 *    error_code "captcha_failed" and msg "captcha protection: request disallowed
 *    (...)" (internal/api/apierrors/apierrors.go:48-66, apierrors/errorcode.go:51).
 *  - Cloudflare tokens are single-use (network convergence aside), so the token
 *    this Edge already redeemed at siteverify can NEVER be handed to GoTrue.
 *
 * Consequence: the same token has two possible consumers. The design gives it to
 * exactly ONE (the Edge's siteverify gate) and, only when that verification
 * succeeded for THIS request, falls back to a service-role re-auth, which is the
 * documented admin exemption rather than a bypass of the bot check for callers
 * that never proved they solved a challenge.
 */
export const GOTRUE_CAPTCHA_ERROR_CODE = 'captcha_failed';
export const GOTRUE_CAPTCHA_MESSAGE_PREFIX = 'captcha protection:';

/** The only fields ever sent to GoTrue's token endpoint from this Edge. */
export const GOTRUE_REAUTH_BODY_KEYS = ['email', 'password'] as const;

export type GoTrueReauthOutcome = 'ok' | 'invalid_credentials' | 'captcha_blocked' | 'transport_error';

export type ReauthFallback =
  | 'proceed'
  | 'invalid_credentials'
  | 'admin_exempt'
  | 'blocked_missing_captcha'
  | 'transport_unavailable';

function readErrorField(error: object, keys: readonly string[]): string {
  const record = error as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * Classifies a GoTrue re-auth failure WITHOUT ever inspecting credential values.
 * Unknown or transport-shaped failures are reported as 'transport_error' on
 * purpose: the user must not be told "wrong password" when the real cause is an
 * unavailable or unrecognised auth response.
 */
export function classifyGoTrueReauthError(error: unknown): GoTrueReauthOutcome {
  if (!error) return 'ok';
  const isObject = typeof error === 'object';
  const message = isObject ? readErrorField(error as object, ['message', 'error_description', 'msg']) : String(error);
  const lower = message.toLowerCase();
  const code = isObject ? readErrorField(error as object, ['code', 'error_code']).toLowerCase() : '';
  const name = isObject ? readErrorField(error as object, ['name']) : (error instanceof Error ? error.name : '');
  const status = isObject ? (error as Record<string, unknown>).status : undefined;

  if (code === GOTRUE_CAPTCHA_ERROR_CODE || lower.startsWith(GOTRUE_CAPTCHA_MESSAGE_PREFIX)
      || lower.includes(GOTRUE_CAPTCHA_MESSAGE_PREFIX)) {
    return 'captcha_blocked';
  }
  if (typeof status === 'number' && status >= 500) return 'transport_error';
  if (
    name === 'AuthRetryableFetchError' || name === 'FetchError' || name === 'AbortError'
    || name === 'TypeError' || name === 'NetworkError'
    || /failed to fetch|fetch failed|networkerror|network request failed|timed out|timeout|etimedout|enotfound|econnrefused|econnreset|socket hang up|aborted|rate limit/.test(lower)
  ) {
    return 'transport_error';
  }
  if (code === 'invalid_credentials' || code === 'invalid_grant'
      || /invalid login credentials|invalid credentials|wrong password/.test(lower)) {
    return 'invalid_credentials';
  }
  // Anything else stays fail-closed and unlabelled as a password problem.
  return 'transport_error';
}

/**
 * Decides what to do after a GoTrue re-auth failure. The service-role exemption
 * is granted only when THIS request already proved a Turnstile token at
 * siteverify; a token-less caller must not have GoTrue's bot protection silently
 * defeated on its behalf.
 */
export function decideReauthFallback(input: {
  readonly outcome: GoTrueReauthOutcome;
  readonly captchaTokenVerified: boolean;
}): ReauthFallback {
  switch (input.outcome) {
    case 'ok':
      return 'proceed';
    case 'transport_error':
      return 'transport_unavailable';
    case 'invalid_credentials':
      return 'invalid_credentials';
    case 'captcha_blocked':
      return input.captchaTokenVerified ? 'admin_exempt' : 'blocked_missing_captcha';
    default:
      return 'transport_unavailable';
  }
}

export interface AdminReauthRequest {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}

/**
 * Builds the password grant that GoTrue exempts from CAPTCHA because it carries
 * admin credentials. Deliberately pure and separately testable so the invariant
 * "no captcha field, no token reuse, credentials only in headers" is pinned.
 * Throws on a missing target so a misconfigured deployment fails closed instead
 * of producing a malformed request.
 */
export function buildAdminReauthRequest(input: {
  readonly supabaseUrl: string;
  readonly serviceKey: string;
  readonly email: string;
  readonly password: string;
}): AdminReauthRequest {
  const base = (input.supabaseUrl ?? '').trim().replace(/\/+$/, '');
  const key = (input.serviceKey ?? '').trim();
  if (!base || !key) throw new Error('admin_reauth_target_missing');
  return {
    url: `${base}/auth/v1/token?grant_type=password`,
    headers: {
      authorization: `Bearer ${key}`,
      apikey: key,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: input.email, password: input.password }),
  };
}

/**
 * A03-W4: classifies a `file_deletion_request` RPC failure into one of four
 * operator-visible shapes, WITHOUT ever returning or logging the message body.
 * The corrected deploy order (Edge first, 0067 second) produces 'function_missing'
 * in the interim window; that is a retryable configuration state, not a 500.
 */
export type AccountDeleteRpcFailure = 'pending' | 'function_missing' | 'guard_blocked' | 'unknown';

export function classifyRpcFailure(error: unknown): AccountDeleteRpcFailure {
  if (!error || typeof error !== 'object') return 'unknown';
  const record = error as Record<string, unknown>;
  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : '';
  if (message.includes('deletion_request_pending')) return 'pending';
  if (code === 'pgrst202' || message.includes('could not find the function')) return 'function_missing';
  if (code === '42501' || message.includes('deletion_requests_require_edge_function')) return 'guard_blocked';
  return 'unknown';
}

export type AccountDeleteLogOutcome =
  | 'requested'
  | 'duplicate_pending'
  | 'mfa_required'
  | 'reauth_failed'
  | 'reauth_captcha_blocked'
  | 'reauth_admin_exempt'
  | 'reauth_unavailable'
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
