#!/usr/bin/env node
'use strict';
/** V13F real SPA cache measurement using the same in-memory React Query client. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const THEME_KEY = 'beun.theme.preference.v1';

const MASK = `(() => {
  const go = () => {
    const s = document.createElement('style');
    s.textContent = '[data-testid="profile-email"],[data-testid="settings-account-email"]{filter:blur(8px)!important} input[type="email"]{filter:blur(7px)!important}';
    document.head?.appendChild(s);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
})();`;

function classify(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.startsWith('/rest/v1/')) return null;
    const table = parsed.pathname.replace('/rest/v1/', '');
    const fingerprint = crypto.createHash('sha1').update(parsed.search).digest('hex').slice(0, 8);
    return `${table}#${fingerprint}`;
  } catch { return null; }
}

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

async function nav(page, route, selector) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForURL(new RegExp(route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), { timeout: 12000 });
  if (selector) await page.waitForSelector(selector, { timeout: 15000 });
  const skeleton = await page.evaluate(() => Boolean(document.querySelector('[data-testid$="loading-skeleton"]')));
  await page.waitForTimeout(450);
  return { skeleton };
}

async function tap(page, selector) {
  const clicked = await page.evaluate((value) => {
    const element = document.querySelector(value);
    if (!element) return false;
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  }, selector);
  if (!clicked) throw new Error(`MISSING ${selector}`);
}

async function scenario(page, name, steps) {
  const requests = [];
  const onRequest = (request) => {
    if (request.method() !== 'GET') return;
    const key = classify(request.url());
    if (key) requests.push(key);
  };
  page.on('request', onRequest);
  const start = Date.now();
  let skeletonSeen = false;
  const stepsRecord = [];
  try {
    for (let index = 0; index < steps.length; index += 1) {
      const stepStart = Date.now();
      console.log('STEP', name, index);
      const result = await steps[index]();
      if (result?.skeleton) skeletonSeen = true;
      stepsRecord.push({ label: result?.label || 'step', ms: Date.now() - stepStart, skeleton: Boolean(result?.skeleton) });
    }
  } catch (error) {
    stepsRecord.push({ label: 'ERROR', error: String(error.message || error).split('\n')[0] });
  }
  const actionMs = Date.now() - start;
  page.off('request', onRequest);
  const duplicates = requests.filter((key, index) => requests.indexOf(key) !== index);
  return {
    name,
    actionMs,
    timeToContentMs: actionMs,
    skeletonSeen,
    requests,
    uniqueRequests: [...new Set(requests)],
    duplicateRequests: [...new Set(duplicates)],
    duplicateCount: duplicates.length,
    steps: stepsRecord,
  };
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  await context.addInitScript({ content: MASK });
  await context.addInitScript(({ key }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, 'light'); }, { key: THEME_KEY });
  const page = await context.newPage();
  const scenarios = [];
  try {
    await login(page, email, password);
    await page.waitForTimeout(1800);
    console.log('LOGIN_DONE');

    scenarios.push(await scenario(page, 'home-profile-settings-home', [
      async () => ({ ...(await nav(page, '/profile', '[data-testid="profile-screen"]')), label: 'home->profile' }),
      async () => ({ ...(await nav(page, '/settings', '[data-testid="settings-screen"]')), label: 'profile->settings' }),
      async () => ({ ...(await nav(page, '/profile', '[data-testid="profile-screen"]')), label: 'settings->profile' }),
      async () => ({ ...(await nav(page, '/home', '[data-testid="home-enrolled-carousel"], [data-testid="home-guest-discovery"]')), label: 'profile->home' }),
    ]));

    scenarios.push(await scenario(page, 'explore-course-back-course', [
      async () => ({ ...(await nav(page, '/explore', '[data-testid^="explore-course-"]')), label: 'home->explore' }),
      async () => {
        const id = await page.locator('[data-testid^="explore-course-"]').first().getAttribute('data-testid');
        await tap(page, `[data-testid="${id}"]`);
        await page.waitForURL(/\/course\//, { timeout: 15000 });
        await page.waitForSelector('[data-testid="course-detail-screen"]', { timeout: 15000 });
        await page.waitForTimeout(500);
        return { label: 'explore->course', skeleton: false, id };
      },
      async () => ({ ...(await nav(page, '/explore', '[data-testid^="explore-course-"]')), label: 'course->back' }),
      async () => {
        const id = await page.locator('[data-testid^="explore-course-"]').first().getAttribute('data-testid');
        await tap(page, `[data-testid="${id}"]`);
        await page.waitForURL(/\/course\//, { timeout: 15000 });
        await page.waitForSelector('[data-testid="course-detail-screen"]', { timeout: 15000 });
        await page.waitForTimeout(500);
        return { label: 'explore->course-revisit', skeleton: false, id };
      },
    ]));

    scenarios.push(await scenario(page, 'lesson-1-lesson-2-lesson-1', [
      async () => ({
        ...(await nav(page, '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', '[data-testid="lesson-screen"]')),
        label: 'course->lesson-1',
      }),
      async () => {
        await tap(page, '[data-testid="lesson-next-btn"]');
        await page.waitForTimeout(1800);
        return { label: 'lesson-1->lesson-2', skeleton: false };
      },
      async () => {
        await tap(page, '[data-testid="lesson-prev-btn"]');
        await page.waitForTimeout(1800);
        return { label: 'lesson-2->lesson-1', skeleton: false };
      },
    ]));

    scenarios.push(await scenario(page, 'home-my-learning-home', [
      async () => ({ ...(await nav(page, '/my-learning', '[data-testid="tab-slot-my-learning"], [data-testid="my-learning-segment"]')), label: 'home->my-learning' }),
      async () => ({ ...(await nav(page, '/home', '[data-testid="home-enrolled-carousel"], [data-testid="home-guest-discovery"]')), label: 'my-learning->home' }),
    ]));

    scenarios.push(await scenario(page, 'logout-login-other-account', [
      async () => ({ ...(await nav(page, '/profile', '[data-testid="profile-screen"]')), label: 'home->profile' }),
      async () => {
        await page.evaluate(() => {
          const row = Array.from(document.querySelectorAll('*')).find((node) => node.childElementCount === 0 && node.textContent?.trim() === 'Çıkış Yap');
          row?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        await page.waitForURL(/\/login/, { timeout: 20000 });
        await boot(page);
        const inputs = page.locator('input');
        await inputs.nth(0).fill(adminEmail);
        await inputs.nth(1).fill(adminPassword);
        await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
        await page.waitForURL(/\/home/, { timeout: 60000 });
        await boot(page);
        await page.waitForTimeout(1500);
        return { label: 'logout->admin-home', skeleton: false };
      },
    ]));
  } finally {
    await context.close();
    await browser.close();
  }
  const privateReplay = (scenarios.find((item) => item.name === 'logout-login-other-account')?.requests ?? [])
    .filter((key) => /learner|profile-learning-summary/.test(key));
  fs.writeFileSync(path.join(OUT, 'cache-measurement.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082, headless Chromium, same SPA session, client-side router navigations',
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    scenarios,
    accountSwitchPrivateReplay: privateReplay,
    invalidationReasons: [
      'lesson start/complete invalidates account learner-courses so Home and My Learning refresh progress',
      'course like mutation invalidates liked-courses but keeps public aggregate counts separate',
      'preference mutations invalidate account preferences after save',
      'logout clears account-scoped query cache before the next account loads',
    ],
    note: 'Counts are real network GETs to /rest/v1 in one SPA session. No synthetic percentage is reported.',
  }, null, 2));
  console.log(JSON.stringify(scenarios.map(({ name, actionMs, requests, duplicateCount, skeletonSeen, steps }) => ({ name, actionMs, requests: requests.length, duplicateCount, skeletonSeen, steps })), null, 2));
  if (scenarios.some((item) => item.steps.some((step) => step.error))) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
