#!/usr/bin/env node
'use strict';
/** V11.1 responsive overflow matrix (9 viewports) + axe WCAG 2 A/AA audit. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const AxeBuilder = require(process.env.AXE_PATH || '@axe-core/playwright').default;

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review');
const THEME_KEY = 'beun.theme.preference.v1';

const ROUTES = [
  ['00-onboarding', '/onboarding'], ['01-login', '/login'], ['02-register', '/register'],
  ['03-reset-password', '/reset-password'], ['04-verify-email', '/verify-email'],
  ['05-home', '/home'], ['06-explore', '/explore'], ['07-search', '/search'],
  ['08-categories', '/categories'], ['09-category', '/category/python-programlama'],
  ['10-course-detail', '/course/python-temelleri'], ['11-course-preview', '/course-preview/python-temelleri'],
  ['12-course-authenticated', '/course/course-beun-python-101'],
  ['13-curriculum', '/course/course-beun-python-101/curriculum'],
  ['14-course-projects', '/course/course-beun-python-101/projects'],
  ['15-course-completed', '/course/course-beun-python-101/completed'],
  ['16-lesson', '/lesson/lesson-beun-python-m1-l1?courseId=course-beun-python-101'],
  ['17-quiz', '/quiz/quiz-beun-python-m1'], ['18-quiz-practice', '/quiz/quiz-beun-python-m1/practice'],
  ['19-quiz-result', '/quiz/quiz-beun-python-m1/result'], ['20-quiz-history', '/quiz-history'],
  ['21-learning-paths', '/learning-paths'], ['22-learning-path-detail', '/learning-paths/python-yolu'],
  ['23-projects', '/projects'], ['24-project-detail', '/projects/hesap-makinesi'],
  ['25-final', '/final/course-beun-python-101'], ['26-my-learning', '/my-learning'],
  ['27-saved', '/saved'], ['28-notifications', '/notifications'], ['29-profile', '/profile'],
  ['30-profile-edit', '/profile/edit'], ['31-settings', '/settings'], ['32-settings-about', '/settings/about'],
  ['33-settings-language', '/settings/language'], ['34-settings-legal', '/settings/legal'],
  ['35-settings-password', '/settings/password'], ['36-studio', '/studio'], ['37-studio-manage', '/studio/manage'],
  ['38-session-expired', '/session-expired'], ['39-dev-gallery', '/dev/gallery'], ['40-dev-glass', '/dev/glass-lab'],
  ['41-quiz-history-detail', '/quiz-history/smoke-attempt'], ['42-studio-course', '/studio/course-beun-python-101'],
  ['43-not-found', '/bilinmeyen-sayfa'], ['44-callback', '/callback'], ['45-index', '/'],
];
const GUEST = new Set(['00-onboarding', '01-login', '02-register', '03-reset-password', '04-verify-email', '43-not-found', '44-callback', '45-index']);
const VIEWPORTS = [
  [320, 568], [360, 800], [375, 812], [390, 844], [412, 915], [430, 932], [768, 1024], [1024, 768], [1440, 900],
];
const AXE_ROUTES = ['01-login', '00-onboarding', '05-home', '06-explore', '10-course-detail', '29-profile', '31-settings', '36-studio', '28-notifications', '17-quiz'];

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await page.waitForTimeout(300);
  await intro.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
  for (let i = 0; i < 60; i += 1) {
    if ((await intro.count().catch(() => 0)) === 0) {
      await page.waitForTimeout(150);
      if ((await intro.count().catch(() => 0)) === 0) return;
    }
    await page.waitForTimeout(100);
  }
}

async function settle(page, ms = 4000) {
  const start = Date.now();
  let last = '';
  let stable = 0;
  while (Date.now() - start < ms) {
    await page.waitForTimeout(350);
    const text = await page.locator('body').innerText().catch(() => '');
    if (text === last) { stable += 1; if (stable >= 2 && Date.now() - start >= 1200) return; } else { stable = 0; last = text; }
  }
}

async function login(page) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.getByLabel('E-posta', { exact: true }).first().waitFor({ timeout: 60000 });
  await page.getByLabel('E-posta', { exact: true }).first().fill(process.env.BEUN_QA_EMAIL);
  await page.getByLabel('Parola', { exact: true }).first().fill(process.env.BEUN_QA_PASSWORD);
  await page.getByRole('button', { name: 'Giriş Yap' }).first().click();
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
  await bootGate(page);
}

(async () => {
  if (!process.env.BEUN_QA_EMAIL || !process.env.BEUN_QA_PASSWORD) {
    console.error('credentials required');
    process.exit(2);
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = { generatedAt: new Date().toISOString(), viewports: VIEWPORTS, matrix: [], axe: [] };

  const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await guestCtx.newPage();
  await guest.goto(`${WEB}/onboarding`, { waitUntil: 'domcontentloaded' });
  await guest.evaluate(([k]) => localStorage.setItem(k, 'light'), [THEME_KEY]);
  for (const [name] of ROUTES.filter((r) => GUEST.has(r[0]))) {
    await guest.setViewportSize({ width: 390, height: 844 });
    await guest.goto(`${WEB}${ROUTES.find((r) => r[0] === name)[1]}`, { waitUntil: 'domcontentloaded' });
    await bootGate(guest);
    await settle(guest, 3500);
    for (const [w, h] of VIEWPORTS) {
      await guest.setViewportSize({ width: w, height: h });
      await guest.waitForTimeout(300);
      const overflow = await guest.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
      results.matrix.push({ name, viewport: `${w}x${h}`, overflow });
    }
  }

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await login(page);
  for (const [name] of ROUTES.filter((r) => !GUEST.has(r[0]))) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${WEB}${ROUTES.find((r) => r[0] === name)[1]}`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await settle(page, 3500);
    for (const [w, h] of VIEWPORTS) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
      results.matrix.push({ name, viewport: `${w}x${h}`, overflow });
      if (overflow > 0) console.log(`OVERFLOW ${name} @${w}x${h} = ${overflow}`);
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of AXE_ROUTES) {
    const isGuest = GUEST.has(name);
    const target = isGuest ? guest : page;
    await target.setViewportSize({ width: 390, height: 844 });
    await target.goto(`${WEB}${ROUTES.find((r) => r[0] === name)[1]}`, { waitUntil: 'domcontentloaded' });
    await bootGate(target);
    await settle(target, 3500);
    try {
      const scan = await new AxeBuilder({ page: target }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const violations = scan.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length }));
      results.axe.push({ name, violations });
      console.log(`AXE ${name} violations=${violations.length}`);
    } catch (error) {
      results.axe.push({ name, error: String(error).split('\n')[0] });
      console.log(`AXE ${name} ERROR ${String(error).split('\n')[0]}`);
    }
  }

  fs.writeFileSync(path.join(ROOT, '00-index', 'audit-results.json'), JSON.stringify(results, null, 2));
  const overflowCount = results.matrix.filter((m) => m.overflow > 0).length;
  console.log(`SUMMARY matrix=${results.matrix.length} overflow=${overflowCount} axeRoutes=${results.axe.length}`);
  await browser.close();
  process.exit(overflowCount ? 3 : 0);
})().catch((e) => { console.error(e); process.exit(4); });
