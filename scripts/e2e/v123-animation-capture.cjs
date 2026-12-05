#!/usr/bin/env node
'use strict';
/** V12.3 real Expo Web motion recordings and keyframes. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const FIXTURE_WEB = (process.env.QA_FIXTURE_ORIGIN || 'http://localhost:18083').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v123', '_animations');
const VIDEO_DIR = path.join(ROOT, 'video-temp');
const CLIPS = path.join(ROOT, 'clips');
const FRAMES = path.join(ROOT, 'keyframes');
const STATE = path.join(ROOT, '.qa-storage.json');
const FIXTURE_STATE = path.join(ROOT, '.qa-fixture-storage.json');
const THEME_KEY = 'beun.theme.preference.v1';
const entries = [];

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, email, password) {
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await bootGate(page);
}


async function maskEmailPersistent(page, email) {
  if (!email) return;
  await page.evaluate((value) => {
    const replace = () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const next = node.nodeValue ?? '';
        if (next.includes(value)) node.nodeValue = next.split(value).join('qa-user@masked.invalid');
        node = walker.nextNode();
      }
    };
    replace();
    if (window.__beunEmailMaskObserver) window.__beunEmailMaskObserver.disconnect();
    window.__beunEmailMaskObserver = new MutationObserver(replace);
    window.__beunEmailMaskObserver.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, email);
}

async function keyframe(page, name) {
  fs.mkdirSync(FRAMES, { recursive: true });
  await page.screenshot({ path: path.join(FRAMES, `${name}.png`) });
}

async function record(browser, meta, action, options = {}) {
  const { storageState, ...publicMeta } = meta;
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } },
    storageState: options.storageState ?? storageState,
  });
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: THEME_KEY, value: 'light' });
  const page = await context.newPage();
  const started = Date.now();
  try {
    await action(page);
    await page.waitForTimeout(300);
    const video = page.video();
    const file = path.join(CLIPS, `${meta.id}.webm`);
    fs.mkdirSync(CLIPS, { recursive: true });
    await page.close();
    if (video) await video.saveAs(file);
    entries.push({ ...publicMeta, file, durationMs: Date.now() - started, format: 'webm', source: publicMeta.source ?? 'real' });
    console.log('CLIP', path.basename(file), `${Date.now() - started}ms`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function main() {
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  fs.mkdirSync(CLIPS, { recursive: true });
  fs.mkdirSync(FRAMES, { recursive: true });
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');

  const browser = await chromium.launch({ headless: true });
  try {
    const setupContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const setupPage = await setupContext.newPage();
    await login(setupPage, email, password);
    await setupPage.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
    await bootGate(setupPage);
    await setupPage.waitForTimeout(1600);
    await setupPage.getByRole('tab', { name: 'Açık', exact: true }).first().click({ timeout: 15000 });
    await setupPage.waitForTimeout(800);
    await setupContext.storageState({ path: STATE });
    await setupContext.close();

    const fixtureSetupContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fixtureSetupPage = await fixtureSetupContext.newPage();
    fixtureSetupPage.setDefaultNavigationTimeout(120000);
    await fixtureSetupPage.goto(`${FIXTURE_WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await bootGate(fixtureSetupPage);
    const fixtureInputs = fixtureSetupPage.locator('input');
    await fixtureInputs.nth(0).fill(email);
    await fixtureInputs.nth(1).fill(password);
    await fixtureSetupPage.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await fixtureSetupPage.waitForURL(/\/home/, { timeout: 45000 });
    await bootGate(fixtureSetupPage);
    await fixtureSetupContext.storageState({ path: FIXTURE_STATE });
    await fixtureSetupContext.close();

    await record(browser, { id: '01-splash', screen: 'Splash', route: '/', role: 'guest', theme: 'light', viewport: '390x844' }, async (page) => {
      await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
      await keyframe(page, 'splash-early');
      await page.waitForTimeout(900);
      await keyframe(page, 'splash-mid');
      await page.waitForTimeout(1800);
    });

    await record(browser, { id: '03-floating-tab-bar', screen: 'Floating tab bar', route: '/home -> /explore -> /my-learning', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1200);
      await keyframe(page, 'tab-bar-start');
      await page.getByText('Keşfet', { exact: true }).last().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(700);
      await keyframe(page, 'tab-bar-mid');
      await page.getByText('Öğrenimim', { exact: true }).last().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(900);
      await keyframe(page, 'tab-bar-end');
    });

    await record(browser, { id: '04-filter-bottom-sheet', screen: 'Explore filter bottom sheet', route: '/explore', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1400);
      await page.locator('[data-testid="explore-filter-button"]').first().click({ timeout: 15000 });
      await page.waitForTimeout(300);
      await keyframe(page, 'filter-sheet-open-start');
      await page.waitForTimeout(500);
      await keyframe(page, 'filter-sheet-open-mid');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(700);
      await keyframe(page, 'filter-sheet-closed');
    });

    await record(browser, { id: '05-settings-navigation', screen: 'Settings navigation', route: '/settings -> /settings/language', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1500);
      await maskEmailPersistent(page, email);
      await page.locator('[data-testid="settings-language-row"]').first().click({ timeout: 8000, force: true }).catch(async () => {
        await page.goto(`${WEB}/settings/language`, { waitUntil: 'domcontentloaded' });
      });
      await page.waitForTimeout(1200);
      await keyframe(page, 'settings-nav-end');
    });

    await record(browser, { id: '06-switch-press-feedback', screen: 'Switch and press feedback', route: '/settings', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1600);
      await maskEmailPersistent(page, email);
      const highContrast = page.getByRole('switch', { name: 'Yüksek Kontrast', exact: true }).first();
      await highContrast.click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(350);
      await keyframe(page, 'switch-on');
      await page.waitForTimeout(600);
      await highContrast.click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(500);
      await keyframe(page, 'switch-off');
    });

    await record(browser, { id: '06b-liquid-glass', screen: 'Liquid Glass mode transition', route: '/settings', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1600);
      await maskEmailPersistent(page, email);
      await page.getByRole('tab', { name: 'Sade', exact: true }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(450);
      await keyframe(page, 'liquid-glass-flat');
      await page.waitForTimeout(500);
      await page.getByRole('tab', { name: 'Tam', exact: true }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(600);
      await keyframe(page, 'liquid-glass-full');
    });

    await record(browser, { id: '07-course-card-press', screen: 'Course card press', route: '/explore -> course detail', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1800);
      await keyframe(page, 'course-card-start');
      const card = page.getByText('Siber Güvenliğe Giriş', { exact: true }).first();
      await card.click({ timeout: 15000 }).catch(() => undefined);
      await page.locator('[data-testid="course-primary-cta"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      await keyframe(page, 'course-card-end');
    });

    await record(browser, { id: '08-quiz-transition', screen: 'Quiz transition', route: '/quiz/quiz-beun-cybersec-m1', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/quiz/quiz-beun-cybersec-m1`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1600);
      await keyframe(page, 'quiz-start');
      await page.locator('[data-testid="quiz-start-btn"]').first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(1400);
      await keyframe(page, 'quiz-question');
    });

    await record(browser, { id: '09-lesson-notes-sheet', screen: 'Lesson notes bottom sheet', route: '/lesson/lesson-beun-cybersec-m1-l1', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1800);
      await page.locator('[data-testid="lesson-notes-toggle"]').first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(350);
      await keyframe(page, 'notes-sheet-open');
      await page.waitForTimeout(600);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(650);
      await keyframe(page, 'notes-sheet-close');
    });

    await record(browser, { id: '10-content-report-modal', screen: 'Content report modal', route: '/lesson/lesson-beun-cybersec-m1-l1', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE }, async (page) => {
      await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1800);
      await page.locator('[data-testid="lesson-report-toggle"]').first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(900);
      await keyframe(page, 'content-report-modal');
    });

    await record(browser, { id: '11-update-popup-fixture', screen: 'Update popup (fixture)', route: '/home', role: 'student', theme: 'light', viewport: '390x844', storageState: FIXTURE_STATE, source: 'fixture' }, async (page) => {
      await page.goto(`${FIXTURE_WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await bootGate(page);
      await page.waitForTimeout(2600);
      await keyframe(page, 'update-popup-open');
      await page.getByRole('button', { name: /daha sonra/i }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await page.waitForTimeout(500);
      await keyframe(page, 'update-popup-dismissed');
    });

    const updateScenario = async (scenario, id) => {
      await record(browser, { id, screen: `Update ${scenario} (fixture)`, route: `/home?updateScenario=${scenario}`, role: 'student', theme: 'light', viewport: '390x844', storageState: FIXTURE_STATE, source: 'fixture' }, async (page) => {
        await page.goto(`${FIXTURE_WEB}/home?updateScenario=${scenario}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await bootGate(page);
        await page.waitForTimeout(2600);
        await page.getByRole('button', { name: /şimdi güncelle/i }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
        await page.waitForTimeout(350);
        await keyframe(page, `update-${scenario}-download-18`);
        await page.waitForTimeout(1150);
        await keyframe(page, `update-${scenario}-download-64`);
        await page.waitForTimeout(1500);
        await keyframe(page, `update-${scenario}-verifying`);
        await page.waitForTimeout(1600);
        await keyframe(page, `update-${scenario}-end`);
      });
    };
    await updateScenario('download', '12-update-download-verify');
    await updateScenario('error', '13-update-error');
  } finally {
    await browser.close();
    if (fs.existsSync(STATE)) fs.rmSync(STATE, { force: true });
    if (fs.existsSync(FIXTURE_STATE)) fs.rmSync(FIXTURE_STATE, { force: true });
  }

  fs.writeFileSync(path.join(ROOT, 'animation-manifest.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: { web: WEB, fixture: FIXTURE_WEB, viewport: '390x844', browser: 'Playwright Chromium' },
    clips: entries,
    nativeStatus: 'NOT_RUN_DEVICE',
  }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', clips: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
