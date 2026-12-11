#!/usr/bin/env node
'use strict';
/**
 * V14 evidence: redesigned auth screens, Login→Home theme continuity, compact
 * Continue Learning carousel, Home skeleton, sheets, profile/settings, masked admin.
 * Run: node scripts/e2e/v14-capture.cjs
 * QA credentials are read from .env.qa.local and never printed or written to artifacts.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = 'http://localhost:18082';
const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.V14_OUT ? path.resolve(process.env.V14_OUT) : path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14');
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
    s.textContent = [
      '[data-testid="profile-email"]',
      '[data-testid="settings-account-email"]',
      '[data-testid="profile-display-name"]',
      '[data-testid="profile-username"]',
      '[data-testid="settings-account-name"]',
      '[data-testid^="studio-student-name-"]',
      '[data-testid^="studio-student-email-"]'
    ].map((sel) => sel + '{filter:blur(7px)!important}').join('');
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

async function nav(page, route, waitMs = 1000) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForURL(new RegExp(route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), { timeout: 15000 });
  await page.waitForTimeout(waitMs);
}

async function shot(page, name, fullPage = false) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}

async function adminLogin(page) {
  const email = process.env.BEUN_QA_ADMIN_EMAIL;
  const password = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
}

async function backgroundColor(page, testId) {
  return page.locator(`[data-testid="${testId}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
}

async function captureAuth(mode) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: mode });
  context.setDefaultNavigationTimeout(120000);
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  try {
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(700);
    await shot(page, `login-${mode}`);
    const logo = await page.locator('[data-testid="login-brand-logo"]').count();

    await page.goto(`${WEB}/register`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(600);
    await shot(page, `register-${mode}`);
    const registerForm = await page.locator('[data-testid="register-screen"]').count();

    await page.goto(`${WEB}/reset-password`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(600);
    await shot(page, `reset-password-${mode}`);
    const resetForm = await page.locator('[data-testid="reset-password-screen"]').count();

    check(`auth-screens-${mode}`, logo > 0 && registerForm > 0 && resetForm > 0, { logo, registerForm, resetForm, errors });
    return errors;
  } finally {
    await context.close();
    await browser.close();
  }
}

async function captureThemeAndHome(mode, video) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: mode,
    ...(video ? { recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } } } : {}),
  });
  context.setDefaultNavigationTimeout(120000);
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  let videoPath = null;
  let failure = null;
  try {
    const email = process.env.BEUN_QA_STUDENT_EMAIL;
    const password = process.env.BEUN_QA_STUDENT_PASSWORD;
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    const loginBg = await backgroundColor(page, 'login-screen');
    await page.locator('input').nth(0).fill(email);
    await page.locator('input').nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 60000 });
    await boot(page);
    await page.waitForTimeout(1400);
    const homeBg = await backgroundColor(page, 'tab-slot-home');
    check(`theme-continuity-${mode}`, loginBg === homeBg, { loginBg, homeBg });

    const cards = page.locator('[data-testid^="home-enrolled-course-"]');
    const count = await cards.count();
    const first = cards.first();
    await first.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const box = await first.boundingBox();
    const geometry = box ? { width: Math.round(box.width), height: Math.round(box.height) } : null;
    check(`compact-carousel-${mode}`, count > 0 && geometry && geometry.height >= 120 && geometry.height <= 175 && geometry.width >= 240 && geometry.width <= 290, { count, geometry });
    await shot(page, `home-compact-${mode}`);
    if (count > 1) {
      await cards.nth(1).scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
    }

    if (mode === 'light') {
      // Saved account preference is `system`: a real OS appearance change must
      // re-resolve the theme without a reload or a second splash.
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(800);
      const systemDarkBg = await backgroundColor(page, 'tab-slot-home');
      const splashAgain = await page.locator('[data-testid="brand-intro"]').count();
      check('system-theme-follow-light', systemDarkBg === 'rgb(11, 15, 23)' && splashAgain === 0, { systemDarkBg, splashAgain });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(500);
    }

    // Home skeleton: delay catalog reads after a fresh load so the real layout shimmer is visible.
    await page.route('**/rest/v1/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3200));
      await route.continue().catch(() => undefined);
    });
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(600);
    const skeletonVisible = await page.locator('[data-testid="home-loading-skeleton"]').count();
    await shot(page, `home-skeleton-${mode}`);
    check(`home-skeleton-${mode}`, skeletonVisible > 0, { skeletonVisible });
    await page.unroute('**/rest/v1/**');
    await page.waitForTimeout(3600);

    await nav(page, '/explore', 1600);
    await page.locator('[data-testid="explore-sort-button"]').evaluate((el) => el.click());
    await page.waitForTimeout(700);
    await shot(page, `sort-sheet-${mode}`);
    const sortSheet = await page.locator('[data-testid="explore-sort-sheet"]').count();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.locator('[data-testid="explore-filter-button"]').evaluate((el) => el.click());
    await page.waitForTimeout(700);
    await shot(page, `filter-sheet-${mode}`);
    const filterSheet = await page.locator('[data-testid="explore-filter-sheet"]').count();
    await page.keyboard.press('Escape');
    check(`sheets-${mode}`, sortSheet > 0 && filterSheet > 0, { sortSheet, filterSheet });

    await nav(page, '/course/linux-sistem-yonetimi', 1800);
    await page.waitForSelector('[data-testid="course-detail-screen"]', { timeout: 20000 });
    await page.getByText(/Hakkında|Müfredat/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    await shot(page, `course-detail-${mode}`);
    await nav(page, '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', 2200);
    const lessonOk = await page.waitForSelector('[data-testid="lesson-screen"]', { timeout: 25000 }).then(() => 1).catch(() => 0);
    await page.waitForTimeout(700);
    const readerBg = lessonOk ? await backgroundColor(page, 'lesson-screen') : null;
    const readerExpected = mode === 'light' ? 'rgb(255, 255, 255)' : 'rgb(11, 15, 23)';
    const objectiveBg = lessonOk ? await page.locator('[data-testid="lesson-objective-card"]').evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => null) : null;
    await shot(page, `lesson-reader-${mode}`);
    check(`reader-${mode}`, lessonOk > 0 && readerBg === readerExpected && (mode !== 'dark' || objectiveBg !== 'rgb(255, 255, 255)'), { lessonOk, readerBg, readerExpected, objectiveBg });

    await nav(page, '/profile', 1800);
    const profileOk = await page.locator('[data-testid="profile-screen"]').count();
    await shot(page, `profile-${mode}`);
    await nav(page, '/settings', 1600);
    const settingsOk = await page.locator('[data-testid="settings-screen"]').count();
    await shot(page, `settings-${mode}`);
    check(`profile-settings-${mode}`, profileOk > 0 && settingsOk > 0, { profileOk, settingsOk });

    check(`no-page-errors-${mode}`, errors.length === 0, { errors });
  } catch (error) {
    failure = error;
  } finally {
    if (video) {
      const vid = page.video();
      await context.close();
      if (vid) videoPath = await vid.path().catch(() => null);
    } else {
      await context.close();
    }
    await browser.close();
  }
  if (failure) throw failure;
  return videoPath;
}

async function captureAdmin() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  context.setDefaultNavigationTimeout(120000);
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  const hashes = {};
  try {
    await adminLogin(page);
    // Admin QA account has an explicit saved dark preference; drive the real
    // Settings control so the light capture is a real resolved theme, not just
    // a browser colorScheme override.
    await nav(page, '/settings/appearance', 1600);
    await page.waitForSelector('[data-testid="settings-appearance-screen"]', { timeout: 20000 });
    await page.getByRole('tab', { name: 'Açık', exact: true }).first().click();
    await page.waitForTimeout(900);

    for (const mode of ['light', 'dark']) {
      if (mode === 'dark') {
        await nav(page, '/settings/appearance', 1200);
        await page.getByRole('tab', { name: 'Koyu', exact: true }).first().click();
        await page.waitForTimeout(900);
      }
      await nav(page, '/studio/course-beun-linux-101', 2200);
      const editor = await page.waitForSelector('[data-testid="studio-course-editor"]', { timeout: 30000 }).then(() => 1).catch(() => 0);
      await page.waitForTimeout(800);
      const editorBg = await backgroundColor(page, 'studio-course-editor');
      const loadingText = await page.locator('text=/Kurs yükleniyor/i').count();
      const expected = mode === 'light' ? 'rgb(255, 255, 255)' : 'rgb(11, 15, 23)';
      const editorPath = path.join(OUT, `admin-editor-${mode}.png`);
      await page.screenshot({ path: editorPath });
      hashes[`editor-${mode}`] = fs.readFileSync(editorPath).toString('base64').slice(0, 120);
      check(`admin-editor-${mode}`, editor > 0 && loadingText === 0 && editorBg === expected, { editor, loadingText, editorBg, expected });

      await nav(page, '/studio/manage', 1800);
      const manage = await page.locator('[data-testid="studio-manage-screen"]').count();
      await page.waitForTimeout(1600);
      const manageBg = await backgroundColor(page, 'studio-manage-screen');
      const managePath = path.join(OUT, `admin-manage-${mode}.png`);
      await page.screenshot({ path: managePath });
      hashes[`manage-${mode}`] = fs.readFileSync(managePath).toString('base64').slice(0, 120);
      check(`admin-manage-${mode}`, manage > 0 && manageBg === expected, { manage, manageBg, expected });
    }
    check('admin-theme-pair-distinct',
      hashes['editor-light'] !== hashes['editor-dark'] && hashes['manage-light'] !== hashes['manage-dark'],
      { editorDistinct: hashes['editor-light'] !== hashes['editor-dark'], manageDistinct: hashes['manage-light'] !== hashes['manage-dark'] });

    // Restore the QA admin account's original saved preference.
    await nav(page, '/settings/appearance', 1400);
    await page.getByRole('tab', { name: 'Koyu', exact: true }).first().click();
    await page.waitForTimeout(700);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function main() {
  loadEnv('.env.qa.local');
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  if (!process.env.BEUN_QA_STUDENT_EMAIL) throw new Error('BLOCKED_CREDENTIAL');

  const lightErrors = await captureAuth('light');
  const darkErrors = await captureAuth('dark');
  const videoPath = await captureThemeAndHome('dark', true);
  await captureThemeAndHome('light', false);
  await captureAdmin();

  const result = {
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(),
    platform: 'Expo Web (not native evidence)',
    checks,
    video: videoPath ? path.relative(OUT, videoPath).replace(/\\/g, '/') : null,
    authErrors: { light: lightErrors, dark: darkErrors },
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
  };
  fs.writeFileSync(path.join(OUT, 'v14-capture-results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, checks: checks.length }, null, 2));
  if (result.status !== 'PASS') process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
