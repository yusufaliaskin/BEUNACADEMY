#!/usr/bin/env node
'use strict';
/**
 * V11.1 visual review harness (real Expo Web + hosted Supabase).
 * Captures every reachable route in light/dark at 390x844 plus responsive key
 * screens, interactive states and short animation clips.
 *
 * Run: PW_PATH=<playwright> BEUN_QA_EMAIL=... BEUN_QA_PASSWORD=... node scripts/e2e/v111-visual.cjs
 * Credentials are supplied ad hoc and never written to disk.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review');
const EMAIL = process.env.BEUN_QA_EMAIL || '';
const PASSWORD = process.env.BEUN_QA_PASSWORD || '';

const ROUTES = [
  ['00-onboarding', '/onboarding'],
  ['01-login', '/login'],
  ['02-register', '/register'],
  ['03-reset-password', '/reset-password'],
  ['04-verify-email', '/verify-email'],
  ['05-home', '/home'],
  ['06-explore', '/explore'],
  ['07-search', '/search'],
  ['08-categories', '/categories'],
  ['09-category', '/category/python-programlama'],
  ['10-course-detail', '/course/python-temelleri'],
  ['11-course-preview', '/course-preview/python-temelleri'],
  ['12-course-authenticated', '/course/course-beun-python-101'],
  ['13-curriculum', '/course/course-beun-python-101/curriculum'],
  ['14-course-projects', '/course/course-beun-python-101/projects'],
  ['15-course-completed', '/course/course-beun-python-101/completed'],
  ['16-lesson', '/lesson/lesson-beun-python-m1-l1?courseId=course-beun-python-101'],
  ['17-quiz', '/quiz/quiz-beun-python-m1'],
  ['18-quiz-practice', '/quiz/quiz-beun-python-m1/practice'],
  ['19-quiz-result', '/quiz/quiz-beun-python-m1/result'],
  ['20-quiz-history', '/quiz-history'],
  ['21-learning-paths', '/learning-paths'],
  ['22-learning-path-detail', '/learning-paths/python-yolu'],
  ['23-projects', '/projects'],
  ['24-project-detail', '/projects/hesap-makinesi'],
  ['25-final', '/final/course-beun-python-101'],
  ['26-my-learning', '/my-learning'],
  ['27-saved', '/saved'],
  ['28-notifications', '/notifications'],
  ['29-profile', '/profile'],
  ['30-profile-edit', '/profile/edit'],
  ['31-settings', '/settings'],
  ['32-settings-about', '/settings/about'],
  ['33-settings-language', '/settings/language'],
  ['34-settings-legal', '/settings/legal'],
  ['35-settings-password', '/settings/password'],
  ['36-studio', '/studio'],
  ['37-studio-manage', '/studio/manage'],
  ['38-session-expired', '/session-expired'],
  ['39-dev-gallery', '/dev/gallery'],
  ['40-dev-glass', '/dev/glass-lab'],
  ['41-quiz-history-detail', '/quiz-history/smoke-attempt'],
  ['42-studio-course', '/studio/course-beun-python-101'],
  ['43-not-found', '/bilinmeyen-sayfa'],
  ['44-callback', '/callback'],
  ['45-index', '/'],
];

const GUEST_ROUTES = new Set(['00-onboarding', '01-login', '02-register', '03-reset-password', '04-verify-email', '43-not-found', '44-callback', '45-index']);
const EXTRA_ROUTES = new Set(['41-quiz-history-detail', '42-studio-course', '43-not-found', '44-callback', '45-index']);
const THEME_KEY = 'beun.theme.preference.v1';

function ensureDirs() {
  for (const dir of ['00-index', '01-before', '02-final-light', '03-final-dark', '04-responsive', '05-interactive-states', '06-animations', '07-admin-studio', '08-delivery']) {
    fs.mkdirSync(path.join(ROOT, dir), { recursive: true });
  }
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  // The overlay mounts late on cold load, so a single absent check races it.
  await page.waitForTimeout(350);
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
  for (let i = 0; i < 60; i += 1) {
    if ((await intro.count().catch(() => 0)) === 0) {
      await page.waitForTimeout(180);
      if ((await intro.count().catch(() => 0)) === 0) return;
    }
    await page.waitForTimeout(100);
  }
}

async function setTheme(page, theme) {
  // The authenticated profile preference overrides localStorage, so switch through
  // the real Settings control (Koyu/Açık) and let the bridge persist it.
  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.waitForTimeout(1200);
  const label = theme === 'dark' ? 'Koyu' : 'Açık';
  const tab = page.getByRole('tab', { name: label }).first();
  if (await tab.count()) {
    await tab.click();
  } else {
    const fallback = page.getByText(label, { exact: true }).last();
    if (await fallback.count()) await fallback.click();
  }
  await page.waitForTimeout(1800);
}

async function login(page) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.getByLabel('E-posta', { exact: true }).first().waitFor({ timeout: 45000 });
  await page.getByLabel('E-posta', { exact: true }).first().fill(EMAIL);
  await page.getByLabel('Parola', { exact: true }).first().fill(PASSWORD);
  await page.getByRole('button', { name: 'Giriş Yap' }).first().click();
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
  await bootGate(page);
}

async function settle(page) {
  const start = Date.now();
  let last = '';
  let stable = 0;
  while (Date.now() - start < 9000) {
    await page.waitForTimeout(400);
    const text = await page.locator('body').innerText().catch(() => '');
    if (text === last) {
      stable += 1;
      if (stable >= 2 && Date.now() - start >= 1600) return;
    } else {
      stable = 0;
      last = text;
    }
  }
}

async function capture(page, name, dir, results, theme) {
  await page.goto(`${WEB}${ROUTES.find((r) => r[0] === name)[1]}`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await settle(page);
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  const text = await page.locator('body').innerText().catch(() => '');
  const unmatched = /Bu sayfa bulunamadı|Unmatched Route/i.test(text);
  const file = `${theme}-${name}.png`;
  await page.screenshot({ path: path.join(ROOT, dir, file), fullPage: false });
  results.push({ name, route: ROUTES.find((r) => r[0] === name)[1], theme, overflow, unmatched, file: `${dir}/${file}`, text: text.slice(0, 140) });
  console.log(`${unmatched ? 'FAIL' : 'PASS'} ${theme} ${name} overflow=${overflow}`);
}

(async () => {
  if (!EMAIL || !PASSWORD) {
    console.error('BEUN_QA_EMAIL and BEUN_QA_PASSWORD are required (ad hoc, never persisted).');
    process.exit(2);
  }
  ensureDirs();
  const results = [];
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const statesOnly = process.env.V111_ONLY === 'states';
  const extraOnly = process.env.V111_ONLY === 'extra';

  // Guest routes, light + dark.
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestPage = await guest.newPage();
  const guestErrors = [];
  guestPage.on('console', (m) => m.type() === 'error' && guestErrors.push(m.text()));
  guestPage.on('pageerror', (e) => guestErrors.push(e.message));
  for (const theme of (statesOnly || extraOnly ? [] : ['light', 'dark'])) {
    await guestPage.goto(`${WEB}/onboarding`, { waitUntil: 'domcontentloaded' });
    await guestPage.evaluate(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, theme]);
    for (const [name] of ROUTES.filter((r) => GUEST_ROUTES.has(r[0]))) {
      await capture(guestPage, name, theme === 'light' ? '02-final-light' : '03-final-dark', results, theme);
    }
  }

  // Authenticated routes.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const appErrors = [];
  page.on('console', (m) => m.type() === 'error' && appErrors.push(m.text()));
  page.on('pageerror', (e) => appErrors.push(e.message));
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(([k]) => localStorage.setItem(k, 'light'), [THEME_KEY]);
  await bootGate(page);
  await login(page);
  await setTheme(page, 'light');

  if (extraOnly) {
    for (const [name] of ROUTES.filter((r) => EXTRA_ROUTES.has(r[0]))) {
      await capture(page, name, '02-final-light', results, 'light');
    }
    await setTheme(page, 'dark');
    for (const [name] of ROUTES.filter((r) => EXTRA_ROUTES.has(r[0]))) {
      await capture(page, name, '03-final-dark', results, 'dark');
    }
    await setTheme(page, 'light');
  } else if (!statesOnly) {
    for (const [name] of ROUTES.filter((r) => !GUEST_ROUTES.has(r[0]))) {
      await capture(page, name, '02-final-light', results, 'light');
    }
    await setTheme(page, 'dark');
    for (const [name] of ROUTES.filter((r) => !GUEST_ROUTES.has(r[0]))) {
      await capture(page, name, '03-final-dark', results, 'dark');
    }
    await setTheme(page, 'light');
  }

  // Responsive snapshots (light).
  for (const width of (statesOnly ? [] : [320, 360, 412, 768])) {
    await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
    for (const name of ['05-home', '06-explore', '10-course-detail', '16-lesson', '17-quiz', '29-profile', '31-settings', '36-studio']) {
      await capture(page, name, '04-responsive', results, `w${width}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // Interactive states.
  const shots = [
    ['tab-explore', async () => { await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(800); await page.getByText('Keşfet', { exact: true }).last().click(); await page.waitForTimeout(900); }],
    ['filter-sheet', async () => { await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(800); const filter = page.getByRole('button', { name: /Filtre/i }).first(); if (await filter.count()) { await filter.click(); await page.waitForTimeout(700); } }],
    ['search-focus', async () => { await page.goto(`${WEB}/search`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(700); const input = page.getByPlaceholder(/Ara/i).first(); if (await input.count()) { await input.click(); await page.waitForTimeout(500); } }],
    ['settings-controls', async () => { await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(900); }],
    ['profile-menu', async () => { await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(900); }],
    ['delete-dialog', async () => { await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' }); await bootGate(page); await page.waitForTimeout(900); const del = page.getByText('Hesabı Sil', { exact: true }).first(); if (await del.count()) { await del.click(); await page.waitForTimeout(700); } }],
  ];
  for (const [name, act] of shots) {
    try {
      await act();
      await page.screenshot({ path: path.join(ROOT, '05-interactive-states', `${name}.png`) });
      results.push({ name: `state-${name}`, theme: 'light', file: `05-interactive-states/${name}.png` });
      console.log(`PASS state ${name}`);
    } catch (error) {
      results.push({ name: `state-${name}`, theme: 'light', error: String(error).split('\n')[0] });
      console.log(`FAIL state ${name}: ${String(error).split('\n')[0]}`);
    }
  }

  // Animation clips.
  for (const [name, url] of [
    ['brand-intro-onboarding', '/onboarding'],
    ['bottom-sheet-explore', '/explore'],
    ['tab-switch-home', '/home'],
    ['delete-dialog-settings', '/settings'],
    ['theme-toggle-settings', '/settings'],
    ['filter-sheet-explore', '/explore'],
  ]) {
    const videoCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: path.join(ROOT, '06-animations'), size: { width: 390, height: 844 } } });
    const videoPage = await videoCtx.newPage();
    await videoPage.goto(`${WEB}${url}`, { waitUntil: 'domcontentloaded' });
    await bootGate(videoPage);
    if (url === '/settings') {
      await login(videoPage);
      await videoPage.goto(`${WEB}${url}`, { waitUntil: 'domcontentloaded' });
      await bootGate(videoPage);
      await videoPage.waitForTimeout(1500);
      console.log('anim settings path=' + new URL(videoPage.url()).pathname);
    }
    const kf = path.join(ROOT, '06-animations', 'keyframes');
    fs.mkdirSync(kf, { recursive: true });
    const snap = async (tag) => {
      await videoPage.screenshot({ path: path.join(kf, `${name}-${tag}.png`) }).catch(() => {});
    };
    await snap('start');
    if (name === 'bottom-sheet-explore' || name === 'filter-sheet-explore') {
      const filter = videoPage.getByRole('button', { name: /Filtre/i }).first();
      if (await filter.count()) { await videoPage.waitForTimeout(500); await filter.click(); await videoPage.waitForTimeout(250); await snap('mid'); await videoPage.waitForTimeout(950); await snap('end'); await videoPage.keyboard.press('Escape').catch(() => {}); }
    } else if (name === 'delete-dialog-settings') {
      const del = videoPage.getByText('Hesabı Sil', { exact: true }).first();
      await del.waitFor({ timeout: 10000 }).catch(() => {});
      await videoPage.waitForTimeout(400);
      console.log('anim delete count=' + (await del.count()));
      if (await del.count()) { await del.scrollIntoViewIfNeeded().catch(() => {}); await del.click({ timeout: 10000 }).catch(() => {}); await videoPage.waitForTimeout(250); await snap('mid'); await videoPage.waitForTimeout(950); await snap('end'); }
    } else if (name === 'theme-toggle-settings') {
      const dark = videoPage.getByRole('tab', { name: 'Koyu' }).first();
      await dark.waitFor({ timeout: 10000 }).catch(() => {});
      await videoPage.waitForTimeout(400);
      if (await dark.count()) { await dark.click().catch(() => {}); await videoPage.waitForTimeout(350); await snap('mid'); await videoPage.waitForTimeout(1050); await snap('end'); }
    } else if (name === 'tab-switch-home') {
      await videoPage.waitForTimeout(600);
      const explore = videoPage.getByText('Keşfet', { exact: true }).last();
      if (await explore.count()) { await explore.click(); await videoPage.waitForTimeout(200); await snap('mid'); await videoPage.waitForTimeout(1000); await snap('end'); }
    } else {
      await videoPage.waitForTimeout(1200); await snap('mid'); await videoPage.waitForTimeout(1800); await snap('end');
    }
    const video = videoPage.video();
    await videoCtx.close();
    if (video) {
      const saved = await video.path();
      const target = path.join(ROOT, '06-animations', `${name}.webm`);
      fs.copyFileSync(saved, target);
      console.log(`PASS animation ${name}`);
    }
  }

  const rawPath = path.join(ROOT, '00-index', 'raw-results.json');
  let raw = { results: [], guestErrors: [], appErrors: [] };
  if (statesOnly || extraOnly) {
    try { raw = JSON.parse(fs.readFileSync(rawPath, 'utf8')); } catch {}
    const names = new Set(results.map((r) => r.name));
    raw.results = [
      ...raw.results.filter((r) => (statesOnly ? !String(r.name).startsWith('state-') : !names.has(r.name))),
      ...results,
    ];
    raw.appErrors = appErrors;
  } else {
    raw = { results, guestErrors, appErrors };
  }
  fs.writeFileSync(rawPath, JSON.stringify(raw, null, 2));
  await browser.close();
  const failures = results.filter((r) => r.unmatched || (r.overflow ?? 0) > 0);
  console.log(`SUMMARY ${results.length - failures.length}/${results.length} PASS; console errors guest=${guestErrors.length} app=${appErrors.length}`);
  process.exit(failures.length ? 3 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(4);
});
