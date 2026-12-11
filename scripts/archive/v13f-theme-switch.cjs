#!/usr/bin/env node
'use strict';
/** V13F proves a real theme switch paints dark without remounting the screen. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  const checks = [];
  try {
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 60000 });
    await boot(page);
    await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1400);
    await page.evaluate(() => {
      window.__qaThemeNode = document.querySelector('[data-testid="settings-appearance-screen"]');
    });
    await page.getByRole('tab', { name: 'Koyu', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(900);
    const dark = await page.evaluate(() => {
      const node = window.__qaThemeNode;
      const screen = document.querySelector('[data-testid="settings-appearance-screen"]');
      return {
        sameNode: Boolean(node && screen && node === screen && screen.isConnected),
        background: screen ? getComputedStyle(screen).backgroundColor : null,
        stored: localStorage.getItem('beun.theme.preference.v1'),
      };
    });
    checks.push({ name: 'dark-applied', pass: dark.stored === 'dark' && /rgb\(11, 15, 23\)|rgb\(11,21,48\)|rgb\(11, 21, 48\)/.test(dark.background || ''), detail: dark });
    checks.push({ name: 'no-remount', pass: dark.sameNode, detail: dark });
    await page.getByRole('tab', { name: 'Açık', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(900);
    const light = await page.evaluate(() => {
      const node = window.__qaThemeNode;
      const screen = document.querySelector('[data-testid="settings-appearance-screen"]');
      return { sameNode: Boolean(node && screen && node === screen), stored: localStorage.getItem('beun.theme.preference.v1') };
    });
    checks.push({ name: 'light-restored', pass: light.stored === 'light' && light.sameNode, detail: light });
    await page.getByRole('tab', { name: 'Sistem', exact: true }).first().click().catch(() => undefined);
    await page.waitForTimeout(500);
  } finally {
    await context.close();
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'theme-switch.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks,
    status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL',
  }, null, 2));
  console.log(JSON.stringify({ checks, status: checks.every((check) => check.pass) ? 'PASS' : 'FAIL' }, null, 2));
  if (checks.some((check) => !check.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
