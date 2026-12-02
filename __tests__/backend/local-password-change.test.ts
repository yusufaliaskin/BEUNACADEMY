import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

const EMAIL = 'password-owner@example.test';
const PASSWORD = 'first-password';
const NEW_PASSWORD = 'second-password';

describe('local password change', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-password-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    await auth.register({ email: EMAIL, password: PASSWORD, displayName: 'Sahip', acceptTerms: true });
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('rejects a wrong current password without touching the stored verifier', async () => {
    const session = await auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    const before = await authority.read((db) => db.get<{ verifier: string; verifier_salt: string; verifier_version: number }>(
      'SELECT verifier, verifier_salt, verifier_version FROM local_accounts WHERE normalized_email = ?', [EMAIL],
    ));

    await expect(
      auth.changePassword(session.sessionToken, 'wrong-password', NEW_PASSWORD),
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    const after = await authority.read((db) => db.get<{ verifier: string; verifier_salt: string; verifier_version: number }>(
      'SELECT verifier, verifier_salt, verifier_version FROM local_accounts WHERE normalized_email = ?', [EMAIL],
    ));
    expect(after).toEqual(before);
    await expect(auth.signInWithPassword({ email: EMAIL, password: PASSWORD })).resolves.toBeTruthy();
  });

  it('rehashes the verifier, keeps the current session, and revokes other sessions', async () => {
    const currentSession = await auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    const otherSession = await auth.signInWithPassword({ email: EMAIL, password: PASSWORD });

    await auth.changePassword(currentSession.sessionToken, PASSWORD, NEW_PASSWORD);

    const stored = await authority.read((db) => db.get<{ verifier: string }>(
      'SELECT verifier FROM local_accounts WHERE normalized_email = ?', [EMAIL],
    ));
    expect(stored?.verifier).toBeTruthy();
    expect(stored?.verifier).not.toBe(PASSWORD);
    expect(stored?.verifier).not.toBe(NEW_PASSWORD);

    await expect(auth.signInWithPassword({ email: EMAIL, password: PASSWORD })).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(auth.signInWithPassword({ email: EMAIL, password: NEW_PASSWORD })).resolves.toBeTruthy();

    await expect(auth.restoreSession(currentSession.sessionToken)).resolves.not.toBeNull();
    await expect(auth.restoreSession(otherSession.sessionToken)).resolves.toBeNull();
  });

  it('requires a valid session token and a minimum password length', async () => {
    await expect(auth.changePassword('x'.repeat(32), PASSWORD, NEW_PASSWORD)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    const session = await auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    await expect(auth.changePassword(session.sessionToken, PASSWORD, 'short')).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});
