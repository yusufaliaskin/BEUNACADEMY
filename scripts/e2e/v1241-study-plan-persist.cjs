#!/usr/bin/env node
'use strict';
/** V12.4.1 live study-plan persistence + locale check (test account only). */
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const PLAN = [[1, 15], [2, 30], [3, 45], [4, 60], [5, 90], [6, 15], [7, 30]];
const failures = [];

function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });

    await page.goto(`${WEB}/settings/study-plan`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(2200);

    for (const [day, minutes] of PLAN) {
      await page.locator(`[data-testid="study-plan-day-${day}"]`).click();
      await page.waitForTimeout(350);
      await page.getByText(`${minutes} dk`, { exact: true }).first().click();
      await page.waitForTimeout(450);
    }
    await page.waitForTimeout(1200);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(2600);
    const labels = await Promise.all(PLAN.map(([day]) => page.locator(`[data-testid="study-plan-day-${day}"]`).innerText()));
    const persisted = PLAN.every(([day, minutes], index) => labels[index].includes(`${minutes} dk`));
    check('all seven weekday targets persist across reload', persisted, labels.join(' | '));

    await page.goto(`${WEB}/settings/language`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1200);
    await page.getByText('English', { exact: true }).first().click();
    await page.waitForTimeout(900);
    await page.goto(`${WEB}/settings/study-plan`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(2200);
    const english = await page.locator('body').innerText();
    check('English view uses locale-aware weekday labels', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].every((day) => english.includes(day)) && !/Pzt\.|Çar\.|Cmt\./.test(english));

    await page.goto(`${WEB}/settings/language`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1200);
    await page.getByText('Türkçe', { exact: true }).first().click();
    await page.waitForTimeout(900);
    await context.close();
  } finally {
    await browser.close();
  }
  if (failures.length) process.exit(1);
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
