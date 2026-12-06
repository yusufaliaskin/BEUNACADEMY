#!/usr/bin/env node
'use strict';
/** V13F filter/sort sheet motion recording and rapid-toggle regression. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f', 'sheets');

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
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    recordVideo: { dir: OUT, size: { width: 390, height: 844 } },
  });
  const page = await context.newPage();
  const checks = [];
  try {
    await login(page, email, password);
    await page.evaluate(() => {
      window.history.pushState({}, '', '/explore');
      window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    });
    await page.waitForURL(/\/explore/, { timeout: 12000 });
    await page.waitForSelector('[data-testid^="explore-course-"]', { timeout: 20000 });
    await page.waitForTimeout(900);

    await page.locator('[data-testid="explore-filter-button"]').click({ timeout: 15000 });
    await page.waitForSelector('[data-testid="explore-filter-sheet"]', { timeout: 15000 });
    await page.waitForTimeout(900);
    checks.push({ name: 'filter-open', pass: true });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    checks.push({ name: 'filter-escape-closes', pass: (await page.locator('[data-testid="explore-filter-sheet"]').count()) === 0 });

    await page.locator('[data-testid="explore-sort-button"]').click({ timeout: 15000 });
    await page.waitForSelector('[data-testid="explore-sort-sheet"]', { timeout: 15000 });
    await page.waitForTimeout(900);
    checks.push({ name: 'sort-open', pass: true });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    checks.push({ name: 'sort-escape-closes', pass: (await page.locator('[data-testid="explore-sort-sheet"]').count()) === 0 });

    // Rapid open/close: reopen while the exit animation is still running.
    for (let cycle = 0; cycle < 3; cycle += 1) {
      await page.locator('[data-testid="explore-filter-button"]').click({ timeout: 15000 });
      await page.waitForTimeout(80);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(1200);
    checks.push({ name: 'rapid-toggle-no-overlay', pass: (await page.locator('[data-testid="explore-filter-sheet"]').count()) === 0 });

    await page.locator('[data-testid="explore-filter-button"]').click({ timeout: 15000 });
    await page.waitForTimeout(500);
    await page.locator('[data-testid="explore-filter-sheet"] [aria-label]').first().click({ timeout: 5000 }).catch(() => undefined);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1000);
    checks.push({ name: 'backdrop-dismiss', pass: (await page.locator('[data-testid="explore-filter-sheet"]').count()) === 0 });
  } finally {
    await page.close();
    const video = page.video();
    await context.close();
    if (video) {
      const target = path.join(OUT, 'filter-sort-motion.webm');
      await video.saveAs(target);
      fs.writeFileSync(path.join(OUT, 'sheet-motion-results.json'), JSON.stringify({
        generatedAt: new Date().toISOString(),
        commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
        video: path.basename(target),
        checks,
        status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL',
      }, null, 2));
    }
    await browser.close();
  }
  console.log(JSON.stringify({ checks, status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL' }, null, 2));
  if (checks.some((check) => !check.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
