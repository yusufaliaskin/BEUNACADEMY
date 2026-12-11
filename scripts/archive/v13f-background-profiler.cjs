#!/usr/bin/env node
'use strict';
/** V13F Web-only JS lifecycle/background measurement. Never reported as Android CPU/GPU. */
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

async function nav(page, route) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForTimeout(1600);
}

async function snapshot(session, page, label) {
  const metrics = await session.send('Performance.getMetrics');
  const map = Object.fromEntries(metrics.metrics.map((item) => [item.name, item.value]));
  const dom = await page.evaluate(() => ({
    nodes: document.querySelectorAll('*').length,
    skeletons: document.querySelectorAll('[data-testid$="loading-skeleton"]').length,
    images: document.images.length,
    hidden: document.visibilityState,
  }));
  return {
    label,
    jsHeapUsedBytes: Math.round(map.JSHeapUsedSize || 0),
    jsHeapTotalBytes: Math.round(map.JSHeapTotalSize || 0),
    documents: map.Documents,
    nodes: dom.nodes,
    skeletonNodes: dom.skeletons,
    images: dom.images,
    visibility: dom.hidden,
    timestamp: new Date().toISOString(),
  };
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Performance.enable');
  const samples = [];
  try {
    await login(page, email, password);
    await page.waitForTimeout(2500);
    samples.push(await snapshot(session, page, 'home-settled'));
    await nav(page, '/explore');
    samples.push(await snapshot(session, page, 'explore'));
    await nav(page, '/course/course-beun-linux-101');
    samples.push(await snapshot(session, page, 'course-detail'));
    await nav(page, '/home');
    samples.push(await snapshot(session, page, 'home-revisit'));

    // Installed Chromium lacks Emulation.setPageVisibilityOverride; simulate the
    // browser visibilitychange contract and record it honestly instead of claiming
    // a visible page is backgrounded.
    const visibilityMethod = 'web visibilitychange simulation (CDP override unsupported in bundled Chromium)';
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(2500);
    const hiddenSample = await snapshot(session, page, 'page-backgrounded');
    hiddenSample.visibilityMethod = visibilityMethod;
    samples.push(hiddenSample);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(900);
    samples.push(await snapshot(session, page, 'page-foregrounded'));

    await nav(page, '/profile');
    await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('*')).find((node) => node.childElementCount === 0 && node.textContent?.trim() === 'Çıkış Yap');
      row?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await page.waitForTimeout(1600);
    samples.push(await snapshot(session, page, 'after-logout'));
  } finally {
    await context.close();
    await browser.close();
  }
  const leaks = samples.filter((sample, index) => index > 0 && sample.jsHeapUsedBytes > samples[index - 1].jsHeapUsedBytes * 1.6);
  const backgroundSample = samples.find((sample) => sample.label === 'page-backgrounded');
  fs.writeFileSync(path.join(OUT, 'background-profiler.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082 / headless Chromium. Web JavaScript heap only.',
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    samples,
    possibleLeakTransitions: leaks.map((sample) => sample.label),
    backgroundVisibility: backgroundSample?.visibility,
    visibilityMethod: backgroundSample?.visibilityMethod || null,
    lifecycleAudit: [
      'Skeleton: one module-level driver; stops on zero subscribers, AppState background, screen active prop and Reduce Motion.',
      'Study session timer: interval and AppState listener are cleaned on unmount/background.',
      'Video position: AppState listener registered and removed; playback pauses on background.',
      'Lesson video player: subscriptions removed in effect cleanup.',
      'React Query: account-scoped keys, logout clears the query cache; no private cache is persisted to disk.',
      'Screen blur/unmount: screens stop loading skeleton work when data settles; no per-skeleton timers exist.',
    ],
    nativeMeasurements: 'NOT_RUN_DEVICE',
    note: 'No Android CPU/GPU/FPS claim is made from Expo Web values.',
  }, null, 2));
  console.log(JSON.stringify({ samples: samples.length, possibleLeaks: leaks.length }, null, 2));
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
