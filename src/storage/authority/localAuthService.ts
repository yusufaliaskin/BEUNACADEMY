import { AppError } from '@/contracts/errors';
import type { AuthSession } from '@/contracts/models';
import type { SqliteExecutor } from '../sqlite/driver';
import type { LocalAuthorityDatabase } from './database';

export type LocalAuthRole = 'student' | 'admin';

export interface LocalPasswordVerifier {
  readonly version: number;
  readonly salt: string;
  readonly verifier: string;
}

/** Platform adapter boundary; app services must not import Node crypto directly. */
export interface LocalAuthCrypto {
  createPasswordVerifier(password: string): Promise<LocalPasswordVerifier>;
  verifyPassword(password: string, stored: LocalPasswordVerifier | null): Promise<boolean>;
  createSessionToken(): string;
  digestSessionToken(token: string): string;
  createId(): string;
  /** Human-typeable single-use code; uppercase base32 without confusable characters. */
  createRecoveryCode(): string;
}

export interface LocalAuthProfile {
  readonly id: string;
  readonly displayName: string;
}

export interface LocalAuthPrincipal {
  readonly session: AuthSession;
  readonly profile: LocalAuthProfile;
  readonly role: LocalAuthRole;
}

/** The raw token is returned only at this process boundary; persistence uses its digest. */
export interface LocalAuthGrant extends LocalAuthPrincipal {
  readonly sessionToken: string;
}

export interface LocalAuthServiceOptions {
  readonly authority: LocalAuthorityDatabase;
  readonly crypto: LocalAuthCrypto;
  readonly now?: () => number;
  readonly sessionTtlMs?: number;
  /** Explicit development-only capability. Defaults closed. */
  readonly developmentAdminBootstrapEnabled?: boolean;
}

export interface LocalRegistrationInput {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
  readonly acceptTerms: boolean;
}

export interface DevelopmentAdminBootstrapInput {
  readonly email: string;
  readonly password: string;
  readonly displayName: string;
}

type AccountCredentialRow = Record<string, unknown> & {
  readonly id: string;
  readonly normalized_email: string;
  readonly verifier: string | null;
  readonly verifier_salt: string | null;
  readonly verifier_version: number | null;
};

type ProfileRoleRow = Record<string, unknown> & {
  readonly id: string;
  readonly normalized_email: string;
  readonly display_name: string;
  readonly role: string;
};

type RestoredPrincipalRow = ProfileRoleRow & {
  readonly expires_at: string;
};

type RecoveryCodeRow = Record<string, unknown> & {
  readonly id: string;
  readonly profile_id: string;
  readonly verifier: string;
  readonly verifier_salt: string;
  readonly verifier_version: number;
  readonly attempts: number;
  readonly expires_at: string;
  readonly used_at: string | null;
};

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const EMAIL_MAX_LENGTH = 320;
const DISPLAY_NAME_MAX_LENGTH = 100;
const PASSWORD_MAX_LENGTH = 1024;
const RECOVERY_CODE_LENGTH = 8;
const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000;
const RECOVERY_MAX_ATTEMPTS = 5;

function validationError(messageKey: string, safeMessage: string): AppError {
  return new AppError({ code: 'VALIDATION', messageKey, safeMessage, retryable: false });
}

function invalidCredentialsError(): AppError {
  return new AppError({
    code: 'AUTH_REQUIRED',
    messageKey: 'auth.invalidCredentials',
    safeMessage: 'E-posta veya parola hatalı.',
    retryable: false,
  });
}

function conflictError(): AppError {
  return new AppError({
    code: 'CONFLICT',
    messageKey: 'auth.emailAlreadyRegistered',
    safeMessage: 'Bu e-posta ile bir hesap zaten kayıtlı.',
    retryable: false,
  });
}

function sessionRequiredError(): AppError {
  return new AppError({
    code: 'AUTH_REQUIRED',
    messageKey: 'auth.sessionRequired',
    safeMessage: 'Bu işlem için oturum açmanız gerekiyor.',
    retryable: false,
  });
}

function currentPasswordError(): AppError {
  return new AppError({
    code: 'VALIDATION',
    messageKey: 'auth.currentPasswordInvalid',
    safeMessage: 'Mevcut parola hatalı.',
    retryable: false,
  });
}

function invalidRecoveryCodeError(): AppError {
  return new AppError({
    code: 'VALIDATION',
    messageKey: 'auth.recoveryCodeInvalid',
    safeMessage: 'Sıfırlama kodu geçersiz veya süresi dolmuş.',
    retryable: false,
  });
}

function forbiddenBootstrapError(): AppError {
  return new AppError({
    code: 'FORBIDDEN',
    messageKey: 'auth.developmentBootstrapUnavailable',
    safeMessage: 'Geliştirme yöneticisi oluşturma bu profilde etkin değil.',
    retryable: false,
  });
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (/unique constraint failed|constraint failed: local_accounts\.(id|normalized_email)/i.test(error.message)) return true;
  if ('details' in error) {
    const details = (error as { details?: unknown }).details;
    return Boolean(details && typeof details === 'object' && 'reason' in details &&
      typeof (details as { reason?: unknown }).reason === 'string' &&
      /unique constraint failed|constraint failed: local_accounts\.(id|normalized_email)/i.test((details as { reason: string }).reason));
  }
  return false;
}

function normalizeEmail(email: string): string {
  if (typeof email !== 'string') throw validationError('auth.emailInvalid', 'Geçerli bir e-posta adresi girin.');
  const normalized = email.trim().toLowerCase();
  if (normalized.length > EMAIL_MAX_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw validationError('auth.emailInvalid', 'Geçerli bir e-posta adresi girin.');
  }
  return normalized;
}

function validatePassword(password: string): void {
  if (typeof password !== 'string' || password.length < 8 || password.length > PASSWORD_MAX_LENGTH) {
    throw validationError('auth.passwordInvalid', 'Parola en az 8 karakter olmalı.');
  }
}

function validateDisplayName(displayName: string): string {
  if (typeof displayName !== 'string') {
    throw validationError('auth.displayNameInvalid', 'Ad alanını kontrol edin.');
  }
  const normalized = displayName.trim();
  if (!normalized || normalized.length > DISPLAY_NAME_MAX_LENGTH) {
    throw validationError('auth.displayNameInvalid', 'Ad alanını kontrol edin.');
  }
  return normalized;
}

function normalizeRecoveryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return normalized.length === RECOVERY_CODE_LENGTH ? normalized : null;
}

function validateToken(token: string): boolean {
  return typeof token === 'string' && token.length >= 32 && token.length <= 256 && /^[A-Za-z0-9_-]+$/.test(token);
}

function toAuthSession(row: ProfileRoleRow, expiresAt: string): AuthSession {
  return {
    user: { id: row.id, email: row.normalized_email, emailConfirmedAt: null },
    expiresAtUnixSeconds: Math.floor(Date.parse(expiresAt) / 1000),
    isOfflineCached: false,
  };
}

export class LocalAuthService {
  private readonly authority: LocalAuthorityDatabase;
  private readonly crypto: LocalAuthCrypto;
  private readonly now: () => number;
  private readonly sessionTtlMs: number;
  private readonly developmentAdminBootstrapEnabled: boolean;

  constructor(options: LocalAuthServiceOptions) {
    if (!options || !options.authority || !options.crypto) {
      throw new TypeError('Local auth requires an authority and a platform crypto adapter.');
    }
    const ttl = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    if (!Number.isSafeInteger(ttl) || ttl <= 0 || ttl > MAX_SESSION_TTL_MS) {
      throw new RangeError('Local session lifetime must be a positive value no greater than one year.');
    }
    this.authority = options.authority;
    this.crypto = options.crypto;
    this.now = options.now ?? Date.now;
    this.sessionTtlMs = ttl;
    this.developmentAdminBootstrapEnabled = options.developmentAdminBootstrapEnabled === true;
  }

  async register(input: LocalRegistrationInput): Promise<LocalAuthGrant> {
    if (input?.acceptTerms !== true) {
      throw validationError('auth.termsRequired', 'Kayıt olmak için kullanım koşullarını kabul edin.');
    }
    return this.createAccount(input, 'student');
  }

  async bootstrapDevelopmentAdmin(input: DevelopmentAdminBootstrapInput): Promise<LocalAuthGrant> {
    if (!this.developmentAdminBootstrapEnabled) throw forbiddenBootstrapError();
    if (!input || typeof input !== 'object') {
      throw validationError('auth.registrationInvalid', 'Yönetici hesap bilgilerini kontrol edin.');
    }
    const normalizedEmail = normalizeEmail(input.email);
    const password = input.password;
    validatePassword(password);
    const displayName = validateDisplayName(input.displayName);
    const adminExists = await this.authority.read(async (db) => db.get<{ present: number }>(
      "SELECT 1 AS present FROM local_roles WHERE role = 'admin' LIMIT 1",
    ));
    if (adminExists) throw forbiddenBootstrapError();
    return this.insertAccount({ normalizedEmail, password, displayName, role: 'admin' });
  }

  async signInWithPassword(input: { readonly email: string; readonly password: string }): Promise<LocalAuthGrant> {
    if (!input || typeof input !== 'object') throw invalidCredentialsError();
    const normalizedEmail = normalizeEmail(input.email);
    validatePassword(input.password);
    const account = await this.authority.read((db) => db.get<AccountCredentialRow>(
      `SELECT id, normalized_email, verifier, verifier_salt, verifier_version
       FROM local_accounts WHERE normalized_email = ?`, [normalizedEmail],
    ));
    const stored = account && account.verifier && account.verifier_salt && account.verifier_version !== null
      ? { version: account.verifier_version, salt: account.verifier_salt, verifier: account.verifier }
      : null;
    const verified = await this.crypto.verifyPassword(input.password, stored);
    if (!account || !verified) throw invalidCredentialsError();

    const sessionToken = this.crypto.createSessionToken();
    if (!validateToken(sessionToken)) throw new Error('Crypto adapter returned an invalid session token.');
    const tokenDigest = this.crypto.digestSessionToken(sessionToken);
    const issuedAt = this.now();
    const createdAt = new Date(issuedAt).toISOString();
    const expiresAt = new Date(issuedAt + this.sessionTtlMs).toISOString();

    return this.authority.transaction(async (tx) => {
      const currentAccount = await tx.get<AccountCredentialRow>(
        `SELECT id, normalized_email, verifier, verifier_salt, verifier_version
         FROM local_accounts WHERE id = ?`, [account.id],
      );
      if (!currentAccount || currentAccount.verifier !== account.verifier ||
        currentAccount.verifier_salt !== account.verifier_salt || currentAccount.verifier_version !== account.verifier_version) {
        throw invalidCredentialsError();
      }
      const principal = await this.readPrincipal(tx, currentAccount.id);
      if (!principal) throw invalidCredentialsError();
      await tx.run(
        `INSERT INTO local_sessions (id, profile_id, expires_at, created_at)
         VALUES (?, ?, ?, ?)`, [tokenDigest, principal.id, expiresAt, createdAt],
      );
      return this.toGrant(sessionToken, principal, expiresAt);
    });
  }

  async restoreSession(sessionToken: string): Promise<LocalAuthGrant | null> {
    const principal = await this.authority.read((executor) => this.resolveSessionWithin(executor, sessionToken));
    return principal ? { ...principal, sessionToken } : null;
  }

  /**
   * Resolves the currently authorized local principal using the caller's executor.
   * Call this inside the same authority transaction as any protected write so logout
   * and revocation cannot slip between the session check and that write.
   */
  async resolveSessionWithin(executor: SqliteExecutor, rawSessionToken: string): Promise<LocalAuthPrincipal | null> {
    if (!validateToken(rawSessionToken)) return null;
    const tokenDigest = this.crypto.digestSessionToken(rawSessionToken);
    const now = new Date(this.now()).toISOString();
    const principal = await executor.get<RestoredPrincipalRow>(
      `SELECT p.id, a.normalized_email, p.display_name, r.role, s.expires_at
       FROM local_sessions s
       JOIN local_profiles p ON p.id = s.profile_id
       JOIN local_accounts a ON a.id = p.id
       JOIN local_roles r ON r.profile_id = p.id
       WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
         AND r.role IN ('student', 'admin')
       ORDER BY CASE r.role WHEN 'admin' THEN 0 ELSE 1 END
       LIMIT 1`, [tokenDigest, now],
    );
    if (!principal || (principal.role !== 'student' && principal.role !== 'admin')) return null;
    return {
      session: toAuthSession(principal, principal.expires_at),
      profile: { id: principal.id, displayName: principal.display_name },
      role: principal.role,
    };
  }

  /**
   * Verifies the current password with the stored verifier, writes a fresh PBKDF2
   * verifier, and revokes every other session for the same profile. The caller's
   * session stays valid; a failed current-password check performs no write.
   */
  async changePassword(
    rawSessionToken: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (!validateToken(rawSessionToken)) throw sessionRequiredError();
    validatePassword(currentPassword);
    validatePassword(newPassword);
    const tokenDigest = this.crypto.digestSessionToken(rawSessionToken);
    const account = await this.authority.read(async (db) => {
      const session = await db.get<{ profile_id: string }>(
        `SELECT profile_id FROM local_sessions
         WHERE id = ? AND revoked_at IS NULL AND expires_at > ?`,
        [tokenDigest, new Date(this.now()).toISOString()],
      );
      if (!session) return null;
      return db.get<AccountCredentialRow>(
        `SELECT id, normalized_email, verifier, verifier_salt, verifier_version
         FROM local_accounts WHERE id = ?`, [session.profile_id],
      );
    });
    if (!account) throw sessionRequiredError();
    const stored = account.verifier && account.verifier_salt && account.verifier_version !== null
      ? { version: account.verifier_version, salt: account.verifier_salt, verifier: account.verifier }
      : null;
    const verified = await this.crypto.verifyPassword(currentPassword, stored);
    if (!verified) throw currentPasswordError();

    // KDF stays outside the serialized transaction queue.
    const newVerifier = await this.crypto.createPasswordVerifier(newPassword);
    const nowIso = new Date(this.now()).toISOString();
    await this.authority.transaction(async (tx) => {
      const current = await tx.get<AccountCredentialRow>(
        `SELECT id, normalized_email, verifier, verifier_salt, verifier_version
         FROM local_accounts WHERE id = ?`, [account.id],
      );
      if (!current || current.verifier !== account.verifier ||
        current.verifier_salt !== account.verifier_salt ||
        current.verifier_version !== account.verifier_version) {
        throw currentPasswordError();
      }
      await tx.run(
        'UPDATE local_accounts SET verifier = ?, verifier_salt = ?, verifier_version = ? WHERE id = ?',
        [newVerifier.verifier, newVerifier.salt, newVerifier.version, account.id],
      );
      await tx.run(
        'UPDATE local_sessions SET revoked_at = ? WHERE profile_id = ? AND id <> ? AND revoked_at IS NULL',
        [nowIso, account.id, tokenDigest],
      );
    });
  }

  /**
   * Issues a single-use recovery code. The response never reveals whether the account
   * exists: a code is always generated, but only a real account gets a persisted verifier.
   * Delivery (e-mail, dev echo) is the transport caller's responsibility.
   */
  async startPasswordRecovery(input: { readonly email: string }): Promise<string> {
    const normalizedEmail = normalizeEmail(input?.email);
    const code = this.crypto.createRecoveryCode();
    const normalizedCode = normalizeRecoveryCode(code);
    if (!normalizedCode) throw new Error('Crypto adapter returned an invalid recovery code.');
    // KDF stays outside the serialized transaction queue.
    const verifier = await this.crypto.createPasswordVerifier(normalizedCode);
    const now = this.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + RECOVERY_CODE_TTL_MS).toISOString();
    const id = this.crypto.createId();
    await this.authority.transaction(async (tx) => {
      const account = await tx.get<{ id: string }>(
        'SELECT id FROM local_accounts WHERE normalized_email = ?', [normalizedEmail],
      );
      if (!account) return;
      await tx.run(
        'DELETE FROM local_password_recovery WHERE profile_id = ? AND used_at IS NULL', [account.id],
      );
      await tx.run(
        `INSERT INTO local_password_recovery
         (id, profile_id, verifier, verifier_salt, verifier_version, attempts, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?)`,
        [id, account.id, verifier.verifier, verifier.salt, verifier.version, expiresAt, createdAt],
      );
    });
    return code;
  }

  /**
   * Consumes a recovery code, writes a fresh PBKDF2 verifier and revokes every session
   * for the profile. Wrong, expired or exhausted codes fail with one generic error and
   * increase the stored attempt counter.
   */
  async completePasswordRecovery(input: {
    readonly email: string;
    readonly code: string;
    readonly newPassword: string;
  }): Promise<void> {
    const normalizedEmail = normalizeEmail(input?.email);
    const normalizedCode = normalizeRecoveryCode(input?.code);
    validatePassword(input?.newPassword);
    if (!normalizedCode) throw invalidRecoveryCodeError();

    const row = await this.authority.read(async (db) => {
      const account = await db.get<{ id: string }>(
        'SELECT id FROM local_accounts WHERE normalized_email = ?', [normalizedEmail],
      );
      if (!account) return null;
      return db.get<RecoveryCodeRow>(
        `SELECT id, profile_id, verifier, verifier_salt, verifier_version, attempts, expires_at, used_at
         FROM local_password_recovery
         WHERE profile_id = ? AND used_at IS NULL
         ORDER BY created_at DESC LIMIT 1`, [account.id],
      );
    });
    const expired = row ? Date.parse(row.expires_at) <= this.now() : true;
    const stored = row
      ? { version: row.verifier_version, salt: row.verifier_salt, verifier: row.verifier }
      : null;
    // Constant KDF work even for unknown accounts so timing does not enumerate users.
    const verified = await this.crypto.verifyPassword(normalizedCode, stored);
    if (!row || expired || row.attempts >= RECOVERY_MAX_ATTEMPTS || !verified) {
      if (row) {
        await this.authority.transaction(async (tx) => {
          await tx.run(
            'UPDATE local_password_recovery SET attempts = MIN(attempts + 1, ?) WHERE id = ? AND used_at IS NULL',
            [RECOVERY_MAX_ATTEMPTS, row.id],
          );
        });
      }
      throw invalidRecoveryCodeError();
    }

    const newVerifier = await this.crypto.createPasswordVerifier(input.newPassword);
    const nowIso = new Date(this.now()).toISOString();
    await this.authority.transaction(async (tx) => {
      const current = await tx.get<RecoveryCodeRow>(
        `SELECT id, profile_id, verifier, verifier_salt, verifier_version, attempts, expires_at, used_at
         FROM local_password_recovery WHERE id = ?`, [row.id],
      );
      if (!current || current.used_at !== null || current.verifier !== row.verifier) {
        throw invalidRecoveryCodeError();
      }
      await tx.run(
        'UPDATE local_accounts SET verifier = ?, verifier_salt = ?, verifier_version = ? WHERE id = ?',
        [newVerifier.verifier, newVerifier.salt, newVerifier.version, row.profile_id],
      );
      await tx.run(
        'UPDATE local_password_recovery SET used_at = ?, attempts = MIN(attempts + 1, ?) WHERE id = ?',
        [nowIso, RECOVERY_MAX_ATTEMPTS, row.id],
      );
      await tx.run(
        'UPDATE local_sessions SET revoked_at = ? WHERE profile_id = ? AND revoked_at IS NULL',
        [nowIso, row.profile_id],
      );
    });
  }

  async revokeSession(sessionToken: string): Promise<void> {
    if (!validateToken(sessionToken)) return;
    const tokenDigest = this.crypto.digestSessionToken(sessionToken);
    await this.authority.transaction(async (tx) => {
      await tx.run(
        'UPDATE local_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
        [new Date(this.now()).toISOString(), tokenDigest],
      );
    });
  }

  signOut(sessionToken: string): Promise<void> {
    return this.revokeSession(sessionToken);
  }

  private async createAccount(input: LocalRegistrationInput, role: LocalAuthRole): Promise<LocalAuthGrant> {
    if (!input || typeof input !== 'object') {
      throw validationError('auth.registrationInvalid', 'Kayıt bilgilerini kontrol edin.');
    }
    const normalizedEmail = normalizeEmail(input.email);
    validatePassword(input.password);
    const displayName = validateDisplayName(input.displayName);
    const existing = await this.authority.read((db) => db.get<{ id: string }>(
      'SELECT id FROM local_accounts WHERE normalized_email = ?', [normalizedEmail],
    ));
    if (existing) throw conflictError();
    return this.insertAccount({ normalizedEmail, password: input.password, displayName, role });
  }

  private async insertAccount(input: {
    readonly normalizedEmail: string;
    readonly password: string;
    readonly displayName: string;
    readonly role: LocalAuthRole;
  }): Promise<LocalAuthGrant> {
    // KDF work stays outside the authority's serialized transaction queue.
    const passwordVerifier = await this.crypto.createPasswordVerifier(input.password);
    const profileId = this.crypto.createId();
    const sessionToken = this.crypto.createSessionToken();
    if (!validateToken(sessionToken)) throw new Error('Crypto adapter returned an invalid session token.');
    const tokenDigest = this.crypto.digestSessionToken(sessionToken);
    const issuedAt = this.now();
    const createdAt = new Date(issuedAt).toISOString();
    const expiresAt = new Date(issuedAt + this.sessionTtlMs).toISOString();

    try {
      return await this.authority.transaction(async (tx) => {
        if (input.role === 'admin') {
          const currentAdmin = await tx.get<{ present: number }>(
            "SELECT 1 AS present FROM local_roles WHERE role = 'admin' LIMIT 1",
          );
          if (currentAdmin) throw forbiddenBootstrapError();
        }
        await tx.run(
          `INSERT INTO local_accounts (id, normalized_email, verifier, verifier_salt, verifier_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [profileId, input.normalizedEmail, passwordVerifier.verifier, passwordVerifier.salt, passwordVerifier.version, createdAt],
        );
        await tx.run(
          'INSERT INTO local_profiles (id, display_name, created_at) VALUES (?, ?, ?)',
          [profileId, input.displayName, createdAt],
        );
        await tx.run(
          'INSERT INTO local_roles (profile_id, role) VALUES (?, ?)', [profileId, input.role],
        );
        const principal: ProfileRoleRow = {
          id: profileId,
          normalized_email: input.normalizedEmail,
          display_name: input.displayName,
          role: input.role,
        };
        await tx.run(
          'INSERT INTO local_sessions (id, profile_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
          [tokenDigest, profileId, expiresAt, createdAt],
        );
        return this.toGrant(sessionToken, principal, expiresAt);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) throw conflictError();
      throw error;
    }
  }

  private async readPrincipal(tx: SqliteExecutor, profileId: string): Promise<ProfileRoleRow | null> {
    return tx.get<ProfileRoleRow>(
      `SELECT p.id, a.normalized_email, p.display_name, r.role
       FROM local_profiles p
       JOIN local_accounts a ON a.id = p.id
       JOIN local_roles r ON r.profile_id = p.id
       WHERE p.id = ? AND r.role IN ('student', 'admin')
       ORDER BY CASE r.role WHEN 'admin' THEN 0 ELSE 1 END
       LIMIT 1`, [profileId],
    );
  }

  private toGrant(sessionToken: string, principal: ProfileRoleRow, expiresAt: string): LocalAuthGrant {
    if (principal.role !== 'student' && principal.role !== 'admin') throw invalidCredentialsError();
    return {
      sessionToken,
      session: toAuthSession(principal, expiresAt),
      profile: { id: principal.id, displayName: principal.display_name },
      role: principal.role,
    };
  }
}
