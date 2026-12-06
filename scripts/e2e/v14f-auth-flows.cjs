#!/usr/bin/env node
'use strict';
/**
 * V14F real authentication flows: login, session restore, logout, account switch,
 * saved/system theme persistence, and invalid recovery-callback handling.
 * Real email delivery is BLOCKED_EXTERNAL (no SMTP); keyboard is NOT_RUN (no device).
 * Credentials are read from .env.qa.local and never printed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = 'http://localhost:18082';
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14f');
const VIDEO_DIR = path.join(OUT, 'video');
const checks = [];

function loadEnv(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const MASK = `(() => {
  const go = () => {
    const s = document.createElement('style');
    s.textContent = ['[data-testid="profile-email"]','[data-testid="settings-account-email"]','[data-testid="profile-display-name"]','[data-testid="profile-username"]','[data-testid="settings-account-name"]']
      .map((sel) => sel + '{filter:blur(7px)!important}').join('');
    document.head?.appendChild(s);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
})();`;

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail));
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function nav(page, route, waitMs = 1200) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForURL(new RegExp(route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), { timeout: 15000 });
  await page.waitForTimeout(waitMs);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  await page.locator('input').nth(0).fill(email);
  await page.locator('input').nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
  await page.waitForTimeout(1200);
}

async function logout(page) {
  await nav(page, '/settings', 1400);
  await page.getByRole('button', { name: /Çıkış Yap/i }).first().click();
  await page.waitForURL(/\/login/, { timeout: 30000 });
  await page.waitForTimeout(600);
}

async function bg(page, testId) {
  return page.locator(`[data-testid="${testId}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
}

async function main() {
  loadEnv('.env.qa.local');
  if (!process.env.BEUN_QA_STUDENT_EMAIL || !process.env.BEUN_QA_ADMIN_EMAIL) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } },
  });
  context.setDefaultNavigationTimeout(120000);
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  let videoPath = null;
  let failure = null;
  try {
    await login(page, process.env.BEUN_QA_STUDENT_EMAIL, process.env.BEUN_QA_STUDENT_PASSWORD);
    const homeCards = await page.locator('[data-testid^="home-enrolled-course-"]').count();
    check('real-login-student', /\/home/.test(page.url()) && homeCards > 0, { url: page.url(), homeCards });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1800);
    const restored = await page.locator('[data-testid^="home-enrolled-course-"]').count();
    check('session-restore-reload', /\/home/.test(page.url()) && restored > 0, { url: page.url(), restored });

    await nav(page, '/settings/appearance', 1600);
    await page.waitForSelector('[data-testid="settings-appearance-screen"]', { timeout: 20000 });
    await page.getByRole('tab', { name: 'Koyu', exact: true }).first().click();
    await page.waitForTimeout(900);
    const splashOnThemeChange = await page.locator('[data-testid="brand-intro"]').count();
    check('manual-theme-no-splash-or-reset', splashOnThemeChange === 0 && /\/settings\/appearance/.test(page.url()), { splashOnThemeChange, url: page.url() });
    await nav(page, '/home', 1200);
    const savedDark = await bg(page, 'tab-slot-home');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1600);
    const persistedDark = await bg(page, 'tab-slot-home');
    check('saved-user-theme-dark', savedDark === 'rgb(11, 15, 23)' && persistedDark === savedDark, { savedDark, persistedDark });

    await nav(page, '/settings/appearance', 1400);
    await page.getByRole('tab', { name: 'Sistem', exact: true }).first().click();
    await page.waitForTimeout(900);
    await nav(page, '/home', 1000);
    const systemLight = await bg(page, 'tab-slot-home');
    check('saved-theme-reset-system', systemLight === 'rgb(255, 255, 255)', { systemLight });

    await logout(page);
    const afterLogout = await page.locator('[data-testid="login-screen"]').count();
    check('logout-to-login', afterLogout > 0 && /\/login/.test(page.url()), { url: page.url(), afterLogout });

    await login(page, process.env.BEUN_QA_ADMIN_EMAIL, process.env.BEUN_QA_ADMIN_PASSWORD);
    await page.waitForTimeout(1800);
    const adminBg = await bg(page, 'tab-slot-home');
    // Cross-user isolation: student completed Linux; admin has no enrollment. The shared
    // course-context cache must not leak the previous account's progress.
    await nav(page, '/course/linux-sistem-yonetimi', 2200);
    await page.getByText(/Hakkında|Müfredat/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
    const adminCta = (await page.locator('[data-testid="course-primary-cta"]').first().innerText().catch(() => '')).slice(0, 60);
    check('account-switch-course-context-isolation', /Kursa Başla|Kaydol|Katıl/i.test(adminCta) && !/Tekrar İncele|Devam Et/i.test(adminCta), { adminCta });
    await nav(page, '/settings', 1600);
    const adminRole = await page.getByText('Yönetici', { exact: true }).count();
    check('account-switch-admin-theme', adminBg === 'rgb(11, 15, 23)', { adminBg, adminRole });
    await nav(page, '/studio', 2000);
    const studioScreen = await page.locator('[data-testid="studio-screen"]').count();
    const studioForbidden = await page.locator('[data-testid="studio-forbidden-screen"]').count();
    check('account-switch-admin-role', adminRole > 0 && studioScreen > 0 && studioForbidden === 0, { adminRole, studioScreen, studioForbidden });
    await logout(page);

    await page.goto(`${WEB}/reset-password`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForSelector('[data-testid="reset-password-screen"]', { timeout: 20000 });
    await page.getByTestId('reset-password-submit').click();
    await page.waitForTimeout(500);
    const resetValidation = (await page.locator('body').innerText()).includes('Lütfen e-posta adresinizi girin');
    check('recovery-request-validation', resetValidation, { resetValidation });

    await page.goto(`${WEB}/callback?error=access_denied&error_description=qa-invalid`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1800);
    const callbackText = await page.locator('body').innerText();
    const callbackError = /Doğrulama Başarısız/.test(callbackText);
    check('recovery-callback-invalid', callbackError, { callbackError, text: callbackText.slice(0, 160) });

    check('no-page-errors', errors.length === 0, { errors });
  } catch (error) {
    failure = error;
  } finally {
    const vid = page.video();
    await context.close();
    if (vid) videoPath = await vid.path().catch(() => null);
    await browser.close();
  }
  if (videoPath) {
    const dest = path.join(VIDEO_DIR, 'v14f-auth-flows.webm');
    fs.copyFileSync(videoPath, dest);
    for (const f of fs.readdirSync(VIDEO_DIR)) if (f.startsWith('page@')) fs.rmSync(path.join(VIDEO_DIR, f), { force: true });
  }
  const result = {
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(),
    platform: 'Expo Web (not native evidence)',
    checks,
    external: {
      realEmailDelivery: 'BLOCKED_EXTERNAL',
      nativeKeyboard: 'NOT_RUN_DEVICE',
      oauthProviders: 'BLOCKED_EXTERNAL',
    },
    video: fs.existsSync(path.join(VIDEO_DIR, 'v14f-auth-flows.webm')) ? 'video/v14f-auth-flows.webm' : null,
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
  };
  fs.writeFileSync(path.join(OUT, 'v14f-auth-flows.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, checks: checks.length }, null, 2));
  if (failure) throw failure;
  if (result.status !== 'PASS') process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
