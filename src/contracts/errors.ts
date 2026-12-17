/**
 * Locked error contract for Beün Academy (v1.0.0).
 * Pure TypeScript — zero runtime dependencies.
 */

export const APP_ERROR_CODES = [
  'AUTH_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'RATE_LIMIT',
  'NETWORK',
  'UNKNOWN',
  'PENDING',
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export interface AppErrorOptions {
  code: AppErrorCode;
  /** Locale message lookup key (never raw PII or secrets). */
  messageKey: string;
  /** Safe user-facing fallback message in Turkish. */
  safeMessage: string;
  retryable?: boolean;
  correlationId?: string;
  /** Optional non-sensitive database/transport error code (e.g. SQLSTATE '23505'). */
  causeCode?: string;
  /** Non-sensitive structured metadata for diagnostics. Must never contain secrets/PII. */
  details?: Readonly<Record<string, string | number | boolean | null>>;
}

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly messageKey: string;
  readonly safeMessage: string;
  readonly retryable: boolean;
  readonly correlationId: string | null;
  readonly causeCode: string | null;
  readonly details: Readonly<Record<string, string | number | boolean | null>> | null;

  constructor(options: AppErrorOptions) {
    super(options.safeMessage);
    this.name = 'AppError';
    this.code = options.code;
    this.messageKey = options.messageKey;
    this.safeMessage = options.safeMessage;
    this.retryable =
      options.retryable ??
      (options.code === 'NETWORK' ||
        options.code === 'RATE_LIMIT' ||
        options.code === 'UNKNOWN' ||
        options.code === 'PENDING');
    this.correlationId = options.correlationId ?? null;
    this.causeCode = options.causeCode ?? null;
    this.details = options.details ?? null;
  }

  toJSON(): {
    name: 'AppError';
    code: AppErrorCode;
    messageKey: string;
    safeMessage: string;
    retryable: boolean;
    correlationId: string | null;
    causeCode: string | null;
    details: Readonly<Record<string, string | number | boolean | null>> | null;
  } {
    return {
      name: 'AppError',
      code: this.code,
      messageKey: this.messageKey,
      safeMessage: this.safeMessage,
      retryable: this.retryable,
      correlationId: this.correlationId,
      causeCode: this.causeCode,
      details: this.details,
    };
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

export type Ok<T> = {
  readonly ok: true;
  readonly data: T;
};

export type Err<E = AppError> = {
  readonly ok: false;
  readonly error: E;
};

export type Result<T, E = AppError> = Ok<T> | Err<E>;

export function ok<T>(data: T): Ok<T> {
  return { ok: true, data };
}

export function err<E = AppError>(error: E): Err<E> {
  return { ok: false, error };
}

/**
 * Canonical Postgres / PostgREST error code mapping.
 * Adapters use this to normalize backend failures without changing error semantics.
 */
export const POSTGRES_SQLSTATE_TO_ERROR_CODE: Readonly<Record<string, AppErrorCode>> = {
  '28000': 'AUTH_REQUIRED',
  '28P01': 'AUTH_REQUIRED',
  PGRST301: 'AUTH_REQUIRED',
  '42501': 'FORBIDDEN',
  P0002: 'NOT_FOUND',
  PGRST116: 'NOT_FOUND',
  '22023': 'VALIDATION',
  '22P02': 'VALIDATION',
  '23502': 'VALIDATION',
  '23503': 'VALIDATION',
  '23514': 'VALIDATION',
  P0001: 'VALIDATION',
  '23505': 'CONFLICT',
  '40001': 'CONFLICT',
  '40P01': 'CONFLICT',
};

/**
 * Machine codes the account-deletion Edge Function returns. They are matched
 * exactly (SCREAMING_SNAKE) so an upstream body cannot steer the client into
 * another error class, and each one owns its own retry class:
 * a re-auth that demands a challenge needs a newer client, an unreachable
 * auth service is worth another attempt, a misconfiguration is not.
 */
export const EDGE_ERROR_CODE_TO_ERROR_CODE = {
  ACCOUNT_DELETE_FAILED: 'UNKNOWN',
  CONFIGURATION_ERROR: 'UNKNOWN',
  REAUTH_CAPTCHA_REQUIRED: 'VALIDATION',
  REAUTH_UNAVAILABLE: 'NETWORK',
} as const satisfies Readonly<Record<string, AppErrorCode>>;

export const DOMAIN_TOKEN_TO_ERROR_CODE: Readonly<Record<string, AppErrorCode>> = {
  auth_required: 'AUTH_REQUIRED',
  admin_required: 'FORBIDDEN',
  access_denied: 'FORBIDDEN',
  course_not_available: 'NOT_FOUND',
  publish_validation: 'VALIDATION',
  not_enrolled: 'FORBIDDEN',
  forbidden: 'FORBIDDEN',
  quiz_required: 'VALIDATION',
  quiz_empty: 'VALIDATION',
  quiz_version_mismatch: 'CONFLICT',
  lesson_not_found: 'NOT_FOUND',
  quiz_not_found: 'NOT_FOUND',
  course_not_found: 'NOT_FOUND',
  receipt_not_found: 'NOT_FOUND',
  attempt_payload_conflict: 'CONFLICT',
  operation_payload_conflict: 'CONFLICT',
  revision_conflict: 'CONFLICT',
  attempt_in_progress: 'PENDING',
  rate_limited: 'RATE_LIMIT',
};
