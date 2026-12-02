import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { NodeSqliteDriver } from '../../src/storage/sqlite/driver';
import { LocalAuthorityDatabase } from '../../src/storage/authority/database';
import { NodePasswordCrypto } from '../../src/storage/authority/passwordCrypto.node';
import { LocalAuthService } from '../../src/storage/authority/localAuthService';
import { NativeAuthorityClient } from '../../src/features/local-authority/nativeAuthorityClient';

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'beun-native-'));
  const db = await LocalAuthorityDatabase.open(join(dir, 'native.db'), { openDriver: NodeSqliteDriver.open });
  const crypto = new NodePasswordCrypto();
  const adminAuth = new LocalAuthService({ authority: db, crypto, developmentAdminBootstrapEnabled: true });
  await adminAuth.bootstrapDevelopmentAdmin({ email: 'admin@native.local', password: 'NativeAdmin!2026', displayName: 'Native Admin' });
  let stored: string | null = null;
  const client = await NativeAuthorityClient.create({
    database: db,
    crypto,
    idFactory: randomUUID,
    tokenStore: { get: async () => stored, set: async (token) => { stored = token; }, clear: async () => { stored = null; } },
  });
  const fetcher = client.fetcher();
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetcher(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : null };
  };
  console.log('register', (await call('/api/auth/register', 'POST', { email: 'student@native.local', password: 'NativePass!2026', displayName: 'Native Student', acceptTerms: true })).status);
  console.log('catalog', (await call('/api/public/catalog')).json.data.length);
  console.log('enroll', (await call('/api/courses/course-beun-python-101/enroll', 'POST', { operationId: 'native-enroll-0001' })).status);
  console.log('lesson', (await call('/api/courses/course-beun-python-101/lessons/lesson-beun-python-m1-l1')).json.data.blocks.length);
  console.log('progress', (await call('/api/courses/course-beun-python-101/lessons/lesson-beun-python-m1-l1/progress', 'PUT', { operationId: 'native-progress-0001', completedPercent: 100, completed: true, expectedRevision: 0 })).status);
  console.log('quiz', (await call('/api/quizzes/quiz-beun-python-m1')).json.data.questions.length);
  console.log('bookmark', (await call('/api/courses/course-beun-python-101/bookmark', 'PUT', { bookmarked: true })).status, (await call('/api/me/bookmarks')).json.data.items.length);
  console.log('prefs', (await call('/api/me/preferences', 'PUT', { themePreference: 'dark', highContrast: true })).json.data.themePreference);
  console.log('profile', (await call('/api/me/profile', 'PUT', { displayName: 'Native Updated' })).json.data.displayName);
  await call('/api/auth/logout', 'POST');
  console.log('admin-login', (await call('/api/auth/login', 'POST', { email: 'admin@native.local', password: 'NativeAdmin!2026' })).json.data.role);
  console.log('admin-list', (await call('/api/admin/studio', 'POST', { action: 'listCourses' })).json.data.items.length);
}

main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
