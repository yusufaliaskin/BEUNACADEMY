#!/usr/bin/env node
'use strict';
/** V13F 375/412 dp verification for changed screens. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const WIDTHS = [375, 412];
const ROUTES = [
  '/home', '/explore', '/my-learning', '/profile', '/course/course-beun-linux-101',
  '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', '/settings',
];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const page = await context.newPage();
    await login(page, email, password);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ROUTES) {
        const errors = [];
        const onError = (error) => errors.push(String(error.message || error).split('\n')[0]);
        page.on('pageerror', onError);
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await boot(page);
        await page.waitForTimeout(route === '/home' ? 2600 : 1200);
        const metrics = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          text: document.body.innerText.trim().length,
          courseCards: document.querySelectorAll('[data-testid^="explore-course-"], [data-testid^="home-enrolled-"]').length,
        }));
        page.off('pageerror', onError);
        results.push({ width, route, ...metrics, errors });
      }
    }
    await context.close();
  } finally {
    await browser.close();
  }
  const issues = results.filter((item) => item.overflow > 1 || item.text < 20 || item.errors.length);
  fs.writeFileSync(path.join(OUT, 'responsive-extra-widths.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    widths: WIDTHS,
    routes: ROUTES,
    checks: results.length,
    issues,
    status: issues.length ? 'FAIL' : 'PASS',
    results,
  }, null, 2));
  console.log(JSON.stringify({ status: issues.length ? 'FAIL' : 'PASS', checks: results.length, issues: issues.length }, null, 2));
  if (issues.length) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
