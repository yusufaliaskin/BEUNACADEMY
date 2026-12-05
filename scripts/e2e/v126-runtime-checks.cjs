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
    async function measureLaunch(page, label) {
      const start = Date.now();
      console.log('LAUNCH', label, 'start');
      try {
      if (label === 'warm') await page.reload({ waitUntil: 'load', timeout: 60000 });
      else await page.goto(`${WEB}/`, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => document.body && document.body.innerText.trim().length > 20, undefined, { timeout: 30000 });
      } catch (error) {
        console.log('LAUNCH_FAIL', label, page.url(), JSON.stringify((await page.evaluate(() => document.body?.innerText?.slice(0, 120) ?? '').catch(() => ''))));
        throw error;
      }
      const contentAt = Date.now() - start;
      const intro = page.locator('[data-testid="brand-intro"]');
      const introPresentAtContentCheck = (await intro.count()) > 0;
      let introGoneAt = contentAt;
      if (introPresentAtContentCheck) {
        await intro.waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
        introGoneAt = Date.now() - start;
      }
      const paint = await page.evaluate(() => {
        const paints = performance.getEntriesByType('paint').map((entry) => ({ name: entry.name, startTime: Math.round(entry.startTime) }));
        const navigation = performance.getEntriesByType('navigation')[0];
        return { paints, domContentLoaded: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null };
      });
      return { label, contentAt, introGoneAt, introPresentAtContentCheck, ...paint };
    }

    const cold = [];
    for (let index = 0; index < 3; index += 1) {
      const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const guestPage = await guestContext.newPage();
      cold.push(await measureLaunch(guestPage, 'cold'));
      await guestContext.close();
    }
    const warmContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const warmPage = await warmContext.newPage();
    await warmPage.goto(`${WEB}/`, { waitUntil: 'load', timeout: 60000 });
    const warm = [];
    for (let index = 0; index < 3; index += 1) {
      warm.push(await measureLaunch(warmPage, 'warm'));
    }
    await warmContext.close();
    records.push({ screen: 'startup-cold-warm', cold, warm, note: 'Expo Web dev server; cold = new browser context, warm = same-context reload. Not Android performance.' });

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error.message || error).split('\n')[0]));
    const coverResponses = [];
    const coverStarted = new Map();
    page.on('request', (request) => {
      if (request.url().includes('/course-covers/')) coverStarted.set(request, Date.now());
    });
    page.on('response', (response) => {
      if (response.url().includes('/course-covers/')) {
        coverResponses.push({
          file: response.url().split('/').pop(),
          status: response.status(),
          bytes: Number(response.headers()['content-length'] ?? 0),
          ms: Date.now() - (coverStarted.get(response.request()) ?? Date.now()),
        });
      }
    });
    await login(page, email, password);
    const homeStart = Date.now();
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.getByText('Kategoriler').waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
    const homeReadyAt = Date.now() - homeStart;
    await page.waitForTimeout(4000);
    records.push({ screen: 'home-authenticated', homeReadyAt, coverResponses: coverResponses.map((item) => ({ ...item })), coverTotalBytes: coverResponses.reduce((sum, item) => sum + item.bytes, 0), pageErrors: [...pageErrors] });

    pageErrors.length = 0;
    await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.locator('[data-testid="explore-course-course-beun-linux-101"]').waitFor({ state: 'visible', timeout: 20000 });
    const onlineExploreCount = await page.locator('[data-testid^="explore-course-"]').count();
    await page.locator('[data-testid="explore-course-course-beun-linux-101"]').click();
    await page.locator('[data-testid="course-share-button"]').waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(400);
    const onlineCourseLoaded = (await page.locator('body').innerText()).includes('Linux ve Sistem Yönetimi');
    await page.goBack();
    await page.locator('[data-testid="explore-course-course-beun-linux-101"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-testid="tab-item-my-learning"]').click();
    await page.waitForTimeout(800);
    await page.getByText('Tamamlanan', { exact: true }).first().click().catch(() => undefined);
    await page.locator('[data-testid="my-learning-course-course-beun-linux-101"]').waitFor({ state: 'visible', timeout: 20000 });
    const onlineLearningCount = await page.locator('[data-testid^="my-learning-course-"]').count();

    await context.setOffline(true);
    await page.locator('[data-testid="tab-item-explore"]').click({ timeout: 10000 });
    await page.waitForTimeout(1200);
    const offlineExplore = await page.evaluate(() => ({
      cachedCourses: document.querySelectorAll('[data-testid^="explore-course-"]').length,
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="explore-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="explore-error-state"]')),
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-explore.png') });

    await page.locator('[data-testid="explore-course-course-beun-linux-101"]').click();
    await page.locator('[data-testid="course-detail-screen"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-testid="course-share-button"]').waitFor({ state: 'visible', timeout: 12000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    const offlineCourse = await page.evaluate(() => ({
      url: location.pathname,
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="course-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="course-error-state"]')),
      hasTitle: document.body.innerText.includes('Linux ve Sistem Yönetimi'),
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-course-detail.png') });

    await page.goBack();
    await page.locator('[data-testid="tab-item-my-learning"]').click({ timeout: 10000 });
    await page.waitForTimeout(900);
    const offlineLearning = await page.evaluate(() => ({
      cachedCourses: document.querySelectorAll('[data-testid^="my-learning-course-"]').length,
      hasOfflineBanner: Boolean(document.querySelector('[data-testid="my-learning-offline-banner"]')),
      hasErrorState: Boolean(document.querySelector('[data-testid="my-learning-error-state"]')),
    }));
    await page.screenshot({ path: path.join(OUT, 'offline-my-learning.png') });
    records.push({
      screen: 'offline-navigation',
      online: { exploreCount: onlineExploreCount, courseLoaded: onlineCourseLoaded, learningCount: onlineLearningCount },
      explore: offlineExplore,
      course: offlineCourse,
      myLearning: offlineLearning,
      pageErrors: [...pageErrors],
    });

    await context.setOffline(false);
    await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await boot(page);
    await page.locator('[data-testid^="explore-course-"]').first().waitFor({ state: 'visible', timeout: 20000 });
    const restoredCount = await page.locator('[data-testid^="explore-course-"]').count();
    records.push({ screen: 'online-restored', restoredExploreCount: restoredCount, pageErrors: [...pageErrors] });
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
