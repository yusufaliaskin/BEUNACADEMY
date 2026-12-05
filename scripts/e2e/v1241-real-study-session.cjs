#!/usr/bin/env node
'use strict';
/** Records a real focused lesson session for the QA account, then captures statistics. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v1241', 'after');

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

(async () => {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript(() => localStorage.setItem('beun.theme.preference.v1', 'light'));
    const page = await context.newPage();
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });

    await page.goto(`${WEB}/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.locator('[data-testid="lesson-screen"]').waitFor({ state: 'visible', timeout: 30000 });
    console.log('READING_START', new Date().toISOString());
    await page.waitForTimeout(335000);
    console.log('READING_END', new Date().toISOString());

    await page.goto(`${WEB}/settings/stats`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.waitForTimeout(3500);
    const text = await page.locator('body').innerText();
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, 'statistics-real-light.png') });
    console.log(JSON.stringify({
      hasDailyGoal: text.includes('Günlük hedef'),
      hasChart: text.includes('Bu hafta gerçek çalışma'),
      emptyState: text.includes('Bu hafta için gerçek çalışma kaydı yok'),
      excerpt: text.slice(0, 700),
    }, null, 2));
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
