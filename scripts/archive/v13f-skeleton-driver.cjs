#!/usr/bin/env node
'use strict';
/** V13F skeleton driver lifecycle: running, hidden stop, visible resume, reduced static. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f', 'skeletons');
const checks = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}
async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email); await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 }); await boot(page);
}
async function skeletonPage(context) {
  const page = await context.newPage();
  await page.route('**/rest/v1/**', async (route) => {
    if (route.request().method() === 'GET') await new Promise((resolve) => setTimeout(resolve, 8000));
    await route.continue().catch(() => undefined);
  });
  await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
  await boot(page);
  await page.locator('[data-testid="home-loading-skeleton"]').waitFor({ state: 'visible', timeout: 20000 });
  return page;
}
async function driver(page) {
  return page.evaluate(() => globalThis.__BEUN_SKELETON_DRIVER__ || null);
}
async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const loginPage = await context.newPage(); await login(loginPage, email, password); await loginPage.close();
    const page = await skeletonPage(context);
    const running = await driver(page);
    checks.push({ name: 'driver-running', pass: Boolean(running?.running && running?.subscribers > 0), detail: running });
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    const hidden = await driver(page);
    checks.push({ name: 'hidden-stops-driver', pass: Boolean(hidden && hidden.running === false), detail: hidden });
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(700);
    const resumed = await driver(page);
    checks.push({ name: 'visible-resumes-driver', pass: Boolean(resumed?.running), detail: resumed });
    await page.close(); await context.close();

    const reducedContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'reduce' });
    const reducedLogin = await reducedContext.newPage(); await login(reducedLogin, email, password); await reducedLogin.close();
    const reduced = await skeletonPage(reducedContext);
    const reducedDriver = await driver(reduced);
    checks.push({ name: 'reduced-driver-static', pass: reducedDriver?.running !== true, detail: reducedDriver });
    await reduced.close(); await reducedContext.close();
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, 'skeleton-driver-results.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks,
    status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL',
  }, null, 2));
  console.log(JSON.stringify({ checks, status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL' }, null, 2));
  if (checks.some((check) => !check.pass)) process.exit(1);
}
main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
