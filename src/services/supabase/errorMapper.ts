import {
  AppError,
  DOMAIN_TOKEN_TO_ERROR_CODE,
  POSTGRES_SQLSTATE_TO_ERROR_CODE,
  type AppErrorCode,
} from '@/contracts/errors';

export interface SafeErrorLogEntry {
  readonly correlationId: string;
  readonly code: AppErrorCode;
  readonly messageKey: string;
  readonly causeCode: string | null;
}

const DEFAULT_MESSAGES: Record<AppErrorCode, { messageKey: string; safeMessage: string }> = {
  AUTH_REQUIRED: {
    messageKey: 'error.authRequired',
    safeMessage: 'Devam etmek için oturum açmanız gerekiyor.',
  },
  FORBIDDEN: {
    messageKey: 'error.forbidden',
    safeMessage: 'Bu işlem için yetkiniz bulunmuyor.',
  },
  NOT_FOUND: {
    messageKey: 'error.notFound',
    safeMessage: 'İstenen içerik bulunamadı.',
  },
  VALIDATION: {
    messageKey: 'error.validation',
    safeMessage: 'Girilen bilgiler geçersiz görünüyor.',
  },
  CONFLICT: {
    messageKey: 'error.conflict',
    safeMessage: 'İşlem çakışması oluştu. Lütfen tekrar deneyin.',
  },
  RATE_LIMIT: {
    messageKey: 'error.rateLimit',
    safeMessage: 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.',
  },
  NETWORK: {
    messageKey: 'error.network',
    safeMessage: 'Bağlantı kurulamadı. İnternet bağlantınızı kontrol edin.',
  },
  PENDING: {
    messageKey: 'error.pending',
    safeMessage: 'İşleminiz halen sürüyor.',
  },
  UNKNOWN: {
    messageKey: 'error.unknown',
    safeMessage: 'Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.',
  },
};

/** Generates a non-PII correlation ID for diagnostics. */
export function generateCorrelationId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `cor_${Date.now().toString(36)}_${rand}`;
}

/**
 * Logs only non-sensitive error metadata (correlationId, code, messageKey, causeCode).
 * Never logs tokens, passwords, emails, or raw payloads.
 */
export function logSafeError(
  error: AppError,
  logger: (entry: SafeErrorLogEntry) => void = () => {},
): void {
  logger({
    correlationId: error.correlationId ?? generateCorrelationId(),
    code: error.code,
    messageKey: error.messageKey,
    causeCode: error.causeCode,
  });
}

function extractRawFields(raw: unknown): {
  code?: string;
  status?: number;
  message?: string;
  name?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { message: typeof raw === 'string' ? raw : undefined };
  }
  const obj = raw as Record<string, unknown>;
  const status =
    typeof obj.status === 'number'
      ? obj.status
      : typeof obj.statusCode === 'number'
        ? obj.statusCode
        : undefined;
  return {
    code: typeof obj.code === 'string' ? obj.code : undefined,
    status,
    message: typeof obj.message === 'string' ? obj.message : undefined,
    name: typeof obj.name === 'string' ? obj.name : undefined,
  };
}

/**
 * Keeps only short, machine-shaped diagnostic codes. Anything else (for example a
 * raw token accidentally passed as `code`) is dropped so it can never reach logs.
 */
const SAFE_CAUSE_CODE_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

function toSafeCauseCode(raw: string | undefined): string | null {
  if (!raw) return null;
  return SAFE_CAUSE_CODE_PATTERN.test(raw) ? raw : null;
}

function resolveCodeFromMessage(message: string | undefined): AppErrorCode | null {
  if (!message) return null;
  const lower = message.toLowerCase();

  for (const [token, mapped] of Object.entries(DOMAIN_TOKEN_TO_ERROR_CODE)) {
    if (lower.includes(token)) {
      return mapped;
    }
  }

  if (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('networkerror') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('enetunreach') ||
    lower.includes('enotfound') ||
    lower.includes('socket hang up') ||
    lower.includes('offline')
  ) {
    return 'NETWORK';
  }
  if (lower.includes('rate limit') || lower.includes('rate_limited') || lower.includes('too many requests')) {
    return 'RATE_LIMIT';
  }
  if (lower.includes('jwt expired') || lower.includes('refresh_token_not_found')) {
    return 'AUTH_REQUIRED';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'FORBIDDEN';
  }
  return null;
}

/** Maps Postgres SQLSTATE, PostgREST, Auth, or transport errors to canonical AppError. */
export function mapSupabaseError(
  raw: unknown,
  correlationId: string = generateCorrelationId(),
): AppError {
  if (raw instanceof AppError) {
    return raw;
  }

  const { code: rawCode, status, message, name } = extractRawFields(raw);

  if (
    name === 'AbortError' ||
    rawCode === 'ABORT_ERR' ||
    raw === 'account_switched' ||
    message === 'account_switched'
  ) {
    return new AppError({
      code: 'NETWORK',
      messageKey: 'error.aborted',
      safeMessage: 'İstek iptal edildi.',
      retryable: false,
      correlationId,
      causeCode: 'ABORT_ERR',
    });
  }

  if (
    name === 'TimeoutError' ||
    rawCode === 'TIMEOUT' ||
    (message !== undefined && /timed out|timeout/i.test(message))
  ) {
    return new AppError({
      code: 'NETWORK',
      messageKey: 'error.timeout',
      safeMessage: 'Bağlantı zaman aşımına uğradı. Lütfen tekrar deneyin.',
      retryable: true,
      correlationId,
      causeCode: 'TIMEOUT',
    });
  }

  let mappedCode: AppErrorCode | undefined;

  if (rawCode === 'P0001') {
    mappedCode = resolveCodeFromMessage(message) ?? POSTGRES_SQLSTATE_TO_ERROR_CODE[rawCode] ?? 'VALIDATION';
  } else if (rawCode && POSTGRES_SQLSTATE_TO_ERROR_CODE[rawCode]) {
    mappedCode = POSTGRES_SQLSTATE_TO_ERROR_CODE[rawCode];
  } else if (rawCode && DOMAIN_TOKEN_TO_ERROR_CODE[rawCode]) {
    mappedCode = DOMAIN_TOKEN_TO_ERROR_CODE[rawCode];
  } else if (status === 429) {
    mappedCode = 'RATE_LIMIT';
  } else if (status === 401) {
    mappedCode = 'AUTH_REQUIRED';
  } else if (status === 403) {
    mappedCode = 'FORBIDDEN';
  } else if (status === 404) {
    mappedCode = 'NOT_FOUND';
  } else if (status === 409) {
    mappedCode = 'CONFLICT';
  } else if (status !== undefined && status >= 500) {
    mappedCode = 'UNKNOWN';
  } else {
    mappedCode = resolveCodeFromMessage(message) ?? 'UNKNOWN';
  }

  const defaults = DEFAULT_MESSAGES[mappedCode];
  const safeCauseCode =
    toSafeCauseCode(rawCode) ?? (status !== undefined ? String(status) : undefined);
  return new AppError({
    code: mappedCode,
    messageKey: defaults.messageKey,
    safeMessage: defaults.safeMessage,
    correlationId,
    causeCode: safeCauseCode,
  });
}

export type AuthErrorContext =
  | 'signIn'
  | 'signUp'
  | 'resetPassword'
  | 'resendVerification'
  | 'updatePassword'
  | 'exchange';

/**
 * Normalizes auth errors to prevent account enumeration while preserving
 * rate-limit and network semantics.
 */
export function normalizeAuthError(
  raw: unknown,
  context: AuthErrorContext,
  correlationId: string = generateCorrelationId(),
): AppError {
  if (raw instanceof AppError) {
    return raw;
  }

  const { code: rawCode, status, message, name } = extractRawFields(raw);
  const lower = (message ?? '').toLowerCase();

  if (
    name === 'StorageError' ||
    rawCode === 'STORAGE_ERROR' ||
    lower.includes('securestore') ||
    lower.includes('keystore')
  ) {
    return new AppError({
      code: 'UNKNOWN',
      messageKey: 'auth.storageError',
      safeMessage: 'Oturum cihazda kaydedilemedi. Lütfen tekrar deneyin.',
      retryable: true,
      correlationId,
      causeCode: 'STORAGE_ERROR',
    });
  }

  if (
    status === 429 ||
    rawCode === 'over_request_rate_limit' ||
    rawCode === 'over_email_send_rate_limit' ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return new AppError({
      code: 'RATE_LIMIT',
      messageKey: 'auth.rateLimited',
      safeMessage: 'Çok fazla deneme yapıldı. Lütfen kısa süre sonra tekrar deneyin.',
      correlationId,
      causeCode: toSafeCauseCode(rawCode) ?? '429',
    });
  }

  const networkOrMapped = mapSupabaseError(raw, correlationId);
  if (networkOrMapped.code === 'NETWORK') {
    return networkOrMapped;
  }

  if (context === 'signIn') {
    return new AppError({
      code: 'AUTH_REQUIRED',
      messageKey: 'auth.invalidCredentials',
      safeMessage: 'E-posta veya parola hatalı.',
      retryable: false,
      correlationId,
      causeCode: 'AUTH_NORMALIZED',
    });
  }

  if (context === 'resetPassword') {
    return new AppError({
      code: 'VALIDATION',
      messageKey: 'auth.resetUnavailable',
      safeMessage: 'Şifre sıfırlama isteği işlenemedi. Bilgilerinizi kontrol edin.',
      retryable: false,
      correlationId,
      causeCode: 'AUTH_NORMALIZED',
    });
  }

  if (context === 'exchange') {
    return new AppError({
      code: 'AUTH_REQUIRED',
      messageKey: 'auth.callbackInvalid',
      safeMessage: 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.',
      retryable: false,
      correlationId,
      causeCode: toSafeCauseCode(rawCode) ?? 'PKCE_INVALID',
    });
  }

  if (context === 'updatePassword') {
    return new AppError({
      code: 'AUTH_REQUIRED',
      messageKey: 'auth.updatePasswordFailed',
      safeMessage: 'Parola güncellenemedi. Oturumunuzu yenileyip tekrar deneyin.',
      retryable: false,
      correlationId,
      causeCode: toSafeCauseCode(rawCode) ?? 'UPDATE_PASSWORD_FAILED',
    });
  }

  return new AppError({
    code: 'VALIDATION',
    messageKey: 'auth.signUpFailed',
    safeMessage: 'Kayıt işlemi tamamlanamadı. Bilgilerinizi kontrol edin.',
    retryable: false,
    correlationId,
    causeCode: 'AUTH_SIGNUP_NORMALIZED',
  });
}
