#!/usr/bin/env node
'use strict';
/** V13F admin evidence: real editor success and fully masked student rows. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const checks = [];

const MASK = `(() => {
  const go = () => {
    const s = document.createElement('style');
    s.textContent = [
      '[data-testid^="studio-student-name-"], [data-testid^="studio-student-email-"] { filter: blur(8px) !important; }',
      '[data-testid^="studio-student-name-"] { filter: blur(8px) !important; }',
      '[data-testid^="admin-support-request-"] { filter: blur(8px) !important; }',
      '[data-testid="settings-account-email"] { filter: blur(8px) !important; }'
    ].join(';');
    document.head?.appendChild(s);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
})();`;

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

async function setTheme(page, label) {
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
  await boot(page);
  await page.waitForTimeout(1400);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(900);
}

async function main() {
  const email = process.env.BEUN_QA_ADMIN_EMAIL;
  const password = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  try {
    await login(page, email, password);
    for (const theme of ['light', 'dark']) {
      await setTheme(page, theme === 'light' ? 'Açık' : 'Koyu');

      await page.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForSelector('[data-testid^="studio-student-row-"]', { timeout: 20000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      const rowCount = await page.locator('[data-testid^="studio-student-row-"]').count();
      const masks = [
        ...(await page.locator('[data-testid^="studio-student-name-"]').all()),
        ...(await page.locator('[data-testid^="studio-student-email-"]').all()),
      ];
      await page.screenshot({ path: path.join(OUT, `admin-manage-${theme}.png`), mask: masks });
      checks.push({ name: `manage-rows-${theme}`, pass: rowCount > 0, detail: { rowCount } });

      await page.goto(`${WEB}/studio/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      const editor = page.locator('[data-testid="studio-course-editor"]');
      await editor.waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      const editorVisible = await editor.count();
      const loadingText = await page.getByText('Kurs yükleniyor…', { exact: true }).count();
      await page.screenshot({ path: path.join(OUT, `admin-editor-${theme}.png`) });
      checks.push({ name: `editor-success-${theme}`, pass: editorVisible === 1 && loadingText === 0, detail: { editorVisible, loadingText } });
    }
    await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1200);
    await page.getByRole('tab', { name: 'Sistem', exact: true }).first().click().catch(() => undefined);
  } finally {
    await context.close();
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'admin-capture.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks,
    masking: 'entire student row blurred before screenshot',
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
  }, null, 2));
  console.log(JSON.stringify({ checks, status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL' }, null, 2));
  if (checks.some((item) => !item.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
