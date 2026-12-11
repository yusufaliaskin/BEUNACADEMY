#!/usr/bin/env node
'use strict';
/**
 * Active-learning offline evidence.
 * The admin QA account starts with zero enrollments. This script uses the real
 * enrollment flow to create one active enrollment, proves the populated active tab
 * survives offline from RAM cache, then cleanup is performed by SQL afterwards.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = 'http://localhost:18082';
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14f');
const checks = [];

function loadEnv(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const CARD = '[data-testid^="my-learning-course-"]:not([data-testid$="-like"]):not([data-testid$="-cover-image"]):not([data-testid$="-cover-image-fallback"])';

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail));
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function nav(page, route, waitMs = 1200) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForURL(new RegExp(route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), { timeout: 15000 });
  await page.waitForTimeout(waitMs);
}

async function main() {
  loadEnv('.env.qa.local');
  if (!process.env.BEUN_QA_ADMIN_EMAIL) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  context.setDefaultNavigationTimeout(120000);
  const page = await context.newPage();
  try {
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.locator('input').nth(0).fill(process.env.BEUN_QA_ADMIN_EMAIL);
    await page.locator('input').nth(1).fill(process.env.BEUN_QA_ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 60000 });
    await boot(page);

    await page.goto(`${WEB}/course/linux-sistem-yonetimi`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForSelector('[data-testid="course-detail-screen"]', { timeout: 20000 });
    await page.getByText(/Hakkında|Müfredat/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
    const cta = page.locator('[data-testid="course-primary-cta"]').first();
    await cta.scrollIntoViewIfNeeded();
    const ctaTextBefore = (await cta.innerText().catch(() => '')).slice(0, 60);
    await cta.click();
    await page.waitForTimeout(2600);
    const ctaTextAfter = (await cta.innerText().catch(() => '')).slice(0, 60);
    check('active-enrollment-created', ctaTextBefore.length > 0 && ctaTextAfter !== ctaTextBefore, { ctaTextBefore, ctaTextAfter });

    // Warm Home after the enrollment invalidation, exactly as a learner would visit Home.
    await nav(page, '/home', 2200);
    const onlineHomeRows = await page.locator('[data-testid^="home-enrolled-course-"]').count();
    check('home-active-carousel-online', onlineHomeRows > 0, { onlineHomeRows });

    await nav(page, '/my-learning', 1800);
    await page.waitForSelector('[data-testid="my-learning-segment"]', { timeout: 15000 });
    await page.getByRole('tab', { name: 'Devam Eden', exact: true }).first().click();
    await page.waitForTimeout(800);
    const onlineRows = await page.locator(CARD).count();
    await page.screenshot({ path: path.join(OUT, 'my-learning-active-online.png') });
    check('active-tab-populated-online', onlineRows > 0, { onlineRows });

    await context.setOffline(true);
    await page.waitForTimeout(900);
    await nav(page, '/my-learning', 1200);
    await page.getByRole('tab', { name: 'Devam Eden', exact: true }).first().click();
    await page.waitForTimeout(700);
    const offlineRows = await page.locator(CARD).count();
    const offlineError = await page.locator('[data-testid="my-learning-offline-state"]').count();
    await page.screenshot({ path: path.join(OUT, 'my-learning-active-offline.png') });
    check('active-tab-cached-offline', offlineRows > 0 && offlineError === 0, { offlineRows, offlineError });

    await nav(page, '/home', 1000);
    const homeRows = await page.locator('[data-testid^="home-enrolled-course-"]').count();
    await page.screenshot({ path: path.join(OUT, 'home-active-offline.png') });
    check('home-active-carousel-offline', homeRows > 0, { homeRows });

    await context.setOffline(false);
    await page.waitForTimeout(600);
    await nav(page, '/my-learning', 1800);
    await page.getByRole('tab', { name: 'Devam Eden', exact: true }).first().click();
    await page.waitForTimeout(1000);
    const recoveredRows = await page.locator(CARD).count();
    const recoveredError = await page.locator('[data-testid="my-learning-offline-state"]').count();
    await page.screenshot({ path: path.join(OUT, 'my-learning-active-recovered.png') });
    check('active-tab-recovered-online', recoveredRows > 0 && recoveredError === 0, { recoveredRows, recoveredError });
  } finally {
    await context.close();
    await browser.close();
  }
  const result = {
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(),
    platform: 'Expo Web RAM cache; native offline NOT_RUN_DEVICE',
    fixture: 'QA admin temporary enrollment via the real course CTA; removed by SQL after the run',
    checks,
    status: checks.every((c) => c.pass) ? 'PASS' : 'FAIL',
  };
  fs.writeFileSync(path.join(OUT, 'v14f-active-offline.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, checks: checks.length }, null, 2));
  if (result.status !== 'PASS') process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
