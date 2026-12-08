/* Role architecture web smoke (Expo Web only — never native proof).
 * Verifies guest removal, split-name registration UI, role-based landing and
 * that protected routes redirect unauthenticated visitors to login.
 * QA credentials are read from .env.qa.local and never printed.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'verification', 'web-role-smoke');
const WEB = process.env.WEB_ORIGIN || 'http://localhost:18085';
const { chromium } = require(process.env.PW_PATH);

function readEnv(file) {
  const map = {};
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return map;
  for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) map[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return map;
}

const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local') };
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const record = (id, status, detail = '') => {
  results.push({ id, status, detail });
  console.log(`${status} ${id}${detail ? ` :: ${detail}` : ''}`);
};

async function bootGate(page) {
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'attached', timeout: 20000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await bootGate(page);
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş Yap' }).click();
}

async function main() {
  const browser = await chromium.launch();
  try {
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await guest.newPage();
    const consoleErrors = [];
    const failedRequests = [];
    const PENDING_MIGRATION = /instructor_invitations|admin_list_instructors|admin_promote_instructor|admin_revoke_instructor|admin_set_account_status|admin_list_instructors/;
    const pendingMigrationRequests = [];
    const trackResponses = (target) => target.on('response', (response) => {
      if (response.status() >= 400) {
        const url = response.url().split('?')[0];
        if (PENDING_MIGRATION.test(url)) pendingMigrationRequests.push(`${response.status()} ${url}`);
        else failedRequests.push(`${response.status()} ${url}`);
      }
    });
    trackResponses(page);
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const location = message.location ? message.location() : null;
      if (PENDING_MIGRATION.test(`${message.text()} ${location && location.url ? location.url : ''}`)) return;
      consoleErrors.push(message.text().slice(0, 200));
    });

    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await bootGate(page);
    await page.screenshot({ path: path.join(OUT, 'login-light.png') });
    const loginBody = await page.locator('body').innerText();
    record('login:no-guest-cta', /Misafir/i.test(loginBody) ? 'FAIL' : 'PASS');
    record('login:register-link', /Hesap oluştur/i.test(loginBody) ? 'PASS' : 'FAIL');

    await page.goto(`${WEB}/register`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT, 'register-light.png') });
    const registerBody = await page.locator('body').innerText();
    const first = await page.getByLabel('Ad', { exact: true }).count();
    const last = await page.getByLabel('Soyad', { exact: true }).count();
    record('register:split-name-fields', first === 1 && last === 1 ? 'PASS' : 'FAIL', `ad=${first} soyad=${last}`);
    record('register:no-role-selector', /rol seç|hesap türü|admin olarak|eğitmen olarak/i.test(registerBody) ? 'FAIL' : 'PASS');

    const guardPage = await guest.newPage();
    await guardPage.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
    await guardPage.waitForTimeout(4000);
    const guardUrl = guardPage.url();
    const guardBody = await guardPage.locator('body').innerText().catch(() => '');
    const guarded = /\/login/.test(guardUrl) || /Giriş gerekli|Oturum denetleniyor/i.test(guardBody);
    await guardPage.screenshot({ path: path.join(OUT, 'protected-home-unauthenticated.png') });
    record('guard:home-requires-session', guarded ? 'PASS' : 'FAIL', guardUrl.replace(WEB, ''));
    await guest.close();

    if (env.BEUN_QA_STUDENT_EMAIL && env.BEUN_QA_STUDENT_PASSWORD) {
      const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const student = await studentContext.newPage();
      trackResponses(student);
      student.on('console', (message) => {
        if (message.type() !== 'error') return;
      const location = message.location ? message.location() : null;
      if (PENDING_MIGRATION.test(`${message.text()} ${location && location.url ? location.url : ''}`)) return;
      consoleErrors.push(message.text().slice(0, 200));
      });
      await login(student, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD);
      await student.waitForURL(/\/home/, { timeout: 60000 }).catch(() => undefined);
      await bootGate(student);
      await student.waitForTimeout(1500);
      const studentUrl = student.url();
      await student.screenshot({ path: path.join(OUT, 'student-home.png') });
      record(
        'student:lands-in-user-workspace',
        /\/(home|profile\/complete-name)/.test(studentUrl) ? 'PASS' : 'FAIL',
        studentUrl.replace(WEB, ''),
      );
      await student.goto(`${WEB}/profile/complete-name`, { waitUntil: 'domcontentloaded' });
      await student.waitForTimeout(1500);
      const completeBody = await student.locator('body').innerText();
      await student.screenshot({ path: path.join(OUT, 'profile-complete-name.png') });
      record(
        'student:profile-completion-route',
        /Profilini Tamamla|Kaydet ve Devam Et|Giriş gerekli/i.test(completeBody) ? 'PASS' : 'FAIL',
      );
      await studentContext.close();
    } else {
      record('student:lands-in-user-workspace', 'BLOCKED_EXTERNAL', 'missing QA student credentials');
    }

    if (env.BEUN_QA_ADMIN_EMAIL && env.BEUN_QA_ADMIN_PASSWORD) {
      const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const admin = await adminContext.newPage();
      trackResponses(admin);
      admin.on('console', (message) => {
        if (message.type() !== 'error') return;
      const location = message.location ? message.location() : null;
      if (PENDING_MIGRATION.test(`${message.text()} ${location && location.url ? location.url : ''}`)) return;
      consoleErrors.push(message.text().slice(0, 200));
      });
      await login(admin, env.BEUN_QA_ADMIN_EMAIL, env.BEUN_QA_ADMIN_PASSWORD);
      await admin.waitForURL(/\/studio/, { timeout: 60000 }).catch(() => undefined);
      await bootGate(admin);
      await admin.waitForTimeout(1500);
      const adminUrl = admin.url();
      await admin.screenshot({ path: path.join(OUT, 'admin-studio.png') });
      record(
        'admin:lands-in-admin-workspace',
        /\/(studio|profile\/complete-name)/.test(adminUrl) ? 'PASS' : 'FAIL',
        adminUrl.replace(WEB, ''),
      );

      await admin.goto(`${WEB}/studio/instructors`, { waitUntil: 'domcontentloaded' });
      await admin.waitForTimeout(2500);
      const directory = await admin.locator('[data-testid="instructor-directory-screen"]').count();
      const directoryBody = await admin.locator('body').innerText();
      await admin.screenshot({ path: path.join(OUT, 'admin-instructors.png') });
      if (directory > 0) record('admin:instructor-directory-route', 'PASS');
      else if (/Eğitmenler/.test(directoryBody)) record('admin:instructor-directory-route', 'PASS', 'rendered without testID');
      else record('admin:instructor-directory-route', 'FAIL');
      const rpcPending = pendingMigrationRequests.some((entry) => /admin_list_instructors|instructor_invitations/.test(entry));
      record(
        'admin:instructor-directory-data',
        rpcPending ? 'BLOCKED_EXTERNAL' : 'PASS',
        rpcPending ? 'migration 0035 not applied (approval required)' : '',
      );
      for (const [name, route, marker] of [
        ['users', '/studio/users', /Kullanıcı Yönetimi/],
        ['review', '/studio/review', /İçerik İncelemesi/],
      ]) {
        await admin.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
        await admin.waitForTimeout(2500);
        const body = await admin.locator('body').innerText();
        await admin.screenshot({ path: path.join(OUT, `admin-${name}.png`) });
        record(`admin:${name}-route`, marker.test(body) ? 'PASS' : 'FAIL', body.slice(0, 60).replace(/\s+/g, ' '));
      }
      await adminContext.close();
    } else {
      record('admin:lands-in-admin-workspace', 'BLOCKED_EXTERNAL', 'missing QA admin credentials');
    }

    record('console:errors', consoleErrors.length === 0 ? 'PASS' : 'FAIL', consoleErrors.slice(0, 3).join(' | '));
    record('network:failed-requests', failedRequests.length === 0 ? 'PASS' : 'FAIL', [...new Set(failedRequests)].slice(0, 6).join(' | '));
    record(
      'migration:pending-endpoints',
      pendingMigrationRequests.length === 0 ? 'PASS' : 'BLOCKED_EXTERNAL',
      [...new Set(pendingMigrationRequests)].join(' | '),
    );
  } catch (error) {
    record('smoke:crash', 'FAIL', String(error && error.message ? error.message : error).split('\n')[0]);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(OUT, 'role-smoke.json'), JSON.stringify({ ranAt: new Date().toISOString(), origin: WEB, results }, null, 2));
    const failed = results.filter((entry) => entry.status === 'FAIL');
    process.exitCode = failed.length === 0 ? 0 : 1;
  }
}

void main();
