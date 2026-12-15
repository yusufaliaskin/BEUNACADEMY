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

export type AccountDeleteLogOutcome =
  | 'requested'
  | 'duplicate_pending'
  | 'mfa_required'
  | 'reauth_failed'
  | 'audit_insert_failed'
  | 'request_insert_failed'
  | 'server_error';

export interface AccountDeleteLogInput {
  readonly outcome: AccountDeleteLogOutcome;
  readonly userId?: string;
  readonly requestId?: string;
  readonly source?: 'web' | 'mobile';
  readonly errorCode?: string;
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
  });
}
