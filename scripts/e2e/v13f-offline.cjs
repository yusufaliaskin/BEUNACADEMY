#!/usr/bin/env node
'use strict';
/** V13F corrected offline evidence: populated cache, both My Learning tabs, support recovery. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f', 'offline');
const checks = [];

const MASK = `(() => {
  const go = () => {
    const s = document.createElement('style');
    s.textContent = '[data-testid="profile-email"],[data-testid="settings-account-email"]{filter:blur(8px)!important} input[type="email"]{filter:blur(7px)!important}';
    document.head?.appendChild(s);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go, { once: true }) : go();
})();`;

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail));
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

async function nav(page, route, waitMs = 900) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  await page.waitForURL(new RegExp(route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), { timeout: 12000 });
  await page.waitForTimeout(waitMs);
}

async function selectSegment(page, label) {
  await page.getByRole('tab', { name: label, exact: true }).first().evaluate((element) => element.click());
  await page.waitForTimeout(800);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  await context.addInitScript({ content: MASK });
  const page = await context.newPage();
  const content = {};
  try {
    await login(page, email, password);
    await page.waitForTimeout(1600);
    const text = () => page.locator('body').innerText();

    check('online-home-cached', /Öğrenmeye Devam Et|Kategoriler|Öne çıkan/.test(await text()), { route: page.url() });
    await nav(page, '/explore', 1600);
    const card = page.locator('[data-testid^="explore-course-"]').first();
    const cardId = await card.getAttribute('data-testid');
    await card.evaluate((element) => element.click());
    await page.waitForURL(/\/course\//, { timeout: 15000 });
    await page.waitForSelector('[data-testid="course-detail-screen"]', { timeout: 15000 });
    await page.getByText(/Hakkında|Müfredat/).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(900);
    const courseUrl = page.url();
    check('online-course-detail', /\/course\//.test(courseUrl), { courseUrl, cardId });

    await nav(page, '/notifications', 1400);
    const notificationsOnline = await text();
    check('online-notifications-empty-success', /Bildirim yok|Bildirimler/.test(notificationsOnline) && !/İnternet bağlantısı yok/.test(notificationsOnline), { length: notificationsOnline.length });
    await shot(page, 'notifications-empty-online');

    await nav(page, '/my-learning', 1800);
    await page.waitForSelector('[data-testid="my-learning-segment"]', { timeout: 15000 });
    await page.waitForTimeout(700);
    const inProgressOnline = await page.locator('[data-testid^="my-learning-course-"]:not([data-testid$="-like"]):not([data-testid$="-cover-image"]):not([data-testid$="-cover-image-fallback"])').count();
    await selectSegment(page, 'Tamamlanan');
    const completedOnline = await page.locator('[data-testid^="my-learning-course-"]:not([data-testid$="-like"]):not([data-testid$="-cover-image"]):not([data-testid$="-cover-image-fallback"])').count();
    content.online = { inProgressRows: inProgressOnline, completedRows: completedOnline };
    check('online-my-learning-populated', completedOnline > 0, content.online);
    await shot(page, 'my-learning-completed-online');
    await selectSegment(page, 'Devam Eden');
    await nav(page, '/home', 1000);

    await context.setOffline(true);
    await page.waitForTimeout(900);
    const offlineHome = await text();
    check('offline-home-cached', /Öğrenmeye Devam Et|Kategoriler/.test(offlineHome) && !/İnternet bağlantısı yok\. Bağlantı kurulduğunda içerikler yüklenecek\./.test(offlineHome), { textLength: offlineHome.length });
    await shot(page, 'home-cached-offline');

    await nav(page, '/explore', 1200);
    const offlineExplore = await text();
    check('offline-explore-cached', /Keşfet/.test(offlineExplore) && offlineExplore.length > 200, { textLength: offlineExplore.length });
    await shot(page, 'explore-cached-offline');

    await nav(page, courseUrl.replace(WEB, ''), 1400);
    const offlineCourse = await text();
    check('offline-course-detail-cached', offlineCourse.length > 200 && /Linux|Kurs|Ders/.test(offlineCourse), { textLength: offlineCourse.length });
    await shot(page, 'course-cached-offline');

    await nav(page, '/notifications', 1400);
    const notificationsOffline = await text();
    check('offline-notifications-cached-empty', /Bildirim yok/.test(notificationsOffline) && !/İnternet bağlantısı yok/.test(notificationsOffline), { length: notificationsOffline.length });
    await shot(page, 'notifications-cached-empty-offline');

    await nav(page, '/my-learning', 1600);
    const offlineState = await page.locator('[data-testid="my-learning-offline-state"]').count();
    const inProgressOfflineRows = await page.locator('[data-testid^="my-learning-course-"]:not([data-testid$="-like"]):not([data-testid$="-cover-image"]):not([data-testid$="-cover-image-fallback"])').count();
    await selectSegment(page, 'Tamamlanan');
    const completedTabRows = await page.locator('[data-testid^="my-learning-course-"]:not([data-testid$="-like"]):not([data-testid$="-cover-image"]):not([data-testid$="-cover-image-fallback"])').count();
    content.offline = { inProgressRows: inProgressOfflineRows, completedRows: completedTabRows, offlineError: offlineState };
    check('offline-my-learning-no-full-error', offlineState === 0 && completedTabRows > 0, content.offline);
    await shot(page, 'my-learning-completed-cached-offline');
    await selectSegment(page, 'Devam Eden');
    const inProgressOfflineState = await page.locator('[data-testid="my-learning-offline-state"]').count();
    check('offline-in-progress-tab-empty-not-error', inProgressOfflineState === 0, { offlineError: inProgressOfflineState });
    await shot(page, 'my-learning-in-progress-cached-offline');

    await nav(page, '/settings/support', 2200);
    const cachelessText = await text();
    check('cacheless-support-connection-error', /İnternet|bağlantı|yüklenemedi/i.test(cachelessText), { text: cachelessText.slice(0, 180), length: cachelessText.length });
    await shot(page, 'support-cacheless-offline');

    await context.setOffline(false);
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForSelector('[data-testid="support-screen"]', { timeout: 20000 });
    await page.waitForTimeout(1800);
    const recovered = await text();
    const recoveredOfflineState = await page.locator('[data-testid="support-offline-state"]').count();
    check('support-online-recovered', /Destek Talepleri/.test(recovered) && recoveredOfflineState === 0 && !/İnternet bağlantısı yok/.test(recovered), { route: page.url(), length: recovered.length });
    await shot(page, 'support-online-recovered');
  } finally {
    await context.close();
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'offline-results.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks,
    content,
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
    note: 'Same SPA React Query RAM cache only; no persistent download or SQLite was added. My Learning tabs were warmed separately.',
  }, null, 2));
  console.log(JSON.stringify({ status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL', checks: checks.length, content }, null, 2));
  if (checks.some((item) => !item.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
