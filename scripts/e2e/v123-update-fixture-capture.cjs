#!/usr/bin/env node
'use strict';
/** Isolated update-system fixture capture (development preview server only). */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18083').replace(/\/$/, '');
const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v123', '_update-fixture');
const THEME_KEY = 'beun.theme.preference.v1';
const entries = [];

function slug(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, email, password) {
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await bootGate(page);
}

async function capture(page, meta) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${slug(meta.id)}.png`);
  await page.screenshot({ path: file, fullPage: meta.fullPage === true });
  entries.push({ file, ...meta, source: 'fixture', generatedAt: new Date().toISOString() });
  console.log('CAPTURE', path.basename(file));
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: THEME_KEY, value: theme });
      const page = await context.newPage();
      await login(page, email, password);
      await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: /daha sonra/i }).first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
      await page.getByRole('tab', { name: theme === 'light' ? 'Açık' : 'Koyu', exact: true }).first().click({ timeout: 15000 });
      await page.waitForTimeout(1200);
      await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(2800);
      await capture(page, { id: `update-popup-available-${theme}`, screen: 'Update popup (fixture)', route: '/home', theme, viewport: '390x844', role: 'student', fixture: true });
      await page.getByRole('button', { name: /daha sonra/i }).first().click({ timeout: 15000 });
      await page.waitForTimeout(800);
      await capture(page, { id: `update-header-icon-${theme}`, screen: 'Home update icon (fixture)', route: '/home', theme, viewport: '390x844', role: 'student', fixture: true });

      await page.goto(`${WEB}/settings/update`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: /daha sonra/i }).first().click({ timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(400);
      await capture(page, { id: `update-settings-${theme}`, screen: 'Software update settings (fixture)', route: '/settings/update', theme, viewport: '390x844', role: 'student', fixture: true, fullPage: true });

      await page.goto(`${WEB}/home?updateScenario=download`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: /şimdi güncelle/i }).first().click({ timeout: 15000 });
      await page.waitForTimeout(350);
      await capture(page, { id: `update-download-progress-${theme}`, screen: 'Update download progress (fixture)', route: '/home?updateScenario=download', theme, viewport: '390x844', role: 'student', fixture: true });
      await page.waitForTimeout(1200);
      await capture(page, { id: `update-download-progress-64-${theme}`, screen: 'Update download progress 64% (fixture)', route: '/home?updateScenario=download', theme, viewport: '390x844', role: 'student', fixture: true });
      await page.waitForTimeout(1500);
      await capture(page, { id: `update-verifying-${theme}`, screen: 'Update verification (fixture)', route: '/home?updateScenario=download', theme, viewport: '390x844', role: 'student', fixture: true });
      await page.waitForTimeout(1500);
      await capture(page, { id: `update-ready-to-install-${theme}`, screen: 'Update ready to install (fixture)', route: '/home?updateScenario=download', theme, viewport: '390x844', role: 'student', fixture: true });

      await page.goto(`${WEB}/home?updateScenario=error`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: /şimdi güncelle/i }).first().click({ timeout: 15000 });
      await page.waitForTimeout(4300);
      await capture(page, { id: `update-error-${theme}`, screen: 'Update verification error (fixture)', route: '/home?updateScenario=error', theme, viewport: '390x844', role: 'student', fixture: true });
      await context.close();
    }
  } finally {
    await browser.close();
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'capture-manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), entries }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', captures: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
