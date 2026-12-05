'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13', 'transitions');
const PROJECT = path.join(__dirname, '..', '..');
const clips = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function mask(context) {
  await context.addInitScript(() => {
    const install = () => {
      const style = document.createElement('style');
      style.textContent = '[data-testid="profile-email"],[data-testid="settings-account-email"],[data-testid^="studio-student-row-"]{filter:blur(7px)!important}';
      document.head?.appendChild(style);
    };
    if (document.head) install();
    else document.addEventListener('DOMContentLoaded', install, { once: true });
  });
}

async function setupContext(browser, state) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: path.join(ROOT, '.video-temp'), size: { width: 390, height: 844 } },
    storageState: state,
  });
  await mask(context);
  return context;
}

async function record(browser, state, meta, action) {
  const context = await setupContext(browser, state);
  const page = await context.newPage();
  await action(page);
  await page.waitForTimeout(300);
  const video = page.video();
  const file = path.join(ROOT, 'clips', `${meta.id}.webm`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.close();
  if (video) await video.saveAs(file);
  clips.push({ ...meta, file: path.relative(PROJECT, file).replace(/\\/g, '/') });
  console.log('CLIP', meta.id);
  await context.close().catch(() => undefined);
}

async function loginSetup(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  const state = path.join(ROOT, `state-${Date.now()}.json`);
  await context.storageState({ path: state });
  await context.close();
  return state;
}

(async () => {
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.mkdirSync(path.join(ROOT, 'clips'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'keyframes'), { recursive: true });
  const studentEmail = process.env.BEUN_QA_STUDENT_EMAIL;
  const studentPassword = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!studentEmail || !studentPassword || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  const browser = await chromium.launch({ headless: true });
  const states = [];
  try {
    const studentState = await loginSetup(browser, studentEmail, studentPassword);
    states.push(studentState);
    const adminState = await loginSetup(browser, adminEmail, adminPassword);
    states.push(adminState);

    await record(browser, studentState, { id: '01-home-to-course', screen: 'Home to course detail', route: '/home -> /course', source: 'real' }, async (p) => {
      await p.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2600);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'home-start.png') });
      await p.locator('[data-testid="home-enrolled-course-beun-linux-101"]').click();
      await p.locator('[data-testid="course-share-button"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'course-end.png') });
    });

    await record(browser, studentState, { id: '02-course-to-lesson', screen: 'Course detail to lesson', route: '/course -> /lesson', source: 'real' }, async (p) => {
      await p.goto(`${WEB}/course/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'course-start.png') });
      await p.locator('[data-testid="course-primary-cta"]').click();
      await p.locator('[data-testid="lesson-screen"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'lesson-end.png') });
    });

    await record(browser, studentState, { id: '03-lesson-next', screen: 'Lesson to next lesson', route: '/lesson -> next', source: 'real' }, async (p) => {
      await p.goto(`${WEB}/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.locator('[data-testid="lesson-screen"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(900);
      await p.locator('[data-testid="lesson-next-btn"]').click();
      await p.locator('[data-testid="lesson-screen"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'lesson-next-end.png') });
    });

    await record(browser, studentState, { id: '04-explore-to-course', screen: 'Explore to course detail', route: '/explore -> /course', source: 'real' }, async (p) => {
      await p.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2200);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'explore-start.png') });
      await p.locator('[data-testid^="explore-course-"]').first().click();
      await p.locator('[data-testid="course-share-button"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'explore-course-end.png') });
    });

    await record(browser, adminState, { id: '05-admin-navigation', screen: 'Studio dashboard to management', route: '/studio -> /studio/manage', source: 'real' }, async (p) => {
      await p.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
      await boot(p);
      await p.waitForTimeout(2200);
      await p.locator('[data-testid="studio-manage-button"]').click().catch(async () => {
        await p.getByText('Stüdyo Yönetimi', { exact: true }).first().click();
      });
      await p.locator('[data-testid="studio-student-search"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(ROOT, 'keyframes', 'admin-manage-end.png') });
    });
  } finally {
    await browser.close();
    for (const state of states) if (fs.existsSync(state)) fs.rmSync(state, { force: true });
    try { fs.rmSync(path.join(ROOT, '.video-temp'), { recursive: true, force: true }); } catch { /* locked */ }
  }
  fs.writeFileSync(path.join(ROOT, 'transition-manifest.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: 'c8b107b',
    environment: 'Expo Web 18082; video FPS is not native FPS evidence',
    clips,
  }, null, 2));
  console.log(JSON.stringify({ clips: clips.length }, null, 2));
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
