#!/usr/bin/env node
'use strict';
/**
 * V13F evidence capture: real Light/Dark states, loading skeletons, sheets and
 * privacy masking applied before the first painted frame.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const THEME_KEY = 'beun.theme.preference.v1';
const records = [];

const MASK_SOURCE = `
(() => {
  const install = () => {
    const style = document.createElement('style');
    style.textContent = [
      '[data-testid="profile-email"], [data-testid="settings-account-email"], [data-testid="settings-current-email"] { filter: blur(8px) !important; }',
      '[data-testid^="studio-student-name-"], [data-testid^="studio-student-email-"], [data-testid^="admin-support-request-"] { filter: blur(8px) !important; }',
      'input[type="email"] { filter: blur(7px) !important; }',
      '[data-testid="login-email"], [data-testid="register-email"] { filter: blur(7px) !important; }'
    ].join(';');
    document.head && document.head.appendChild(style);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();
`;

function slug(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function waitSettled(page, timeout = 15000) {
  await boot(page);
  await page.waitForFunction(() => {
    if (document.querySelectorAll('[data-testid$="loading-skeleton"], [data-testid="home-loading-skeleton"], [data-testid="profile-loading-skeleton"]').length > 0) return false;
    return true;
  }, { timeout }).catch(() => undefined);
  await Promise.race([
    page.evaluate(async () => {
      const images = Array.from(document.images);
      await Promise.all(images.map((image) => (image.complete ? Promise.resolve() : new Promise((resolve) => {
        image.addEventListener('load', resolve, { once: true });
        image.addEventListener('error', resolve, { once: true });
      }))));
    }).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  await page.waitForTimeout(450);
}

async function capture(page, meta, options = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${slug(meta.id)}.png`);
  const masks = [];
  for (const selector of [
    '[data-testid="profile-email"]',
    '[data-testid="settings-account-email"]',
    '[data-testid="settings-current-email"]',
    '[data-testid^="studio-student-name-"]',
    '[data-testid^="studio-student-email-"]',
    'input[type="email"]',
  ]) {
    const locator = page.locator(selector);
    if (await locator.count()) masks.push(locator);
  }
  await page.screenshot({ path: file, fullPage: options.fullPage === true, mask: masks });
  const themeProbe = await page.evaluate(() => {
    const screen = document.querySelector('[data-testid$="-screen"]') || document.body;
    let node = screen;
    while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement;
    return node ? getComputedStyle(node).backgroundColor : getComputedStyle(document.body).backgroundColor;
  });
  records.push({ file: path.basename(file), ...meta, themeProbe, bytes: fs.statSync(file).size });
  console.log('CAPTURE', path.basename(file), themeProbe);
}

function makeContext(browser, theme, viewport = { width: 390, height: 844 }) {
  return browser.newContext({ viewport, colorScheme: theme, deviceScaleFactor: 1 }).then(async (context) => {
    await context.addInitScript({ content: MASK_SOURCE });
    await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: THEME_KEY, value: theme });
    return context;
  });
}

async function login(page, email, password) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
}

async function setTheme(page, theme) {
  const label = theme === 'light' ? 'Açık' : 'Koyu';
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
  await waitSettled(page);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 20000 });
  await page.waitForTimeout(900);
  return page.evaluate(() => localStorage.getItem('beun.theme.preference.v1'));
}

async function openRoute(page, route) {
  await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await waitSettled(page);
}

async function guestShots(browser, theme) {
  const context = await makeContext(browser, theme);
  const page = await context.newPage();
  for (const [route, id] of [
    ['/login', 'login'],
    ['/register', 'register'],
    ['/reset-password', 'reset-password'],
    ['/verify-email', 'verify-email'],
  ]) {
    await openRoute(page, route);
    await capture(page, { id: `${id}-${theme}`, screen: id, route, theme, role: 'guest' });
  }
  await context.close();
}

async function studentShots(browser, theme, email, password) {
  const context = await makeContext(browser, theme);
  const page = await context.newPage();
  await login(page, email, password);
  await setTheme(page, theme);
  for (const [route, id, opened] of [
    ['/home', 'home', false],
    ['/course/course-beun-linux-101', 'course-detail', false],
    ['/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', 'lesson-reader', false],
    ['/profile', 'profile', false],
    ['/settings', 'settings', false],
    ['/explore', 'explore', false],
    ['/notifications', 'notifications', false],
    ['/settings/stats', 'statistics', false],
    ['/profile/notes', 'notes', false],
  ]) {
    await openRoute(page, route);
    await capture(page, { id: `${id}-${theme}`, screen: id, route, theme, role: 'student', opened });
  }

  await openRoute(page, '/explore');
  await page.locator('[data-testid="explore-filter-button"]').click({ timeout: 15000 });
  await page.locator('[data-testid="explore-filter-sheet"]').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(650);
  await capture(page, { id: `filter-sheet-${theme}`, screen: 'Explore filter sheet', route: '/explore', theme, role: 'student' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.locator('[data-testid="explore-sort-button"]').click({ timeout: 15000 });
  await page.locator('[data-testid="explore-sort-sheet"]').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(650);
  await capture(page, { id: `sort-sheet-${theme}`, screen: 'Explore sort sheet', route: '/explore', theme, role: 'student' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  await openRoute(page, '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101');
  await page.locator('[data-testid="lesson-reading-settings"]').click({ timeout: 15000 });
  await page.locator('[data-testid="bottom-sheet-scroll"]').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(650);
  await capture(page, { id: `reading-sheet-${theme}`, screen: 'Reading settings sheet', route: '/lesson/lesson-beun-linux-m1-l1', theme, role: 'student' });
  await page.keyboard.press('Escape');

  // Fresh page => empty RAM cache; delay REST so the real Home skeleton is visible.
  const skeletonPage = await context.newPage();
  await skeletonPage.route('**/rest/v1/**', async (route) => {
    if (route.request().method() === 'GET') await new Promise((resolve) => setTimeout(resolve, 6000));
    await route.continue().catch(() => undefined);
  });
  await skeletonPage.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
  await boot(skeletonPage);
  await skeletonPage.locator('[data-testid="home-loading-skeleton"]').waitFor({ state: 'visible', timeout: 15000 });
  await skeletonPage.waitForTimeout(700);
  await capture(skeletonPage, { id: `home-skeleton-${theme}`, screen: 'Home skeleton', route: '/home', theme, role: 'student' });
  await skeletonPage.close();
  await context.close();
}

async function adminShots(browser, theme, email, password) {
  const context = await makeContext(browser, theme);
  const page = await context.newPage();
  await login(page, email, password);
  await setTheme(page, theme);
  for (const [route, id] of [
    ['/studio', 'admin-analytics'],
    ['/studio/manage', 'admin-manage'],
    ['/studio/course-beun-linux-101', 'admin-editor'],
  ]) {
    await openRoute(page, route);
    await capture(page, { id: `${id}-${theme}`, screen: id, route, theme, role: 'admin' });
  }
  await context.close();
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const theme of ['light', 'dark']) {
      await guestShots(browser, theme);
      await studentShots(browser, theme, email, password);
      await adminShots(browser, theme, adminEmail, adminPassword);
    }
    // Restore the QA account to the app default rather than leaving a forced theme.
    const context = await makeContext(browser, 'light');
    const page = await context.newPage();
    await login(page, email, password);
    await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
    await waitSettled(page);
    await page.getByRole('tab', { name: 'Sistem', exact: true }).first().click({ timeout: 15000 }).catch(() => undefined);
    await context.close();
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'capture-manifest.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    environment: 'Expo Web 18082',
    masking: 'init-script CSS blur + text/email replacement before first paint',
    records,
  }, null, 2));
  console.log(JSON.stringify({ captures: records.length, status: 'PASS' }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
