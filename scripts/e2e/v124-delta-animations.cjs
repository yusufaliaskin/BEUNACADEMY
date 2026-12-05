#!/usr/bin/env node
'use strict';
/** V12.4 delta motion recordings for changed surfaces. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const FIXTURE = (process.env.QA_FIXTURE_ORIGIN || 'http://localhost:18083').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v124', 'animations');
const STATE = path.join(ROOT, '.qa-storage.json');
const entries = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function maskEmail(page, email) {
  await page.evaluate((value) => {
    const replace = () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const text = node.nodeValue ?? '';
        if (text.includes(value)) node.nodeValue = text.split(value).join('qa-user@masked.invalid');
        node = walker.nextNode();
      }
    };
    replace();
    if (window.__v124Mask) window.__v124Mask.disconnect();
    window.__v124Mask = new MutationObserver(replace);
    window.__v124Mask.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, email);
}

async function record(browser, meta, action) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: path.join(ROOT, 'video-temp'), size: { width: 390, height: 844 } },
    storageState: meta.storageState,
  });
  const page = await context.newPage();
  await action(page);
  await page.waitForTimeout(300);
  const video = page.video();
  const file = path.join(ROOT, 'clips', `${meta.id}.webm`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.close();
  if (video) await video.saveAs(file);
  entries.push({ ...meta, file });
  console.log('CLIP', path.basename(file));
  await context.close().catch(() => undefined);
}

async function main() {
  fs.mkdirSync(path.join(ROOT, 'clips'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'keyframes'), { recursive: true });
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  try {
    const setup = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await setup.newPage();
    page.setDefaultNavigationTimeout(120000);
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });
    await boot(page);
    await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1600);
    await page.getByRole('tab', { name: 'Açık', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(700);
    await setup.storageState({ path: STATE });
    await setup.close();

    await record(browser, { id: '01-settings-root-transition', screen: 'Settings root category transition', route: '/settings -> /settings/appearance', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE, source: 'real' }, async (p) => {
      await p.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(1600);
      await maskEmail(p, email);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'settings-root-start.png') });
      await p.locator('[data-testid="settings-appearance-row"]').click({ timeout: 8000, force: true }).catch(() => undefined);
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'settings-appearance-end.png') });
    });

    await record(browser, { id: '02-lesson-reading-sheet', screen: 'Lesson reader Aa sheet', route: '/lesson/lesson-beun-cybersec-m1-l1', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE, source: 'real' }, async (p) => {
      await p.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2200);
      await p.locator('[data-testid="lesson-reading-settings"]').click({ timeout: 8000, force: true }).catch(() => undefined);
      await p.waitForTimeout(650);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'reading-sheet-open.png') });
      await p.waitForTimeout(600);
      await p.keyboard.press('Escape').catch(() => undefined);
      await p.waitForTimeout(650);
    });

    await record(browser, { id: '03-home-completed-state', screen: 'Home completed learner state', route: '/home', role: 'student', theme: 'light', viewport: '390x844', storageState: STATE, source: 'real' }, async (p) => {
      await p.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(5200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'home-completed.png') });
      await p.getByText('Kursları Keşfet', { exact: true }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await p.waitForTimeout(900);
    });

    const fixtureState = path.join(ROOT, '.fixture-state.json');
    const fsetup = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fpage = await fsetup.newPage();
    fpage.setDefaultNavigationTimeout(120000);
    await fpage.goto(`${FIXTURE}/login`, { waitUntil: 'domcontentloaded' });
    await boot(fpage);
    const fi = fpage.locator('input');
    await fi.nth(0).fill(email);
    await fi.nth(1).fill(password);
    await fpage.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await fpage.waitForURL(/\/home/, { timeout: 45000 });
    await boot(fpage);
    await fsetup.storageState({ path: fixtureState });
    await fsetup.close();

    await record(browser, { id: '04-update-verification-fixture', screen: 'Update verification fixture', route: '/home?updateScenario=download', role: 'student', theme: 'light', viewport: '390x844', storageState: fixtureState, source: 'fixture' }, async (p) => {
      await p.goto(`${FIXTURE}/home?updateScenario=download`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2500);
      await p.getByRole('button', { name: /şimdi güncelle/i }).first().click({ timeout: 8000, force: true }).catch(() => undefined);
      await p.waitForTimeout(1400);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-download.png') });
      await p.waitForTimeout(1700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-verifying.png') });
      await p.waitForTimeout(1600);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-ready.png') });
    });
  } finally {
    await browser.close();
    for (const file of [STATE, path.join(ROOT, '.fixture-state.json')]) if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
  fs.writeFileSync(path.join(ROOT, 'animation-manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), clips: entries, nativeStatus: 'NOT_RUN_DEVICE' }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', clips: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
