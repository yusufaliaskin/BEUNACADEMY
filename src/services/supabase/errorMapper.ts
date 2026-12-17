import {
  AppError,
  DOMAIN_TOKEN_TO_ERROR_CODE,
  EDGE_ERROR_CODE_TO_ERROR_CODE,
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

/** Edge Function machine codes are SCREAMING_SNAKE; anything else is untrusted text. */
const EDGE_MACHINE_CODE_PATTERN = /^[A-Z0-9_]{1,48}$/;

/**
 * Reads the non-PII failure descriptor of an Edge Function invocation error: the
 * HTTP status plus the server's machine `error.code` (e.g. `CAPTCHA_REQUIRED`),
 * which `supabase-js` leaves in the unread response held on `context`. Only the
 * code is taken and it must look like a code; the server-authored message text is
 * never read, so upstream bodies cannot reach logs or UI. A consumed or non-JSON
 * body simply yields the status.
 */
export async function describeEdgeFunctionError(
  raw: unknown,
): Promise<{ readonly status?: number; readonly code?: string }> {
  const { status, code } = extractRawFields(raw);
  if (!raw || typeof raw !== 'object' || !('context' in raw)) return { status, code };
  const context = (raw as { context?: unknown }).context;
  if (!context || typeof context !== 'object') return { status, code };
  const response = context as { status?: unknown; json?: unknown };
  const contextStatus = typeof response.status === 'number' ? response.status : status;
  if (code || typeof response.json !== 'function') return { status: contextStatus, code };
  try {
    const body = (await (response.json as () => Promise<unknown>)()) as { error?: { code?: unknown } };
    const edgeCode = typeof body?.error?.code === 'string' ? body.error.code : '';
    return {
      status: contextStatus,
      code: EDGE_MACHINE_CODE_PATTERN.test(edgeCode) ? edgeCode : undefined,
    };
  } catch {
    return { status: contextStatus };
  }
}

/**
 * Detects Supabase Auth / Turnstile CAPTCHA rejection responses (AuthApiError
 * `captcha_failed`, an Edge Function `CAPTCHA_*` code, HTTP 400 "captcha protection"
 * or Turnstile failures) so they surface a dedicated retryable message instead of
 * generic credential or session errors.
 */
function isCaptchaFailure(rawCode: string | undefined, message: string | undefined): boolean {
  const code = (rawCode ?? '').toLowerCase();
  if (code === 'captcha_failed' || code.includes('captcha') || code.includes('turnstile')) return true;
  const lower = (message ?? '').toLowerCase();
  return (
    lower.includes('captcha_failed') ||
    lower.includes('captcha protection') ||
    lower.includes('captcha verification') ||
    lower.includes('captcha') ||
    lower.includes('turnstile')
  );
}

function captchaFailure(correlationId: string): AppError {
  return new AppError({
    code: 'VALIDATION',
    messageKey: 'auth.captchaFailed',
    safeMessage: 'Doğrulama başlatılamadı.',
    retryable: true,
    correlationId,
    causeCode: 'CAPTCHA_FAILED',
  });
}

interface EdgeErrorDescriptor {
  readonly code: AppErrorCode;
  readonly messageKey: string;
  readonly safeMessage: string;
  readonly retryable: boolean;
}

/**
 * Dedicated descriptors for the account-deletion Edge machine codes. Every code
 * carries its own instruction: an older client is told to update, a temporary
 * auth-service outage stays retryable, and a server misconfiguration is neither
 * the user's fault nor worth an endless retry loop.
 */
const EDGE_ERROR_DESCRIPTORS: Readonly<Record<string, EdgeErrorDescriptor>> = {
  REAUTH_CAPTCHA_REQUIRED: {
    code: EDGE_ERROR_CODE_TO_ERROR_CODE.REAUTH_CAPTCHA_REQUIRED,
    messageKey: 'auth.reauthCaptchaRequired',
    safeMessage:
      'Kimlik doğrulama için güvenlik doğrulaması gerekli. Uygulamayı güncelleyip tekrar deneyin.',
    retryable: false,
  },
  REAUTH_UNAVAILABLE: {
    code: EDGE_ERROR_CODE_TO_ERROR_CODE.REAUTH_UNAVAILABLE,
    messageKey: 'auth.reauthUnavailable',
    safeMessage: 'Kimlik doğrulama servisi şu anda yanıt vermiyor. Lütfen birazdan tekrar deneyin.',
    retryable: true,
  },
  ACCOUNT_DELETE_FAILED: {
    code: EDGE_ERROR_CODE_TO_ERROR_CODE.ACCOUNT_DELETE_FAILED,
    messageKey: 'error.accountDeleteFailed',
    safeMessage: 'Hesap silme talebi oluşturulamadı. Lütfen tekrar deneyin.',
    retryable: true,
  },
  CONFIGURATION_ERROR: {
    code: EDGE_ERROR_CODE_TO_ERROR_CODE.CONFIGURATION_ERROR,
    messageKey: 'error.deleteServiceMisconfigured',
    safeMessage:
      'Hesap silme servisi şu anda yapılandırılamadı. Lütfen destek kanalından iletişime geçin.',
    retryable: false,
  },
};

/**
 * Resolves an Edge machine code, either as the server's `code` field or as an
 * exact token inside the message. Matching stays case-insensitive but token
 * based, so an unrelated body cannot steer the client into another class.
 */
function edgeErrorDescriptor(
  rawCode: string | undefined,
  message: string | undefined,
): EdgeErrorDescriptor | null {
  if (rawCode) {
    const direct = EDGE_ERROR_DESCRIPTORS[rawCode];
    if (direct) return direct;
  }
  if (!message) return null;
  const upper = message.toUpperCase();
  for (const [code, descriptor] of Object.entries(EDGE_ERROR_DESCRIPTORS)) {
    if (upper.includes(code)) return descriptor;
  }
  return null;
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

  // The Edge machine codes are matched before the CAPTCHA heuristics: they carry
  // their own instruction (update the app, retry later) and `REAUTH_CAPTCHA_REQUIRED`
  // would otherwise be swallowed by the generic challenge-failure branch.
  const edgeDescriptor = edgeErrorDescriptor(rawCode, message);
  if (edgeDescriptor) {
    return new AppError({
      code: edgeDescriptor.code,
      messageKey: edgeDescriptor.messageKey,
      safeMessage: edgeDescriptor.safeMessage,
      retryable: edgeDescriptor.retryable,
      correlationId,
      causeCode: toSafeCauseCode(rawCode) ?? undefined,
    });
  }

  // CAPTCHA checks run before timeout/abort heuristics: GoTrue reports challenge
  // failures as HTTP 400 messages such as "(timeout-or-duplicate)".
  if (isCaptchaFailure(rawCode, message)) {
    return captchaFailure(correlationId);
  }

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
  } else if (status === 422) {
    mappedCode = 'VALIDATION';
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

  const edgeDescriptor = edgeErrorDescriptor(rawCode, message);
  if (edgeDescriptor) {
    return new AppError({
      code: edgeDescriptor.code,
      messageKey: edgeDescriptor.messageKey,
      safeMessage: edgeDescriptor.safeMessage,
      retryable: edgeDescriptor.retryable,
      correlationId,
      causeCode: toSafeCauseCode(rawCode) ?? undefined,
    });
  }

  if (isCaptchaFailure(rawCode, message)) {
    return captchaFailure(correlationId);
  }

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
    const isExpiredOrConsumed =
      rawCode === 'otp_expired' ||
      lower.includes('expired') ||
      lower.includes('already been used') ||
      lower.includes('invalid or has expired');
    return new AppError({
      code: 'AUTH_REQUIRED',
      messageKey: 'auth.callbackInvalid',
      safeMessage: isExpiredOrConsumed
        ? 'Doğrulama bağlantısının süresi dolmuş veya daha önce kullanılmış. Güvenlik taraması bağlantıyı önceden tüketmiş olabilir; lütfen yeni bir bağlantı isteyin.'
        : 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.',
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
