#!/usr/bin/env node
'use strict';
/** V12.6 startup, network-failure and payload measurements (Expo Web). */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v126');
const records = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const guestPage = await guestContext.newPage();
    const start = Date.now();
    await guestPage.goto(`${WEB}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const intro = guestPage.locator('[data-testid="brand-intro"]');
    await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
    const introVisibleAt = Date.now() - start;
    await intro.waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
    const introGoneAt = Date.now() - start;
    const guestPaint = await guestPage.evaluate(() => {
      const paints = performance.getEntriesByType('paint').map((entry) => ({ name: entry.name, startTime: Math.round(entry.startTime) }));
      const navigation = performance.getEntriesByType('navigation')[0];
      return { paints, domContentLoaded: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null };
    });
    records.push({ screen: 'guest-launch', introVisibleAt, introGoneAt, ...guestPaint });
    await guestContext.close();

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error.message || error).split('\n')[0]));
    const coverResponses = [];
    page.on('response', (response) => {
      if (response.url().includes('/course-covers/')) {
        coverResponses.push({ url: response.url().split('/').pop(), bytes: Number(response.headers()['content-length'] ?? 0) });
      }
    });
    await login(page, email, password);
    const homeStart = Date.now();
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.getByText('Kategoriler').waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
    const homeReadyAt = Date.now() - homeStart;
    await page.waitForTimeout(4000);
    records.push({ screen: 'home-authenticated', homeReadyAt, coverResponses, pageErrors: [...pageErrors] });

    pageErrors.length = 0;
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.waitForTimeout(4000);
    await context.setOffline(true);
    await page.locator('[data-testid="tab-item-explore"]').click({ timeout: 10000 });
    await page.waitForTimeout(6500);
    const offlineHome = await page.evaluate(() => ({
      exploreText: document.querySelector('[data-testid="tab-slot-explore"]')?.textContent?.slice(0, 200) ?? '',
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="explore-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="explore-error-state"]')),
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-explore.png') });

    const firstCourse = page.locator('[data-testid^="home-course-"]').first();
    await firstCourse.click({ timeout: 10000, force: true }).catch(() => undefined);
    await page.waitForTimeout(2600);
    const offlineCourse = await page.evaluate(() => ({
      url: location.pathname,
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="course-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="course-error-state"]')),
      textLength: document.body.innerText.trim().length,
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-course-detail.png') });

    await page.getByText('Öğrenimim', { exact: true }).first().click({ timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const offlineLearning = await page.evaluate(() => ({
      text: document.body.innerText.slice(0, 300),
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="my-learning-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="my-learning-error-state"]')),
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-my-learning.png') });
    records.push({
      screen: 'offline-navigation',
      explore: offlineHome,
      course: offlineCourse,
      myLearning: offlineLearning,
      pageErrors: [...pageErrors],
    });

    await context.setOffline(false);
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    records.push({ screen: 'online-restored', homeText: (await page.locator('body').innerText()).slice(0, 120) });
    await context.close();
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT, 'runtime-checks.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082',
    records,
  }, null, 2));
  console.log(JSON.stringify(records, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
