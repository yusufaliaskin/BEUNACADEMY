'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13', 'animations');
const PROJECT = path.join(__dirname, '..', '..');
const clips = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function mask(context) {
  await context.addInitScript(() => {
    const install = () => {
      const style = document.createElement('style');
      style.textContent = [
        '[data-testid="settings-account-email"] { filter: blur(7px) !important; }',
        '[data-testid="profile-email"] { filter: blur(7px) !important; }',
        '[data-testid^="studio-student-name-"] { filter: blur(7px) !important; }',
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
    storageState: meta.storageState,
  });
  await mask(context);
  const page = await context.newPage();
  await action(page);
  await page.waitForTimeout(300);
  const video = page.video();
  const file = path.join(ROOT, 'clips', `${meta.id}.webm`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.close();
  if (video) await video.saveAs(file);
  clips.push({ ...meta, file: path.relative(PROJECT, file).replace(/\\/g, '/') });
  console.log('CLIP', path.basename(file));
  await context.close().catch(() => undefined);
}

(async () => {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(path.join(ROOT, 'clips'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'keyframes'), { recursive: true });
  const state = path.join(ROOT, '.qa-storage.json');
  const browser = await chromium.launch({ headless: true });
  try {
    const setup = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await setup.newPage();
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });
    await setup.storageState({ path: state });
    await setup.close();

    await record(browser, {
      id: '01-enrolled-carousel-like',
      screen: 'Home enrolled carousel + real like toggle',
      route: '/home',
      theme: 'light',
      source: 'real',
      storageState: state,
    }, async (p) => {
      await p.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2800);
      const rail = p.locator('[data-testid="home-enrolled-carousel"]');
      await rail.waitFor({ state: 'visible', timeout: 15000 });
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'carousel-start.png') });
      await rail.hover();
      await p.mouse.wheel(220, 0);
      await p.waitForTimeout(700);
      const like = p.locator('[data-testid$="-like"]').first();
      if (await like.count()) {
        await like.click();
        await p.waitForTimeout(800);
      }
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'carousel-liked.png') });
    });

    await record(browser, {
      id: '02-profile-settings-transition',
      screen: 'Profile to Settings transition',
      route: '/profile -> /settings',
      theme: 'light',
      source: 'real',
      storageState: state,
    }, async (p) => {
      await p.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'profile-start.png') });
      await p.locator('[data-testid="profile-settings-shortcut"]').click();
      await p.waitForTimeout(1000);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'settings-end.png') });
    });

    await record(browser, {
      id: '03-password-recovery',
      screen: 'Password recovery entry',
      route: '/reset-password',
      theme: 'light',
      source: 'real',
      storageState: undefined,
    }, async (p) => {
      await p.goto(`${WEB}/reset-password`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(1400);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'password-recovery.png') });
    });
  } finally {
    await browser.close();
    if (fs.existsSync(state)) fs.rmSync(state, { force: true });
    try { fs.rmSync(path.join(ROOT, '.video-temp'), { recursive: true, force: true }); } catch { /* locked */ }
  }
  fs.writeFileSync(path.join(ROOT, 'animation-manifest.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: '2e32249',
    environment: 'Expo Web 18082; not native FPS evidence',
    clips,
  }, null, 2));
  console.log(JSON.stringify({ clips: clips.length }, null, 2));
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
