#!/usr/bin/env node
'use strict';
/** V14 responsive checks for the redesigned auth screens and compact Home carousel. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./playwright-resolver.cjs').resolvePlaywright();

const WEB = 'http://localhost:18082';
const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.V14_OUT ? path.resolve(process.env.V14_OUT) : path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14');
const WIDTHS = [320, 360, 375, 390, 412, 430, 768];
const checks = [];

function loadEnv(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail));
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function overflow(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
}

async function main() {
  loadEnv('.env.qa.local');
  if (!process.env.BEUN_QA_STUDENT_EMAIL) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: 'light' });
      context.setDefaultNavigationTimeout(120000);
      const page = await context.newPage();
      try {
        await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForTimeout(350);
        const loginScreen = await page.locator('[data-testid="login-screen"]').boundingBox();
        const loginOverflow = await overflow(page);
        check(`login-${width}`, loginOverflow.scrollWidth <= width + 1 && loginScreen && loginScreen.width <= width, { loginOverflow, width: loginScreen?.width });

        await page.goto(`${WEB}/register`, { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForTimeout(350);
        const registerScreen = await page.locator('[data-testid="register-screen"]').boundingBox();
        const registerOverflow = await overflow(page);
        const submitVisible = await page.getByRole('button', { name: 'Kayıt Ol' }).isVisible().catch(() => false);
        check(`register-${width}`, registerOverflow.scrollWidth <= width + 1 && registerScreen && registerScreen.width <= width && submitVisible, { registerOverflow, width: registerScreen?.width, submitVisible });
      } finally {
        await context.close();
      }
    }

    const authContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    authContext.setDefaultNavigationTimeout(120000);
    const page = await authContext.newPage();
    try {
      await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.locator('input').nth(0).fill(process.env.BEUN_QA_STUDENT_EMAIL);
      await page.locator('input').nth(1).fill(process.env.BEUN_QA_STUDENT_PASSWORD);
      await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
      await page.waitForURL(/\/home/, { timeout: 60000 });
      await boot(page);
      await page.waitForTimeout(1000);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => { window.history.pushState({}, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); });
        await page.waitForTimeout(600);
        const card = page.locator('[data-testid^="home-enrolled-course-"]').first();
        const box = await card.boundingBox();
        const homeOverflow = await overflow(page);
        check(`home-carousel-${width}`, homeOverflow.scrollWidth <= width + 1 && box && box.width <= width - 30, { homeOverflow, cardWidth: box ? Math.round(box.width) : null, cardHeight: box ? Math.round(box.height) : null });
      }
    } finally {
      await authContext.close();
    }
  } finally {
    await browser.close();
  }
  const result = {
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(),
    platform: 'Expo Web (not native evidence)',
    widths: WIDTHS,
    checks,
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
  };
  fs.writeFileSync(path.join(OUT, 'v14-responsive-results.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, checks: checks.length }, null, 2));
  if (result.status !== 'PASS') process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
