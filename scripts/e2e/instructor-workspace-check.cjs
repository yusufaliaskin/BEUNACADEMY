/* Live instructor workspace check (self-restoring).
 * Promotes the QA student through the admin RPC, renders the instructor workspace in
 * Expo Web, verifies admin-only routes stay guarded, then revokes the role again.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'verification', 'instructor-workspace');
const WEB = (process.env.WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const results = [];
const record = (id, status, detail = '') => {
  results.push({ id, status, detail });
  console.log(`${status} ${id}${detail ? ` :: ${detail}` : ''}`);
};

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

async function bootGate(page) {
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'attached', timeout: 20000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
}

async function main() {
  if (!env.BEUN_QA_ADMIN_EMAIL || !env.BEUN_QA_STUDENT_EMAIL || !env.EXPO_PUBLIC_SUPABASE_URL) {
    record('instructor-workspace', 'BLOCKED_EXTERNAL', 'missing QA configuration');
    return;
  }
  const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false },
  });
  const { error: signInError } = await admin.auth.signInWithPassword({
    email: env.BEUN_QA_ADMIN_EMAIL,
    password: env.BEUN_QA_ADMIN_PASSWORD,
  });
  if (signInError) {
    record('instructor-workspace:admin-signin', 'FAIL', signInError.message);
    return;
  }

  const { data: listing, error: listError } = await admin.rpc('admin_list_users', {
    p_search: env.BEUN_QA_STUDENT_EMAIL,
    p_role: null,
    p_status: null,
    p_limit: 10,
    p_offset: 0,
  });
  const student = Array.isArray(listing)
    ? listing.find((row) => String(row.email || '').toLowerCase() === env.BEUN_QA_STUDENT_EMAIL.toLowerCase())
    : null;
  if (listError || !student) {
    record('instructor-workspace:find-student', 'FAIL', listError ? listError.message : 'not found');
    await admin.auth.signOut();
    return;
  }
  if (student.role !== 'user') {
    record('instructor-workspace', 'BLOCKED_EXTERNAL', `student role is ${student.role}`);
    await admin.auth.signOut();
    return;
  }

  const { data: promoted, error: promoteError } = await admin.rpc('admin_promote_instructor', {
    p_email: env.BEUN_QA_STUDENT_EMAIL,
  });
  if (promoteError || promoted !== 'promoted') {
    record('instructor-workspace:promote', 'FAIL', promoteError ? promoteError.message : String(promoted));
    await admin.auth.signOut();
    return;
  }
  record('instructor-workspace:promote', 'PASS');

  const browser = await chromium.launch();
  const consoleErrors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 160));
    });
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await bootGate(page);
    await page.getByLabel('E-posta', { exact: true }).fill(env.BEUN_QA_STUDENT_EMAIL);
    await page.getByLabel('Parola', { exact: true }).fill(env.BEUN_QA_STUDENT_PASSWORD);
    await page.getByRole('button', { name: 'Giriş Yap' }).click();
    await page.waitForURL(/\/studio/, { timeout: 60000 }).catch(() => undefined);
    await bootGate(page);
    await page.waitForTimeout(1500);
    const studioUrl = page.url();
    const studioBody = await page.locator('body').innerText();
    await page.screenshot({ path: path.join(OUT, 'instructor-studio.png') });
    record('instructor:lands-in-studio', /\/studio/.test(studioUrl) ? 'PASS' : 'FAIL', studioUrl.replace(WEB, ''));
    record('instructor:dashboard-role-copy', /Eğitmen Paneli/.test(studioBody) ? 'PASS' : 'FAIL');
    record(
      'instructor:no-admin-governance',
      /İçerik İncelemesi|Eğitmen Yönetimi|Kullanıcı Yönetimi/.test(studioBody) ? 'FAIL' : 'PASS',
    );

    await page.goto(`${WEB}/studio/users`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    const usersBody = await page.locator('body').innerText();
    await page.screenshot({ path: path.join(OUT, 'instructor-admin-route-denied.png') });
    record(
      'instructor:admin-route-denied',
      /yalnızca yetkili yöneticilere|Giriş gerekli/i.test(usersBody) ? 'PASS' : 'FAIL',
    );
    await context.close();
    record('instructor:console-errors', consoleErrors.length === 0 ? 'PASS' : 'FAIL', consoleErrors.slice(0, 2).join(' | '));
  } finally {
    await browser.close();
    const { data: revoked, error: revokeError } = await admin.rpc('admin_revoke_instructor', {
      p_profile_id: student.id,
    });
    record(
      'instructor-workspace:revoke',
      !revokeError && revoked === 'revoked' ? 'PASS' : 'FAIL',
      revokeError ? revokeError.message : String(revoked),
    );
    const { data: restored } = await admin.rpc('admin_list_users', {
      p_search: env.BEUN_QA_STUDENT_EMAIL, p_role: null, p_status: null, p_limit: 10, p_offset: 0,
    });
    const restoredRole = Array.isArray(restored) ? restored[0]?.role : null;
    record('instructor-workspace:restored-role', restoredRole === 'user' ? 'PASS' : 'FAIL', `role=${restoredRole}`);
    await admin.auth.signOut();
  }
}

void main().then(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'instructor-workspace.json'), JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  process.exitCode = results.some((entry) => entry.status === 'FAIL') ? 1 : 0;
}).catch((error) => {
  console.error('FAIL instructor-workspace:crash ::', String(error && error.message ? error.message : error));
  process.exitCode = 1;
});
