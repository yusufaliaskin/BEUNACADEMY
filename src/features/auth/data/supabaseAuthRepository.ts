import type { QueryClient } from '@tanstack/react-query';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { env, isTurnstileCaptchaExpected, resolveSupabasePublicConfig } from '@/config/env';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  AccessPolicyMode,
  AuthCallbackSession,
  AuthProviderId,
  AuthSession,
  DeleteAccountInput,
  PasswordResetInput,
  SignInInput,
  SignUpInput,
  SignUpOutcome,
} from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { clearCachedSession, readCachedSession, writeCachedSession } from '@/services/auth/sessionCache';
import { authCallbackUrl, PkceReplayTracker, validateAuthRedirectUrl, validatePkceCallback } from '@/services/auth/pkce';
import { getSupabaseClient } from '@/services/supabase/client';
import { createTimedFetch } from '@/services/supabase/timedFetch';
import {
  deriveDisplayName,
  isDeletionConfirmationValid,
  isValidEmail,
  validatePersonName,
} from '@/features/auth/domain/accountValidation';
import { revokePushRegistration } from '@/services/device/pushRegistration';
import { clearWidgetsForSignedOut } from '@/services/device/widgetSync';
import {
  describeEdgeFunctionError,
  generateCorrelationId,
  logSafeError,
  mapSupabaseError,
  normalizeAuthError,
} from '@/services/supabase/errorMapper';

export type ExtendedAccessPolicyMode =
  | AccessPolicyMode
  | 'invite_or_allowlist'
  | 'open_registration'
  | 'university_restricted';

export interface SupabaseAuthRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly queryClient?: QueryClient;
  readonly accessPolicyMode?: ExtendedAccessPolicyMode;
  readonly allowedUniversityDomains?: readonly string[];
  readonly replayTracker?: PkceReplayTracker;
}

const DEFAULT_UNIVERSITY_DOMAINS = ['beun.edu.tr'] as const;
const EMAIL_OTP_TYPES = new Set(['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']);

function hasInstructorInvitation(session: Session): boolean {
  return typeof session.user.user_metadata?.instructor_invitation_id === 'string';
}

async function acceptInstructorInvitation(client: SupabaseClient<Database>): Promise<Result<boolean>> {
  const { data, error } = await (client as unknown as {
    rpc(name: 'accept_instructor_invitation'): PromiseLike<{ data: unknown; error: unknown }>;
  }).rpc('accept_instructor_invitation');
  return error ? err(mapSupabaseError(error)) : ok(data === true);
}

function getBrowserOrigin(): string | undefined {
  return Platform.OS === 'web' && typeof window !== 'undefined' ? window.location?.origin : undefined;
}

function mapSupabaseSession(session: Session, isOfflineCached = false): AuthSession {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = session.expires_at ?? now + 3600;
  return {
    user: {
      id: session.user.id,
      email: session.user.email ?? null,
      emailConfirmedAt: session.user.email_confirmed_at ?? null,
      createdAt: session.user.created_at ?? null,
      providers: Array.from(new Set((session.user.identities ?? []).map((identity) => identity.provider))),
    },
    expiresAtUnixSeconds: expiresAt,
    isOfflineCached,
  };
}

function isSessionExpired(session: AuthSession, nowUnix = Math.floor(Date.now() / 1000)): boolean {
  return session.expiresAtUnixSeconds <= nowUnix;
}

/** A transport failure must never be interpreted as a revoked session. */
function isNetworkFailure(caught: unknown): boolean {
  if (!caught) return false;
  if (caught instanceof Error) {
    if (/network|fetch|timeout|etimedout|econn|enotfound|eai_again|socket|offline/i.test(caught.message)) {
      return true;
    }
  }
  const mapped = mapSupabaseError(caught);
  return mapped.code === 'NETWORK';
}

function clearWidgetsBestEffort(): void {
  try {
    clearWidgetsForSignedOut();
  } catch {
    // Widget cleanup is best effort and must never block logout.
  }
}

/** Refresh a little before expiry so a cold start does not race the expiry boundary. */
const REFRESH_LEEWAY_SECONDS = 90;
const MFA_CHECK_TIMEOUT_MS = 8_000;
const PROVIDER_SETTINGS_TIMEOUT_MS = 8_000;

async function withBoundedTimeout<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error('The operation timed out.');
      error.name = 'TimeoutError';
      reject(error);
    }, timeoutMs);
  });
  try {
    const opPromise = Promise.resolve().then(operation);
    void opPromise.catch(() => undefined);
    return await Promise.race([opPromise, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Supabase-backed implementation of AuthRepository with PKCE, policy-gated sign-up,
 * double-submit protection, account-enumeration normalization, and account-scoped cache isolation.
 */
export class SupabaseAuthRepository implements AuthRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly queryClient?: QueryClient;
  private readonly accessPolicyMode: ExtendedAccessPolicyMode;
  private readonly allowedUniversityDomains: readonly string[];
  private readonly replayTracker: PkceReplayTracker;
  private readonly inFlightSignIns = new Map<string, Promise<Result<AuthSession>>>();
  private signUpInFlight = false;

  constructor(options: SupabaseAuthRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.queryClient = options.queryClient;
    this.accessPolicyMode =
      options.accessPolicyMode ??
      (process.env.ACCESS_POLICY_MODE as ExtendedAccessPolicyMode | undefined) ??
      env.EXPO_PUBLIC_AUTH_POLICY;
    this.allowedUniversityDomains = options.allowedUniversityDomains ?? DEFAULT_UNIVERSITY_DOMAINS;
    this.replayTracker = options.replayTracker ?? new PkceReplayTracker();
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.injectedClient) {
      return ok(this.injectedClient);
    }
    return getSupabaseClient();
  }

  /**
   * Restores the persisted session. Refreshes near expiry; if that refresh fails
   * only because the device is offline, the last safe identity snapshot is used
   * (OFFLINE_RESTORED) instead of forcing a new login. A real revocation clears it.
   */
  private async restorePersistedSession(
    client: SupabaseClient<Database>,
  ): Promise<Result<AuthSession | null>> {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;

      if (!data.session) {
        await clearCachedSession();
        return ok(null);
      }

      let mapped = mapSupabaseSession(data.session, false);
      const nowUnix = Math.floor(Date.now() / 1000);
      if (mapped.expiresAtUnixSeconds - nowUnix <= REFRESH_LEEWAY_SECONDS) {
        const refreshed = await client.auth.refreshSession();
        if (!refreshed.error && refreshed.data.session) {
          mapped = mapSupabaseSession(refreshed.data.session, false);
        } else if (isNetworkFailure(refreshed.error)) {
          return ok(await readCachedSession());
        } else {
          await clearCachedSession();
          return ok(null);
        }
      }

      await writeCachedSession(mapped);
      return ok(mapped);
    } catch (caught) {
      if (isNetworkFailure(caught)) {
        return ok(await readCachedSession());
      }
      const cached = await readCachedSession();
      if (cached) return ok(cached);
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async getSession(): Promise<Result<AuthSession | null>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const restored = await this.restorePersistedSession(clientRes.data);
    if (!restored.ok) return restored;
    if (!restored.data) {
      this.accountScope.transitionAccount(null, this.queryClient);
      return ok(null);
    }
    if (!isSessionExpired(restored.data)) {
      this.accountScope.transitionAccount(restored.data.user.id, this.queryClient);
    }
    return restored;
  }

  async getSessionSnapshot(): Promise<Result<AuthSession | null>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const restored = await this.restorePersistedSession(clientRes.data);
    if (!restored.ok) return restored;
    if (restored.data && isSessionExpired(restored.data) && !restored.data.isOfflineCached) return ok(null);
    return restored;
  }

  onAuthStateChange(listener: (session: AuthSession | null, event?: string) => void): () => void {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) {
      return () => {};
    }

    const { data } = clientRes.data.auth.onAuthStateChange((event, session) => {
      if (!session) {
        if (event === 'SIGNED_OUT') {
          void clearCachedSession().catch(() => undefined);
          // External revocation (refresh failure) bypasses signOut(); the previous
          // account's widget data must not survive on the launcher.
          clearWidgetsBestEffort();
        }
        listener(null, event);
        return;
      }
      const mapped = mapSupabaseSession(session, false);
      if (isSessionExpired(mapped)) {
        listener(null, event);
        return;
      }
      void writeCachedSession(mapped).catch(() => undefined);
      listener(mapped, event);
    });

    return () => {
      data.subscription.unsubscribe();
    };
  }

  async signInWithPassword(input: SignInInput): Promise<Result<AuthSession>> {
    const email = input.email.trim().toLowerCase();
    if (!email || !input.password) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.missingCredentials',
          safeMessage: 'E-posta ve parola alanları zorunludur.',
          causeCode: 'AUTH_MISSING_FIELDS',
        }),
      );
    }

    const existing = this.inFlightSignIns.get(email);
    if (existing) {
      return existing;
    }

    const promise = this.performSignIn(email, input.password, input.captchaToken).finally(() => {
      this.inFlightSignIns.delete(email);
    });
    this.inFlightSignIns.set(email, promise);
    return promise;
  }

  private async performSignIn(
    email: string,
    password: string,
    captchaToken?: string,
  ): Promise<Result<AuthSession>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    const correlationId = generateCorrelationId();
    const trimmedCaptcha = captchaToken?.trim();
    try {
      const { data, error } = await clientRes.data.auth.signInWithPassword({
        email,
        password,
        ...(trimmedCaptcha ? { options: { captchaToken: trimmedCaptcha } } : {}),
      });

      if (error || !data.session) {
        const normalized = normalizeAuthError(
          error ?? { message: 'Invalid login credentials' },
          'signIn',
          correlationId,
        );
        logSafeError(normalized);
        return err(normalized);
      }

      // Recover an interrupted acceptance only after password sign-in proves the account has a password.
      if (hasInstructorInvitation(data.session)) {
        try {
          const accepted = await acceptInstructorInvitation(clientRes.data);
          if (!accepted.ok) logSafeError(accepted.error);
        } catch (caught) {
          logSafeError(mapSupabaseError(caught));
        }
      }
      const mapped = mapSupabaseSession(data.session, false);
      try {
        await writeCachedSession(mapped);
      } catch {
        // Offline identity cache is best effort and must never block a valid sign-in.
      }
      this.accountScope.transitionAccount(mapped.user.id, this.queryClient);
      return ok(mapped);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'signIn', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async resendVerificationEmail(
    email: string,
    options?: { readonly captchaToken?: string },
  ): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.emailRequired',
        safeMessage: 'Doğrulama e-postası için adres gerekli.',
      }));
    }
    const trimmedCaptcha = options?.captchaToken?.trim();
    try {
      const { error } = await clientRes.data.auth.resend({
        type: 'signup',
        email: normalizedEmail,
        options: {
          emailRedirectTo: authCallbackUrl(getBrowserOrigin()),
          ...(trimmedCaptcha ? { captchaToken: trimmedCaptcha } : {}),
        },
      });
      if (error) {
        const normalized = normalizeAuthError(error, 'resendVerification');
        logSafeError(normalized);
        return err(normalized);
      }
      return ok(undefined);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'resendVerification');
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async signUp(input: SignUpInput): Promise<Result<SignUpOutcome>> {
    if (
      this.accessPolicyMode === 'invite_or_allowlist' ||
      this.accessPolicyMode === 'closed_staging'
    ) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'auth.signUpDisabled',
          safeMessage: 'Kayıt işlemi şu anda yalnızca davetiye veya yetkili hesaplarla açıktır.',
          causeCode: 'ACCESS_POLICY_CLOSED',
        }),
      );
    }

    if (!input.acceptTerms) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.termsRequired',
          safeMessage: 'Devam etmek için kullanım koşullarını onaylamanız gerekir.',
          causeCode: 'TERMS_NOT_ACCEPTED',
        }),
      );
    }

    const email = input.email.trim().toLowerCase();
    const name = validatePersonName({ firstName: input.firstName, lastName: input.lastName });
    const displayName = deriveDisplayName(name.firstName, name.lastName);
    if (!isValidEmail(email) || !input.password || input.password.length < 8 || !name.ok) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.invalidSignUpInput',
          safeMessage: name.errors.firstName ?? name.errors.lastName ??
            'Geçerli bir e-posta, ad, soyad ve en az 8 karakterli parola girin.',
          causeCode: 'SIGNUP_VALIDATION',
        }),
      );
    }

    if (
      this.accessPolicyMode === 'university_domain' ||
      this.accessPolicyMode === 'university_restricted'
    ) {
      const domain = email.split('@')[1] ?? '';
      const allowed = this.allowedUniversityDomains.some(
        (d) => domain === d || domain.endsWith(`.${d}`),
      );
      if (!allowed) {
        return err(
          new AppError({
            code: 'FORBIDDEN',
            messageKey: 'auth.universityDomainRequired',
            safeMessage: 'Yalnızca kurumsal üniversite e-posta adresleri ile kayıt olunabilir.',
            causeCode: 'DOMAIN_NOT_ALLOWED',
          }),
        );
      }
    }

    if (this.signUpInFlight) {
      return err(
        new AppError({
          code: 'PENDING',
          messageKey: 'auth.signUpInProgress',
          safeMessage: 'Kayıt işleminiz sürüyor, lütfen bekleyin.',
          causeCode: 'DOUBLE_SUBMIT_GUARD',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    this.signUpInFlight = true;
    const correlationId = generateCorrelationId();
    const trimmedCaptcha = input.captchaToken?.trim();
    try {
      const { data, error } = await clientRes.data.auth.signUp({
        email,
        password: input.password,
        options: {
          data: {
            display_name: displayName,
            first_name: name.firstName,
            last_name: name.lastName,
          },
          emailRedirectTo: authCallbackUrl(getBrowserOrigin()),
          ...(trimmedCaptcha ? { captchaToken: trimmedCaptcha } : {}),
        },
      });

      if (error) {
        const normalized = normalizeAuthError(error, 'signUp', correlationId);
        logSafeError(normalized);
        return err(normalized);
      }

      const mappedSession = data.session ? mapSupabaseSession(data.session, false) : null;
      if (mappedSession) {
        await writeCachedSession(mappedSession);
        this.accountScope.transitionAccount(mappedSession.user.id, this.queryClient);
      }

      return ok({
        requiresEmailVerification: mappedSession === null,
        session: mappedSession,
      });
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'signUp', correlationId);
      logSafeError(normalized);
      return err(normalized);
    } finally {
      this.signUpInFlight = false;
    }
  }

  async listSignInProviders(signal?: AbortSignal): Promise<Result<readonly AuthProviderId[]>> {
    const config = resolveSupabasePublicConfig();
    if (!config) return ok([]);

    try {
      const timed = createTimedFetch(PROVIDER_SETTINGS_TIMEOUT_MS);
      const response = await timed(`${config.url.replace(/\/$/, '')}/auth/v1/settings`, {
        headers: { apikey: config.key },
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
      if (!response.ok) return err(mapSupabaseError({ status: response.status }));
      const settings = await response.json() as { external?: Partial<Record<AuthProviderId, unknown>> };
      const providers: readonly AuthProviderId[] = ['google', 'apple'];
      return ok(providers.filter((provider) => settings?.external?.[provider] === true));
    } catch (error) {
      return err(mapSupabaseError(error));
    }
  }

  /**
   * Starts OAuth through Supabase PKCE. Web navigates the current tab; native opens
   * the system browser, captures the deep-link callback and exchanges the code.
   */
  async signInWithProvider(provider: AuthProviderId): Promise<Result<AuthSession | null>> {
    if (provider !== 'google' && provider !== 'apple') {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.providerUnsupported',
        safeMessage: 'Bu giriş yöntemi desteklenmiyor.',
        retryable: false,
      }));
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const correlationId = generateCorrelationId();
    const webOrigin = getBrowserOrigin();

    try {
      if (webOrigin) {
        const { error } = await client.auth.signInWithOAuth({
          provider,
          options: { redirectTo: authCallbackUrl(webOrigin) },
        });
        if (error) {
          const normalized = normalizeAuthError(error, 'signIn', correlationId);
          logSafeError(normalized);
          return err(normalized);
        }
        return ok(null);
      }

      const redirectTo = authCallbackUrl();
      const { data, error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) {
        const normalized = normalizeAuthError(error, 'signIn', correlationId);
        logSafeError(normalized);
        return err(normalized);
      }
      if (!data?.url) {
        return err(new AppError({
          code: 'UNKNOWN',
          messageKey: 'auth.providerStartFailed',
          safeMessage: 'Sosyal giriş başlatılamadı. Lütfen tekrar deneyin.',
          retryable: true,
        }));
      }

      const browserResult = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (browserResult.type !== 'success' || !browserResult.url) {
        return err(new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'auth.providerCancelled',
          safeMessage: 'Sosyal giriş iptal edildi.',
          retryable: true,
          causeCode: `OAUTH_${browserResult.type.toUpperCase()}`,
        }));
      }

      const exchanged = await this.exchangeAuthCode(browserResult.url);
      if (!exchanged.ok) return exchanged;
      return ok(exchanged.data);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'signIn', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async requestPasswordReset(input: PasswordResetInput): Promise<Result<void>> {
    const email = input.email.trim().toLowerCase();
    if (!email) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.emailRequired',
          safeMessage: 'E-posta adresi zorunludur.',
          causeCode: 'EMAIL_REQUIRED',
        }),
      );
    }

    const webOrigin = getBrowserOrigin();
    const webOrigins = webOrigin ? [webOrigin] : [];
    const redirectValidation = validateAuthRedirectUrl(input.redirectUrl, webOrigins);
    if (!redirectValidation.ok) {
      return redirectValidation;
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    const correlationId = generateCorrelationId();
    const trimmedCaptcha = input.captchaToken?.trim();
    try {
      const { error } = await clientRes.data.auth.resetPasswordForEmail(email, {
        redirectTo: redirectValidation.data,
        ...(trimmedCaptcha ? { captchaToken: trimmedCaptcha } : {}),
      });

      if (error) {
        const normalized = normalizeAuthError(error, 'resetPassword', correlationId);
        logSafeError(normalized);
        if (
          normalized.code === 'RATE_LIMIT' ||
          normalized.code === 'NETWORK' ||
          normalized.causeCode === 'CAPTCHA_FAILED'
        ) {
          return err(normalized);
        }
        // Normalize non-rate-limit errors to avoid account enumeration
        return ok(undefined);
      }

      return ok(undefined);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'resetPassword', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async updatePassword(newPassword: string, options?: { readonly acceptInstructorInvite?: boolean }): Promise<Result<void>> {
    if (!newPassword || newPassword.length < 8) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.weakPassword',
          safeMessage: 'Parola en az 8 karakter olmalıdır.',
          causeCode: 'PASSWORD_TOO_SHORT',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    const correlationId = generateCorrelationId();
    try {
      const { data: sessionData } = await clientRes.data.auth.getSession();
      if (!sessionData.session) {
        return err(
          new AppError({
            code: 'AUTH_REQUIRED',
            messageKey: 'error.authRequired',
            safeMessage: 'Parola güncellemek için aktif oturum gereklidir.',
            causeCode: 'NO_ACTIVE_SESSION',
          }),
        );
      }

      const { error } = await clientRes.data.auth.updateUser({ password: newPassword });
      if (error) {
        const normalized = normalizeAuthError(error, 'updatePassword', correlationId);
        logSafeError(normalized);
        return err(normalized);
      }

      if (options?.acceptInstructorInvite) {
        let accepted: Result<boolean>;
        try {
          accepted = await acceptInstructorInvitation(clientRes.data);
        } catch (caught) {
          accepted = err(mapSupabaseError(caught));
        }
        if (!accepted.ok) {
          logSafeError(accepted.error);
          return err(new AppError({ code: 'PENDING', messageKey: 'auth.instructorInvitePending',
            safeMessage: 'Parolanız kaydedildi. Daveti tamamlamak için yeni parolanızla giriş yapın.',
            causeCode: 'INVITE_PASSWORD_SET' }));
        }
        if (!accepted.data) {
          return err(new AppError({ code: 'FORBIDDEN', messageKey: 'auth.invalidInstructorInvite',
            safeMessage: 'Eğitmen daveti artık geçerli değil. Yeni davet için yöneticiyle iletişime geçin.' }));
        }
      }
      return ok(undefined);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'updatePassword', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<Result<void>> {
    if (!currentPassword || currentPassword.length < 8) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.currentPasswordInvalid',
        safeMessage: 'Mevcut parola hatalı.',
        causeCode: 'CURRENT_PASSWORD_TOO_SHORT',
      }));
    }
    if (!newPassword || newPassword.length < 8) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.weakPassword',
        safeMessage: 'Parola en az 8 karakter olmalıdır.',
        causeCode: 'PASSWORD_TOO_SHORT',
      }));
    }
    if (currentPassword === newPassword) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.samePassword',
        safeMessage: 'Yeni parola mevcut paroladan farklı olmalıdır.',
        causeCode: 'PASSWORD_UNCHANGED',
      }));
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;
    const correlationId = generateCorrelationId();
    try {
      const { data } = await client.auth.getSession();
      const email = data.session?.user.email;
      if (!data.session || !email) {
        return err(new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Parola değiştirmek için aktif oturum gereklidir.',
          causeCode: 'NO_ACTIVE_SESSION',
        }));
      }
      const { error: verifyError } = await client.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (verifyError) {
        return err(new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.currentPasswordInvalid',
          safeMessage: 'Mevcut parola hatalı.',
          causeCode: 'CURRENT_PASSWORD_INVALID',
        }));
      }
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        const normalized = normalizeAuthError(error, 'updatePassword', correlationId);
        logSafeError(normalized);
        return err(normalized);
      }
      return ok(undefined);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'updatePassword', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async getPendingMfa(): Promise<Result<{ factorId: string } | null>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      return await withBoundedTimeout(async () => {
        const level = await clientRes.data.auth.mfa.getAuthenticatorAssuranceLevel();
        if (level.error) return err(mapSupabaseError(level.error));
        if (level.data?.currentLevel !== 'aal1' || level.data?.nextLevel !== 'aal2') return ok(null);
        const factors = await clientRes.data.auth.mfa.listFactors();
        if (factors.error) return err(mapSupabaseError(factors.error));
        const factor = factors.data?.totp?.find((item) => item.status === 'verified');
        return ok(factor ? { factorId: factor.id } : null);
      }, MFA_CHECK_TIMEOUT_MS);
    } catch (caught) {
      return err(mapSupabaseError(caught));
    }
  }

  async verifyMfaCode(code: string): Promise<Result<AuthSession>> {
    if (!/^\d{6}$/.test(code.trim())) {
      return err(new AppError({
        code: 'VALIDATION', messageKey: 'auth.mfaCodeInvalid',
        safeMessage: '6 haneli doğrulama kodunu girin.', retryable: false,
      }));
    }
    const pending = await this.getPendingMfa();
    if (!pending.ok) return pending;
    if (!pending.data) return err(new AppError({
      code: 'VALIDATION', messageKey: 'auth.mfaNotPending',
      safeMessage: 'İki aşamalı doğrulama gerekmiyor.', retryable: false,
    }));
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const correlationId = generateCorrelationId();
    try {
      const challenge = await clientRes.data.auth.mfa.challenge({ factorId: pending.data.factorId });
      if (challenge.error || !challenge.data) return err(normalizeAuthError(challenge.error ?? { message: 'challenge failed' }, 'exchange', correlationId));
      const verify = await clientRes.data.auth.mfa.verify({
        factorId: pending.data.factorId, challengeId: challenge.data.id, code: code.trim(),
      });
      if (verify.error) return err(normalizeAuthError(verify.error, 'exchange', correlationId));
      const sessionRes = await clientRes.data.auth.getSession();
      if (sessionRes.error || !sessionRes.data.session) {
        return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Oturum doğrulanamadı.' }));
      }
      const mapped = mapSupabaseSession(sessionRes.data.session, false);
      await writeCachedSession(mapped);
      this.accountScope.transitionAccount(mapped.user.id, this.queryClient);
      return ok(mapped);
    } catch (caught) {
      return err(normalizeAuthError(caught, 'exchange', correlationId));
    }
  }

  async signOutOthers(): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    try {
      const { error } = await clientRes.data.auth.signOut({ scope: 'others' });
      if (error) return err(mapSupabaseError(error));
      return ok(undefined);
    } catch (caught) {
      return err(mapSupabaseError(caught));
    }
  }

  async updateEmail(newEmail: string): Promise<Result<void>> {
    const email = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.emailInvalid',
        safeMessage: 'Geçerli bir e-posta adresi girin.',
        retryable: false,
      }));
    }
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const correlationId = generateCorrelationId();
    try {
      const { error } = await clientRes.data.auth.updateUser(
        { email },
        { emailRedirectTo: authCallbackUrl(getBrowserOrigin()) },
      );
      if (error) {
        const normalized = normalizeAuthError(error, 'updatePassword', correlationId);
        logSafeError(normalized);
        return err(normalized);
      }
      return ok(undefined);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'updatePassword', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async exchangeAuthCode(callbackUrl: string): Promise<Result<AuthCallbackSession>> {
    const webOrigin = getBrowserOrigin();
    const webOrigins = webOrigin ? [webOrigin] : [];
    const redirect = validateAuthRedirectUrl(callbackUrl, webOrigins);
    if (!redirect.ok) return redirect;
    const params = new URL(redirect.data).searchParams;
    const tokenHash = params.get('token_hash');
    const otpType = params.get('type');
    const hasEmailToken = params.has('token_hash');
    if (hasEmailToken && (
      params.has('code') || params.has('error') || params.getAll('token_hash').length !== 1 ||
      params.getAll('type').length !== 1 || !tokenHash || !/^[A-Za-z0-9._-]{8,512}$/.test(tokenHash) ||
      !otpType || !EMAIL_OTP_TYPES.has(otpType)
    )) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'auth.malformedCallback',
        safeMessage: 'Doğrulama bağlantısı geçersiz.',
        causeCode: 'AUTH_EMAIL_TOKEN_MALFORMED',
      }));
    }

    const pkce = hasEmailToken ? null : validatePkceCallback(callbackUrl, this.replayTracker, undefined, webOrigins);
    if (pkce && !pkce.ok) return pkce;

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    const correlationId = generateCorrelationId();
    try {
      const { data, error } = pkce
        ? await clientRes.data.auth.exchangeCodeForSession(pkce.data.code)
        : await clientRes.data.auth.verifyOtp({ token_hash: tokenHash!, type: otpType! });

      if (error || !data.session) {
        const normalized = normalizeAuthError(
          error ?? { message: 'Auth callback exchange failed' },
          'exchange',
          correlationId,
        );
        logSafeError(normalized);
        return err(normalized);
      }

      const mapped = mapSupabaseSession(data.session, false);
      await writeCachedSession(mapped);
      this.accountScope.transitionAccount(mapped.user.id, this.queryClient);
      const isRecovery = pkce ? 'redirectType' in data && data.redirectType === 'recovery' : otpType === 'recovery';
      const isInvitation = otpType === 'invite' || (!isRecovery && hasInstructorInvitation(data.session) &&
        'redirectType' in data && data.redirectType === 'invite');
      if (isInvitation) return ok({ ...mapped, purpose: 'instructor-invite' });
      return ok(isRecovery ? { ...mapped, purpose: 'password-recovery' } : mapped);
    } catch (caught) {
      const normalized = normalizeAuthError(caught, 'exchange', correlationId);
      logSafeError(normalized);
      return err(normalized);
    }
  }

  async signOut(_options?: { readonly clearPendingOnConfirm?: boolean }): Promise<Result<void>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) {
      try {
        await clearCachedSession();
      } catch {
        // Best effort.
      }
      clearWidgetsBestEffort();
      this.accountScope.transitionAccount(null, this.queryClient);
      return clientRes;
    }

    try {
      // Revoke while the JWT is still valid so a signed-out device stops receiving
      // pushes for this account immediately. Failure here must never block logout.
      try {
        await revokePushRegistration(clientRes.data);
      } catch {
        // Best effort.
      }
      const { error } = await clientRes.data.auth.signOut();
      this.accountScope.transitionAccount(null, this.queryClient);

      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      this.accountScope.transitionAccount(null, this.queryClient);
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    } finally {
      try {
        await clearCachedSession();
      } catch {
        // Best effort cleanup so offline cached identity is never retained on logout failure.
      }
      clearWidgetsBestEffort();
    }
  }

  async deleteAccount(input: DeleteAccountInput): Promise<Result<void>> {
    if (!isDeletionConfirmationValid(input.confirmationPhrase)) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.deleteConfirmationRequired',
          safeMessage: 'Hesap silme işlemi için onay ifadesi olarak HESABIMI SIL yazın.',
          causeCode: 'DELETE_ACCOUNT_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;

    // Canonical server-side path: the account-delete Edge Function validates the
    // body keys `confirmation`, `password` and `captchaToken` (see
    // supabase/functions/account-delete/validation.ts). Clients without the
    // functions API (legacy mocks / offline harness) fall through to the direct path.
    const functionsApi = (clientRes.data as unknown as {
      functions?: {
        invoke?: (
          name: string,
          options: { body: Record<string, string> },
        ) => Promise<{ error: unknown }>;
      };
    }).functions;
    if (functionsApi && typeof functionsApi.invoke === 'function') {
      // The Edge Function only rejects an absent token when it is deployed in
      // `required` mode, so a build that intends a challenge must not delegate that
      // decision to server configuration. Refuse before any request leaves the device.
      if (!input.captchaToken?.trim() && isTurnstileCaptchaExpected(env)) {
        const captchaRequired = new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.captchaFailed',
          safeMessage: 'Doğrulama başlatılamadı.',
          retryable: true,
          causeCode: 'CAPTCHA_REQUIRED',
        });
        logSafeError(captchaRequired);
        return err(captchaRequired);
      }
      const body: Record<string, string> = { confirmation: input.confirmationPhrase.trim() };
      if (input.reauthTokenOrPassword.trim()) body.password = input.reauthTokenOrPassword;
      const trimmedCaptcha = input.captchaToken?.trim();
      if (trimmedCaptcha) body.captchaToken = trimmedCaptcha;
      const correlationId = generateCorrelationId();
      try {
        const { error } = await functionsApi.invoke('account-delete', { body });
        if (error) {
          const failure = await describeEdgeFunctionError(error);
          const mapped = mapSupabaseError({ status: failure.status, code: failure.code }, correlationId);
          logSafeError(mapped);
          return err(mapped);
        }
        return ok(undefined);
      } catch (caught) {
        const mapped = mapSupabaseError(caught, correlationId);
        logSafeError(mapped);
        return err(mapped);
      }
    }

    // Compatibility path for clients without the functions API. It cannot verify a
    // Turnstile token, so it must never stand in for the Edge Function when the
    // deployment expects one: fail closed instead of filing an ungated request.
    if (!input.captchaToken?.trim() && isTurnstileCaptchaExpected(env)) {
      const edgeUnavailable = new AppError({
        code: 'UNKNOWN',
        messageKey: 'error.unknown',
        safeMessage: 'Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.',
        causeCode: 'DELETE_ACCOUNT_EDGE_UNAVAILABLE',
      });
      logSafeError(edgeUnavailable);
      return err(edgeUnavailable);
    }

    const { data: sessionData } = await clientRes.data.auth.getSession();
    if (!sessionData.session) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Bu işlem için oturum açmanız gerekiyor.',
          causeCode: 'NO_ACTIVE_SESSION',
        }),
      );
    }

    const hasEmailIdentity = (sessionData.session.user.identities ?? [])
      .some((identity) => identity.provider === 'email');
    const email = sessionData.session.user.email;

    if (hasEmailIdentity) {
      if (!input.reauthTokenOrPassword.trim() || !email) {
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'auth.deleteReauthFailed',
            safeMessage: 'Parola doğrulanamadı. Hesap silme talebi oluşturulmadı.',
            causeCode: 'DELETE_ACCOUNT_REAUTH_REQUIRED',
          }),
        );
      }
      const { error: reauthError } = await clientRes.data.auth.signInWithPassword({
        email,
        password: input.reauthTokenOrPassword,
      });
      if (reauthError) {
        const mapped = mapSupabaseError(reauthError);
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'auth.deleteReauthFailed',
            safeMessage: 'Parola doğrulanamadı. Hesap silme talebi oluşturulmadı.',
            causeCode: mapped.causeCode ?? undefined,
          }),
        );
      }
    }

    const userFactors = (sessionData.session.user as { factors?: readonly { status?: string }[] }).factors;
    const hasVerifiedFactor = Array.isArray(userFactors) && userFactors.some((f) => f.status === 'verified');
    const getAal = clientRes.data.auth.mfa?.getAuthenticatorAssuranceLevel;
    if (hasVerifiedFactor || typeof getAal === 'function') {
      const aalResult = typeof getAal === 'function' ? await getAal.call(clientRes.data.auth.mfa) : null;
      const currentLevel = aalResult?.data?.currentLevel;
      const nextLevel = aalResult?.data?.nextLevel;
      if ((hasVerifiedFactor || nextLevel === 'aal2') && currentLevel !== 'aal2') {
        return err(
          new AppError({
            code: 'FORBIDDEN',
            messageKey: 'auth.deleteMfaRequired',
            safeMessage: 'Hesap silme talebi için iki adımlı doğrulama (MFA) gerekli.',
            causeCode: 'DELETE_ACCOUNT_MFA_REQUIRED',
          }),
        );
      }
    }

    const { data: existingPending, error: pendingLookupError } = await clientRes.data
      .from('privacy_requests')
      .select('id, status')
      .eq('user_id', sessionData.session.user.id)
      .eq('request_type', 'deletion')
      .in('status', ['pending', 'in_review'])
      .limit(1);
    if (pendingLookupError) {
      const mapped = mapSupabaseError(pendingLookupError);
      logSafeError(mapped);
      return err(mapped);
    }
    if (Array.isArray(existingPending) && existingPending.length > 0) {
      return err(
        new AppError({
          code: 'CONFLICT',
          messageKey: 'auth.deleteRequestAlreadyPending',
          safeMessage: 'Zaten bekleyen bir hesap silme talebiniz bulunuyor.',
          retryable: false,
          causeCode: 'DELETE_ACCOUNT_PENDING_EXISTS',
        }),
      );
    }

    const { error: requestError } = await clientRes.data
      .from('privacy_requests')
      .insert({
        user_id: sessionData.session.user.id,
        request_type: 'deletion',
        status: 'pending',
        details: hasEmailIdentity
          ? 'Reauthenticated in-app account deletion request.'
          : 'OAuth account deletion request pending authorized-team identity verification.',
      });
    if (requestError) {
      const mapped = mapSupabaseError(requestError);
      logSafeError(mapped);
      return err(mapped);
    }

    return ok(undefined);
  }
}
