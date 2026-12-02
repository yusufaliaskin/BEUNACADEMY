import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppError } from '@/contracts/errors';
import { openLocalAuthority } from '@/storage/authority/database';
import type { LocalAuthorityDatabase } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

// Every auth flow here runs NodePasswordCrypto, i.e. real PBKDF2-HMAC-SHA256 at
// 600_000 iterations (verifier version 1). A single derive measures ~0.2-0.3 s on
// the CI workstation, and the recovery test performs ~12 derives (register, code
// issue, wrong code, two sign-ins, reset verifier, replay, expiry, ...), so its
// nominal cost is already ~2.4-3.5 s and crossed Jest's 5 s default whenever the
// full regression ran under CPU contention with the dev servers. This raises the
// budget for this compute-bound suite only; the KDF cost stays untouched.
jest.setTimeout(20000);

describe('local authentication authority', () => {
  let directory: string;
  let file: string;
  let authorities: LocalAuthorityDatabase[];

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-local-auth-'));
    file = path.join(directory, 'beun_academy_local.db');
    authorities = [];
  });

  afterEach(async () => {
    await Promise.all(authorities.map((authority) => authority.close().catch(() => undefined)));
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function openAuthority() {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    authorities.push(authority);
    return authority;
  }

  async function openService(options: {
    now?: () => number;
    sessionTtlMs?: number;
    developmentAdminBootstrapEnabled?: boolean;
  } = {}) {
    const authority = await openAuthority();
    const crypto = new NodePasswordCrypto();
    const service = new LocalAuthService({ authority, crypto, ...options });
    return { authority, crypto, service };
  }

  it('normalizes unique registration, persists a salted verifier and only the session token digest', async () => {
    const { authority, crypto, service } = await openService();
    const password = 'Correct Horse Battery!';
    const grant = await service.register({
      email: '  STUDENT@Example.Test ',
      password,
      displayName: 'Student One',
      acceptTerms: true,
    });

    expect(grant.role).toBe('student');
    expect(grant.session.user.email).toBe('student@example.test');
    await expect(service.register({
      email: 'student@example.test',
      password,
      displayName: 'Duplicate',
      acceptTerms: true,
    })).rejects.toMatchObject({ code: 'CONFLICT' });

    const stored = await authority.read(async (db) => ({
      account: await db.get<{ id: string; normalized_email: string; verifier: string | null; verifier_salt: string | null; verifier_version: number | null }>(
        'SELECT id, normalized_email, verifier, verifier_salt, verifier_version FROM local_accounts WHERE normalized_email = ?',
        ['student@example.test'],
      ),
      role: await db.get<{ role: string }>('SELECT role FROM local_roles WHERE profile_id = ?', [grant.profile.id]),
      sessions: await db.all<{ id: string; profile_id: string }>('SELECT id, profile_id FROM local_sessions WHERE profile_id = ?', [grant.profile.id]),
    }));
    expect(stored.account).toMatchObject({
      id: grant.profile.id,
      normalized_email: 'student@example.test',
      verifier_version: NodePasswordCrypto.CURRENT_VERIFIER_VERSION,
    });
    expect(stored.account?.verifier).not.toContain(password);
    expect(stored.account?.verifier_salt).not.toContain(password);
    expect(stored.account?.verifier_salt).not.toBe(stored.account?.verifier);
    expect(stored.role).toEqual({ role: 'student' });
    expect(stored.sessions).toEqual([{
      id: crypto.digestSessionToken(grant.sessionToken),
      profile_id: grant.profile.id,
    }]);
    expect(stored.sessions[0]?.id).not.toBe(grant.sessionToken);
    await authority.close();
  });

  it('authenticates only matching credentials and returns one safe invalid-credentials error', async () => {
    const { authority, service } = await openService();
    await service.register({ email: 'person@example.test', password: 'Very Secure! pass9', displayName: 'Person', acceptTerms: true });

    const good = await service.signInWithPassword({ email: ' PERSON@example.test ', password: 'Very Secure! pass9' });
    expect(good.profile.displayName).toBe('Person');
    expect(good.role).toBe('student');

    let wrong: unknown;
    let missing: unknown;
    try { await service.signInWithPassword({ email: 'person@example.test', password: 'Wrong password 123!' }); } catch (error) { wrong = error; }
    try { await service.signInWithPassword({ email: 'missing@example.test', password: 'Wrong password 123!' }); } catch (error) { missing = error; }
    expect(wrong).toBeInstanceOf(AppError);
    expect(missing).toBeInstanceOf(AppError);
    expect(wrong).toMatchObject({ code: 'AUTH_REQUIRED', safeMessage: 'E-posta veya parola hatalı.' });
    expect(missing).toMatchObject({ code: 'AUTH_REQUIRED', safeMessage: 'E-posta veya parola hatalı.' });
    expect((wrong as AppError).safeMessage).toBe((missing as AppError).safeMessage);
    await authority.close();
  });

  it('restores persisted sessions after restart, scopes account A and B, and revokes logout and expired sessions', async () => {
    let now = Date.parse('2026-11-28T12:00:00.000Z');
    const { authority, service } = await openService({ now: () => now, sessionTtlMs: 60_000 });
    const a = await service.register({ email: 'a@example.test', password: 'Secure Account A!9', displayName: 'A', acceptTerms: true });
    const b = await service.register({ email: 'b@example.test', password: 'Secure Account B!9', displayName: 'B', acceptTerms: true });
    await authority.close();

    const reopened = await openAuthority();
    const restored = new LocalAuthService({ authority: reopened, crypto: new NodePasswordCrypto(), now: () => now, sessionTtlMs: 60_000 });
    await expect(restored.restoreSession(a.sessionToken)).resolves.toMatchObject({ profile: a.profile, role: 'student' });
    await expect(restored.restoreSession(b.sessionToken)).resolves.toMatchObject({ profile: b.profile, role: 'student' });

    await restored.revokeSession(a.sessionToken);
    await restored.signOut(a.sessionToken);
    await expect(restored.restoreSession(a.sessionToken)).resolves.toBeNull();
    await expect(restored.restoreSession(b.sessionToken)).resolves.toMatchObject({ profile: b.profile });
    now += 60_001;
    await expect(restored.restoreSession(b.sessionToken)).resolves.toBeNull();
    await reopened.close();
  });

  it('resolves the session on the caller transaction executor before a protected write', async () => {
    const { authority, service } = await openService();
    const grant = await service.register({
      email: 'transaction@example.test', password: 'Transaction Password!9', displayName: 'Before', acceptTerms: true,
    });
    const protectedRename = (sessionToken: string, displayName: string) => authority.transaction(async (tx) => {
      const principal = await service.resolveSessionWithin(tx, sessionToken);
      if (!principal) {
        throw new AppError({
          code: 'AUTH_REQUIRED', messageKey: 'auth.invalidCredentials',
          safeMessage: 'Oturum geçersiz veya süresi dolmuş.', retryable: false,
        });
      }
      await tx.run('UPDATE local_profiles SET display_name = ? WHERE id = ?', [displayName, principal.profile.id]);
      return principal;
    });

    await expect(protectedRename(grant.sessionToken, 'Authorized')).resolves.toMatchObject({
      profile: grant.profile,
      role: 'student',
    });
    await service.revokeSession(grant.sessionToken);
    await expect(protectedRename(grant.sessionToken, 'Must Not Commit')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    const saved = await authority.read((db) => db.get<{ display_name: string }>(
      'SELECT display_name FROM local_profiles WHERE id = ?', [grant.profile.id],
    ));
    expect(saved).toEqual({ display_name: 'Authorized' });
    await authority.close();
  });

  it('serializes concurrent normalized duplicate registrations into one account', async () => {
    const { authority, service } = await openService();
    const attempts = await Promise.allSettled([
      service.register({ email: 'parallel@example.test', password: 'Parallel Password!9', displayName: 'First', acceptTerms: true }),
      service.register({ email: ' PARALLEL@example.test ', password: 'Parallel Password!9', displayName: 'Second', acceptTerms: true }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    const counts = await authority.read((db) => db.get<{ accounts: number; profiles: number; roles: number; sessions: number }>(`
      SELECT (SELECT COUNT(*) FROM local_accounts WHERE normalized_email = ?) AS accounts,
             (SELECT COUNT(*) FROM local_profiles) AS profiles,
             (SELECT COUNT(*) FROM local_roles) AS roles,
             (SELECT COUNT(*) FROM local_sessions) AS sessions
    `, ['parallel@example.test']));
    expect(counts).toEqual({ accounts: 1, profiles: 1, roles: 1, sessions: 1 });
    await authority.close();
  });

  it('allows only one concurrent development admin bootstrap', async () => {
    const { authority, service } = await openService({ developmentAdminBootstrapEnabled: true });
    const attempts = await Promise.allSettled([
      service.bootstrapDevelopmentAdmin({ email: 'first-admin@example.test', password: 'First Admin Password!9', displayName: 'First' }),
      service.bootstrapDevelopmentAdmin({ email: 'second-admin@example.test', password: 'Second Admin Password!9', displayName: 'Second' }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const rejected = attempts.find((attempt) => attempt.status === 'rejected');
    expect(rejected).toMatchObject({ reason: { code: 'FORBIDDEN' } });
    const admins = await authority.read((db) => db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM local_roles WHERE role = 'admin'",
    ));
    expect(admins?.count).toBe(1);
    await authority.close();
  });

  it('keeps public registration student-only and gates a separate one-time development admin bootstrap', async () => {
    const { authority, service } = await openService();
    await expect(service.bootstrapDevelopmentAdmin({
      email: 'admin@example.test', password: 'Dev Admin Password!9', displayName: 'Local Admin',
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const student = await service.register({
      email: 'student@example.test', password: 'Student Password!9', displayName: 'Student', acceptTerms: true,
      role: 'admin',
    } as never);
    expect(student.role).toBe('student');
    await authority.close();

    const reopened = await openAuthority();
    const developmentService = new LocalAuthService({
      authority: reopened,
      crypto: new NodePasswordCrypto(),
      developmentAdminBootstrapEnabled: true,
    });
    const admin = await developmentService.bootstrapDevelopmentAdmin({
      email: 'admin@example.test', password: 'Dev Admin Password!9', displayName: 'Local Admin',
    });
    expect(admin.role).toBe('admin');
    await expect(developmentService.restoreSession(admin.sessionToken)).resolves.toMatchObject({ role: 'admin', profile: admin.profile });
    await expect(developmentService.bootstrapDevelopmentAdmin({
      email: 'another-admin@example.test', password: 'Another Admin Password!9', displayName: 'Second Admin',
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const roles = await reopened.read((db) => db.all<{ profile_id: string; role: string }>('SELECT profile_id, role FROM local_roles ORDER BY profile_id, role'));
    expect(roles).toHaveLength(2);
    expect(roles).toEqual(expect.arrayContaining([
      { profile_id: student.profile.id, role: 'student' },
      { profile_id: admin.profile.id, role: 'admin' },
    ]));
    await reopened.close();
  });

  it('rolls account, profile, role, and session back together if a required write fails', async () => {
    const { authority, service } = await openService();
    await authority.read((db) => db.exec(`
      CREATE TRIGGER reject_auth_session BEFORE INSERT ON local_sessions
      BEGIN SELECT RAISE(ABORT, 'session insert rejected'); END;
    `));

    await expect(service.register({
      email: 'rollback@example.test', password: 'Rollback Password!9', displayName: 'Rollback', acceptTerms: true,
    })).rejects.toThrow();
    const counts = await authority.read((db) => db.get<{ accounts: number; profiles: number; roles: number; sessions: number }>(`
      SELECT (SELECT COUNT(*) FROM local_accounts) AS accounts,
             (SELECT COUNT(*) FROM local_profiles) AS profiles,
             (SELECT COUNT(*) FROM local_roles) AS roles,
             (SELECT COUNT(*) FROM local_sessions) AS sessions
    `));
    expect(counts).toEqual({ accounts: 0, profiles: 0, roles: 0, sessions: 0 });
    await authority.close();
  });

  it('resets a password with a single-use recovery code and revokes every session', async () => {
    let now = Date.parse('2026-11-30T10:00:00.000Z');
    const { authority, service } = await openService({ now: () => now });
    const registered = await service.register({
      email: 'recover@example.test', password: 'Original Password!9', displayName: 'Recover', acceptTerms: true,
    });

    const code = await service.startPasswordRecovery({ email: ' RECOVER@example.test ' });
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

    // Only a salted KDF verifier is stored; the plaintext code never persists.
    const stored = await authority.read((db) => db.get<{ verifier: string; verifier_salt: string; verifier_version: number }>(
      'SELECT verifier, verifier_salt, verifier_version FROM local_password_recovery WHERE profile_id = ?', [registered.profile.id],
    ));
    expect(stored).toMatchObject({ verifier_version: NodePasswordCrypto.CURRENT_VERIFIER_VERSION });
    expect(stored?.verifier).not.toContain(code);

    await expect(service.completePasswordRecovery({
      email: 'recover@example.test', code: 'WRONGCOD', newPassword: 'Brand New Password!9',
    })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(service.signInWithPassword({ email: 'recover@example.test', password: 'Original Password!9' }))
      .resolves.toMatchObject({ profile: registered.profile });

    await service.completePasswordRecovery({
      email: 'recover@example.test', code, newPassword: 'Brand New Password!9',
    });
    await expect(service.signInWithPassword({ email: 'recover@example.test', password: 'Original Password!9' }))
      .rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(service.signInWithPassword({ email: 'recover@example.test', password: 'Brand New Password!9' }))
      .resolves.toMatchObject({ profile: registered.profile });

    // The old session was revoked by the reset, and the code cannot be replayed.
    await expect(service.restoreSession(registered.sessionToken)).resolves.toBeNull();
    await expect(service.completePasswordRecovery({
      email: 'recover@example.test', code, newPassword: 'Third Password!9',
    })).rejects.toMatchObject({ code: 'VALIDATION' });

    // Expired codes fail closed without touching the password.
    const expiring = await service.startPasswordRecovery({ email: 'recover@example.test' });
    now += 16 * 60 * 1000;
    await expect(service.completePasswordRecovery({
      email: 'recover@example.test', code: expiring, newPassword: 'Fourth Password!9',
    })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(service.signInWithPassword({ email: 'recover@example.test', password: 'Brand New Password!9' }))
      .resolves.toBeTruthy();
    await authority.close();
  });

  it('returns a code for unknown e-mails with the same shape but persists nothing', async () => {
    const { authority, service } = await openService();
    const code = await service.startPasswordRecovery({ email: 'ghost@example.test' });
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    const count = await authority.read((db) => db.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM local_password_recovery',
    ));
    expect(count).toEqual({ total: 0 });
    await expect(service.completePasswordRecovery({
      email: 'ghost@example.test', code, newPassword: 'Any Password!9',
    })).rejects.toMatchObject({ code: 'VALIDATION' });
    await authority.close();
  });
});
