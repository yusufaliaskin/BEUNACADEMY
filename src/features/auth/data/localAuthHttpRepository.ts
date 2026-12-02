import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  AuthProviderId,
  AuthSession,
  DeleteAccountInput,
  PasswordRecoveryStart,
  PasswordResetInput,
  SignInInput,
  SignUpInput,
  SignUpOutcome,
} from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';

type SessionDto = {
  readonly session: AuthSession;
  readonly profile: { readonly id: string; readonly displayName: string };
  readonly role: 'student' | 'admin';
};

export interface LocalAuthHttpRepositoryOptions {
  readonly fetch?: typeof fetch;
}

const SESSION_PATH = '/api/auth/session';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSession(value: unknown): value is AuthSession {
  if (!isRecord(value) || !isRecord(value.user)) return false;
  const user = value.user;
  return typeof user.id === 'string' && user.id.length > 0 &&
    (typeof user.email === 'string' || user.email === null) &&
    (typeof user.emailConfirmedAt === 'string' || user.emailConfirmedAt === null) &&
    typeof value.expiresAtUnixSeconds === 'number' && Number.isFinite(value.expiresAtUnixSeconds) &&
    typeof value.isOfflineCached === 'boolean';
}

function parseSessionDto(value: unknown): SessionDto | null {
  if (!isRecord(value) || !isSession(value.session) || !isRecord(value.profile)) return null;
  if (typeof value.profile.id !== 'string' || !value.profile.id ||
      typeof value.profile.displayName !== 'string' ||
      (value.role !== 'student' && value.role !== 'admin')) return null;
  if (value.profile.id !== value.session.user.id) return null;
  return {
    session: {
      ...value.session,
      role: value.role,
      displayName: value.profile.displayName,
    },
    profile: { id: value.profile.id, displayName: value.profile.displayName },
    role: value.role,
  };
}

function appError(code: ConstructorParameters<typeof AppError>[0]['code'], messageKey: string, safeMessage: string, causeCode: string): AppError {
  return new AppError({ code, messageKey, safeMessage, causeCode });
}

function mapHttpError(status: number, code: unknown): AppError {
  const serverCode = typeof code === 'string' && /^[A-Z_]{1,40}$/.test(code) ? code : 'UNKNOWN';
  if (status === 401 || serverCode === 'AUTH_REQUIRED') {
    return appError('AUTH_REQUIRED', 'auth.invalidCredentials', 'E-posta veya parola hatalı ya da oturum geçersiz.', serverCode);
  }
  if (status === 403) return appError('FORBIDDEN', 'auth.requestForbidden', 'Bu işlem şu anda kullanılamıyor.', serverCode);
  if (status === 409) return appError('CONFLICT', 'auth.accountConflict', 'Bu işlem mevcut hesap bilgileriyle çakışıyor.', serverCode);
  if (status === 400 || status === 422) return appError('VALIDATION', 'auth.invalidInput', 'Girilen bilgileri kontrol edip yeniden deneyin.', serverCode);
  if (status === 429) return appError('RATE_LIMIT', 'auth.rateLimited', 'Çok fazla deneme yapıldı. Biraz bekleyip yeniden deneyin.', serverCode);
  if (status >= 500) return appError('NETWORK', 'error.network', 'Yerel kimlik servisine şu anda ulaşılamıyor.', serverCode);
  return appError('UNKNOWN', 'error.unknown', 'İşlem tamamlanamadı.', serverCode);
}

/** Same-origin adapter for the local authority. Session credentials remain HttpOnly cookies. */
export class LocalAuthHttpRepository implements AuthRepository {
  private readonly requestFetch: typeof fetch;
  private readonly listeners = new Set<(session: AuthSession | null, event?: string) => void>();
  private signUpInFlight = false;

  constructor(options: LocalAuthHttpRepositoryOptions = {}) {
    this.requestFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  private emit(session: AuthSession | null, event: string): void {
    for (const listener of this.listeners) listener(session, event);
  }

  private async request(path: string, method: 'GET' | 'POST', body?: unknown): Promise<Result<unknown>> {
    try {
      const response = await this.requestFetch(path, {
        method,
        credentials: 'same-origin',
        ...(body === undefined ? {} : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      });
      if (!response.ok) {
        let code: unknown;
        try {
          const payload: unknown = await response.json();
          if (isRecord(payload) && isRecord(payload.error)) code = payload.error.code;
        } catch { /* Body content is untrusted; status alone is enough for safe mapping. */ }
        return err(mapHttpError(response.status, code));
      }
      if (response.status === 204) return ok(undefined);
      let payload: unknown;
      try { payload = await response.json(); }
      catch { return err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz yanıt alındı.', 'INVALID_RESPONSE')); }
      if (!isRecord(payload) || !('data' in payload)) {
        return err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz yanıt alındı.', 'INVALID_RESPONSE'));
      }
      return ok(payload.data);
    } catch {
      return err(appError('NETWORK', 'error.network', 'Yerel kimlik servisine şu anda ulaşılamıyor.', 'LOCAL_AUTH_UNAVAILABLE'));
    }
  }

  async getSession(): Promise<Result<AuthSession | null>> {
    const result = await this.request(SESSION_PATH, 'GET');
    if (!result.ok) return result;
    if (result.data === null) return ok(null);
    const dto = parseSessionDto(result.data);
    return dto ? ok(dto.session) : err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz oturum alındı.', 'INVALID_SESSION_DTO'));
  }

  getSessionSnapshot(): Promise<Result<AuthSession | null>> {
    return this.getSession();
  }

  onAuthStateChange(listener: (session: AuthSession | null, event?: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async signInWithPassword(input: SignInInput): Promise<Result<AuthSession>> {
    const email = input.email.trim().toLowerCase();
    if (!email || !input.password) return err(appError('VALIDATION', 'auth.missingCredentials', 'E-posta ve parola alanları zorunludur.', 'AUTH_MISSING_FIELDS'));
    const result = await this.request('/api/auth/login', 'POST', { email, password: input.password });
    if (!result.ok) return result;
    const dto = parseSessionDto(result.data);
    if (!dto) return err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz oturum alındı.', 'INVALID_SESSION_DTO'));
    this.emit(dto.session, 'SIGNED_IN');
    return ok(dto.session);
  }

  async signUp(input: SignUpInput): Promise<Result<SignUpOutcome>> {
    if (!input.acceptTerms) return err(appError('VALIDATION', 'auth.termsRequired', 'Devam etmek için kullanım koşullarını onaylamanız gerekir.', 'TERMS_NOT_ACCEPTED'));
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!email || !displayName || input.password.length < 8) {
      return err(appError('VALIDATION', 'auth.invalidSignUpInput', 'Geçerli bir e-posta, ad soyad ve en az 8 karakterli parola girin.', 'SIGNUP_VALIDATION'));
    }
    if (this.signUpInFlight) return err(appError('PENDING', 'auth.signUpInProgress', 'Kayıt işleminiz sürüyor, lütfen bekleyin.', 'DOUBLE_SUBMIT_GUARD'));
    this.signUpInFlight = true;
    try {
      const result = await this.request('/api/auth/register', 'POST', { email, password: input.password, displayName, acceptTerms: true });
      if (!result.ok) return result;
      const dto = parseSessionDto(result.data);
      if (!dto) return err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz oturum alındı.', 'INVALID_SESSION_DTO'));
      this.emit(dto.session, 'SIGNED_IN');
      return ok({ requiresEmailVerification: false, session: dto.session });
    } finally {
      this.signUpInFlight = false;
    }
  }

  async signInWithProvider(_provider: AuthProviderId): Promise<Result<void>> {
    return err(appError(
      'FORBIDDEN',
      'auth.providerNotConfigured',
      'Sosyal giriş bu yerel geliştirme servisinde yapılandırılmadı.',
      'OAUTH_PROVIDER_NOT_CONFIGURED',
    ));
  }

  async requestPasswordReset(_input: PasswordResetInput): Promise<Result<void>> { return this.unsupported('PASSWORD_RESET_UNAVAILABLE'); }

  async beginPasswordRecovery(email: string): Promise<Result<PasswordRecoveryStart>> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      return err(appError('VALIDATION', 'auth.missingEmail', 'E-posta adresinizi girin.', 'RECOVERY_EMAIL_MISSING'));
    }
    const result = await this.request('/api/auth/recovery/request', 'POST', { email: normalized });
    if (!result.ok) return result;
    if (!isRecord(result.data)) {
      return err(appError('UNKNOWN', 'error.invalidResponse', 'Kimlik servisinden geçersiz yanıt alındı.', 'INVALID_RECOVERY_DTO'));
    }
    const code = typeof result.data.code === 'string' && result.data.code.length > 0 ? result.data.code : null;
    return result.data.delivery === 'development' && code
      ? ok({ delivery: 'development', code })
      : ok({ delivery: 'unavailable' });
  }

  async completePasswordRecovery(input: { readonly email: string; readonly code: string; readonly newPassword: string }): Promise<Result<void>> {
    const email = input.email.trim().toLowerCase();
    const code = input.code.trim();
    if (!email || !code || input.newPassword.length < 8) {
      return err(appError('VALIDATION', 'auth.recoveryFieldsInvalid', 'E-posta, kod ve en az 8 karakterli yeni parola girin.', 'RECOVERY_VALIDATION'));
    }
    const result = await this.request('/api/auth/recovery/complete', 'POST', { email, code, newPassword: input.newPassword });
    if (!result.ok) {
      if (result.error.code === 'VALIDATION') {
        return err(appError('VALIDATION', 'auth.recoveryCodeInvalid', 'Sıfırlama kodu geçersiz veya süresi dolmuş.', 'RECOVERY_CODE_INVALID'));
      }
      return result;
    }
    return ok(undefined);
  }

  async updatePassword(_newPassword: string): Promise<Result<void>> { return this.unsupported('PASSWORD_UPDATE_UNAVAILABLE'); }

  async changePassword(currentPassword: string, newPassword: string): Promise<Result<void>> {
    if (!currentPassword || currentPassword.length < 8 || !newPassword || newPassword.length < 8) {
      return err(appError('VALIDATION', 'auth.weakPassword', 'Parola en az 8 karakter olmalıdır.', 'PASSWORD_TOO_SHORT'));
    }
    if (currentPassword === newPassword) {
      return err(appError('VALIDATION', 'auth.samePassword', 'Yeni parola mevcut paroladan farklı olmalıdır.', 'PASSWORD_UNCHANGED'));
    }
    const result = await this.request('/api/me/password', 'POST', { currentPassword, newPassword });
    if (!result.ok) {
      if (result.error.code === 'VALIDATION') {
        return err(appError('VALIDATION', 'auth.currentPasswordInvalid', 'Mevcut parola hatalı.', 'CURRENT_PASSWORD_INVALID'));
      }
      return result;
    }
    return ok(undefined);
  }
  async exchangeAuthCode(_callbackUrl: string): Promise<Result<AuthSession>> { return this.unsupported('AUTH_CODE_EXCHANGE_UNAVAILABLE'); }
  async deleteAccount(_input: DeleteAccountInput): Promise<Result<void>> { return this.unsupported('ACCOUNT_DELETION_UNAVAILABLE'); }

  async signOut(_options?: { readonly clearPendingOnConfirm?: boolean }): Promise<Result<void>> {
    const result = await this.request('/api/auth/logout', 'POST');
    if (!result.ok) return result;
    this.emit(null, 'SIGNED_OUT');
    return ok(undefined);
  }

  private unsupported(capability: string): Result<never> {
    return err(appError('FORBIDDEN', 'auth.capabilityUnavailable', 'Bu kimlik işlemi yerel geliştirme servisinde desteklenmiyor.', capability));
  }
}
