#!/usr/bin/env node
'use strict';
/** V12.4.1 changed-motion capture with masking installed before recording. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const FIXTURE = (process.env.QA_FIXTURE_ORIGIN || 'http://localhost:18083').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v1241', 'animations');
const PROJECT = path.join(__dirname, '..', '..');
const entries = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

/** Installed before navigation, so every painted frame masks account identifiers. */
async function maskFromFirstFrame(context) {
  await context.addInitScript(() => {
    const install = () => {
      const style = document.createElement('style');
      style.textContent = [
        '[data-testid="settings-account-email"] { filter: blur(7px) !important; }',
        '[data-testid="studio-student-email"] { filter: blur(7px) !important; }',
      ].join('\n');
      document.head?.appendChild(style);
    };
    if (document.head) install();
    else document.addEventListener('DOMContentLoaded', install, { once: true });
  });
}

async function record(browser, meta, action) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: path.join(ROOT, '.video-temp'), size: { width: 390, height: 844 } },
    ...(meta.storageState ? { storageState: meta.storageState } : {}),
  });
  await maskFromFirstFrame(context);
  const page = await context.newPage();
  await action(page);
  await page.waitForTimeout(300);
  const video = page.video();
  const file = path.join(ROOT, 'clips', `${meta.id}.webm`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.close();
  if (video) await video.saveAs(file);
  entries.push({
    ...meta,
    storageState: undefined,
    file: path.relative(PROJECT, file).replace(/\\/g, '/'),
    keyframes: meta.keyframes.map((item) => path.relative(PROJECT, item).replace(/\\/g, '/')),
  });
  delete entries[entries.length - 1].storageState;
  console.log('CLIP', path.basename(file));
  await context.close().catch(() => undefined);
}

async function main() {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.rmSync(path.join(ROOT, 'clips'), { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, 'keyframes'), { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, 'animation-manifest.json'), { force: true });
  fs.mkdirSync(path.join(ROOT, 'clips'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'keyframes'), { recursive: true });
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');

  const browser = await chromium.launch({ headless: true });
  const storagePath = path.join(ROOT, '.qa-storage.json');
  const fixtureStoragePath = path.join(ROOT, '.qa-fixture-storage.json');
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
    await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(1200);
    await page.getByRole('tab', { name: 'Açık', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(800);
    await setup.storageState({ path: storagePath });
    await setup.close();

    await record(browser, {
      id: '01-settings-root-transition',
      screen: 'Settings root category transition',
      route: '/settings -> /settings/appearance',
      role: 'student',
      theme: 'light',
      viewport: '390x844',
      source: 'real',
      keyframes: [path.join(ROOT, 'keyframes', 'settings-root-start.png'), path.join(ROOT, 'keyframes', 'settings-appearance-end.png')],
      storageState: storagePath,
    }, async (p) => {
      await p.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(1600);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'settings-root-start.png') });
      await p.locator('[data-testid="settings-appearance-row"]').click({ timeout: 8000 });
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'settings-appearance-end.png') });
    });

    await record(browser, {
      id: '02-home-cover-fade',
      screen: 'Home course cover fade (fallback to real image)',
      route: '/home',
      role: 'student',
      theme: 'light',
      viewport: '390x844',
      source: 'real',
      keyframes: [path.join(ROOT, 'keyframes', 'home-cover-loading.png'), path.join(ROOT, 'keyframes', 'home-cover-loaded.png')],
      storageState: storagePath,
    }, async (p) => {
      await p.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'home-cover-loading.png') });
      await p.waitForFunction(() => {
        const image = document.querySelector('[data-testid^="home-course-"][data-testid$="-cover-image"]');
        return Boolean(image && getComputedStyle(image).opacity === '1');
      }, undefined, { timeout: 60000 });
      await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'home-cover-loaded.png') });
    });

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
    await fsetup.storageState({ path: fixtureStoragePath });
    await fsetup.close();

    await record(browser, {
      id: '03-update-verification-fixture',
      screen: 'Update verification fixture (visible TEST label)',
      route: '/home?updateScenario=download',
      role: 'student',
      theme: 'dark',
      viewport: '390x844',
      source: 'fixture',
      keyframes: [path.join(ROOT, 'keyframes', 'update-download-test-label.png'), path.join(ROOT, 'keyframes', 'update-verifying-test-label.png'), path.join(ROOT, 'keyframes', 'update-ready-test-label.png')],
      storageState: fixtureStoragePath,
    }, async (p) => {
      await p.goto(`${FIXTURE}/home?updateScenario=download`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.locator('[data-testid="update-modal"]').waitFor({ state: 'visible', timeout: 20000 });
      await p.waitForTimeout(900);
      await p.locator('[data-testid="update-modal"]').getByText('Şimdi Güncelle', { exact: true }).click({ timeout: 15000 });
      await p.getByText('Güncelleme indiriliyor', { exact: true }).waitFor({ state: 'visible', timeout: 8000 });
      if (await p.locator('[data-testid="update-fixture-label"]').count() !== 1) throw new Error('FIXTURE_LABEL_MISSING_DOWNLOAD');
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-download-test-label.png') });
      await p.getByText('Güncelleme doğrulanıyor', { exact: true }).waitFor({ state: 'visible', timeout: 12000 });
      if (await p.locator('[data-testid="update-fixture-label"]').count() !== 1) throw new Error('FIXTURE_LABEL_MISSING_VERIFYING');
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-verifying-test-label.png') });
      await p.getByText('Güncelleme kuruluma hazır', { exact: true }).waitFor({ state: 'visible', timeout: 12000 });
      if (await p.locator('[data-testid="update-fixture-label"]').count() !== 1) throw new Error('FIXTURE_LABEL_MISSING_READY');
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'update-ready-test-label.png') });
    });
  } finally {
    await browser.close();
    for (const file of [storagePath, fixtureStoragePath]) if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    try {
      fs.rmSync(path.join(ROOT, '.video-temp'), { recursive: true, force: true });
    } catch {
      console.warn('WARN leftover video-temp is locked; excluded from delivery');
    }
  }

  fs.writeFileSync(path.join(ROOT, 'animation-manifest.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082 (fixture 18083)',
    masking: 'Account identifiers are visually blurred by an init script injected before navigation and recording starts.',
    clips: entries,
    nativeStatus: 'NOT_RUN_DEVICE',
  }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', clips: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
