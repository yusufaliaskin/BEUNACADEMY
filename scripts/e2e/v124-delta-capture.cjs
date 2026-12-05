#!/usr/bin/env node
'use strict';
/** V12.4 before/after delta capture for corrected functional and visual states. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v124', 'after');
const THEME_KEY = 'beun.theme.preference.v1';
const entries = [];

function slug(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, email, password) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await boot(page);
}

async function mask(page) {
  await page.evaluate(() => {
    const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.nodeValue ?? '';
      if (emailPattern.test(value)) node.nodeValue = value.replace(emailPattern, 'qa-user@masked.invalid');
      node = walker.nextNode();
    }
    for (const input of document.querySelectorAll('input')) {
      const type = input.getAttribute('type');
      if (type === 'email' || (input.value ?? '').includes('@')) input.value = 'qa-user@masked.invalid';
    }
  }).catch(() => undefined);
}

async function capture(page, meta) {
  await mask(page);
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${slug(meta.id)}.png`);
  await page.screenshot({ path: file, fullPage: meta.fullPage === true });
  entries.push({ file, ...meta });
  console.log('CAPTURE', path.basename(file));
}

async function setTheme(page, label) {
  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await boot(page);
  await page.waitForTimeout(1600);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(800);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript(({ key }) => localStorage.setItem(key, 'light'), { key: THEME_KEY });
    const page = await context.newPage();

    await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(250);
    await capture(page, { id: 'splash-light', screen: 'Splash', route: '/', theme: 'light', viewport: '390x844', role: 'guest' });
    await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);

    await login(page, email, password);

    for (const theme of ['light', 'dark']) {
      await setTheme(page, theme === 'light' ? 'Açık' : 'Koyu');

      await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(6000);
      await capture(page, { id: `home-${theme}`, screen: 'Home / completed learner', route: '/home', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/my-learning`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3000);
      await page.getByText('Tamamlanan', { exact: true }).first().click().catch(() => undefined);
      await page.waitForTimeout(5500);
      await capture(page, { id: `my-learning-completed-${theme}`, screen: 'My Learning / completed', route: '/my-learning', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/course/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3500);
      await capture(page, { id: `course-detail-${theme}`, screen: 'Course detail / completed CTA', route: '/course/course-beun-cybersec-101', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/course/course-beun-cybersec-101/completed`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(4500);
      await capture(page, { id: `course-completion-${theme}`, screen: 'Course completion / final passed', route: '/course/course-beun-cybersec-101/completed', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/course-preview/siber-guvenlige-giris`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3500);
      await capture(page, { id: `course-preview-${theme}`, screen: 'Course preview / real course', route: '/course-preview/siber-guvenlige-giris', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/category/siber-guvenlik`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3500);
      await capture(page, { id: `category-detail-${theme}`, screen: 'Category detail / populated', route: '/category/siber-guvenlik', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/quiz-history`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3000);
      const historyItem = page.locator('[data-testid^="quiz-history-item-"]').first();
      if (await historyItem.count()) {
        await historyItem.click();
        await page.waitForTimeout(2500);
        await capture(page, { id: `quiz-history-detail-${theme}`, screen: 'Quiz history detail / verified result', route: page.url().replace(WEB, ''), theme, viewport: '390x844', role: 'student' });
      }

      await page.goto(`${WEB}/final/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3500);
      await capture(page, { id: `final-history-${theme}`, screen: 'Final / course-scoped history', route: '/final/course-beun-linux-101', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/projects/siber-guvenlige-giris-phishing-savunma-analizi`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2500);
      await capture(page, { id: `mini-project-${theme}`, screen: 'Mini project / completed progress semantics', route: '/projects/siber-guvenlige-giris-phishing-savunma-analizi', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(3000);
      await capture(page, { id: `lesson-reader-${theme}`, screen: 'Lesson reader / single title + toolbar', route: '/lesson/lesson-beun-cybersec-m1-l1', theme, viewport: '390x844', role: 'student' });
      await page.locator('[data-testid="lesson-reading-settings"]').click({ timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      await capture(page, { id: `lesson-reading-sheet-${theme}`, screen: 'Lesson reader / reading settings sheet', route: '/lesson/lesson-beun-cybersec-m1-l1', theme, viewport: '390x844', role: 'student' });

      for (const [id, screen, route] of [
        ['settings-root', 'Settings root / grouped categories', '/settings'],
        ['settings-appearance', 'Settings / appearance', '/settings/appearance'],
        ['settings-accessibility', 'Settings / accessibility', '/settings/accessibility'],
        ['settings-learning', 'Settings / learning preferences', '/settings/learning'],
        ['settings-security', 'Settings / sign-in and security', '/settings/security'],
        ['settings-notifications', 'Settings / notifications', '/settings/notifications'],
      ]) {
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForTimeout(1800);
        await capture(page, { id: `${id}-${theme}`, screen, route, theme, viewport: '390x844', role: 'student' });
      }

      await page.goto(`${WEB}/settings/stats`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2500);
      await capture(page, { id: `statistics-${theme}`, screen: 'Learning statistics / real data', route: '/settings/stats', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/settings/email`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      await capture(page, { id: `email-change-masked-${theme}`, screen: 'Email change / masked', route: '/settings/email', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/settings/legal`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      await capture(page, { id: `legal-state-${theme}`, screen: 'Legal / approved-document state', route: '/settings/legal', theme, viewport: '390x844', role: 'student' });

      await page.goto(`${WEB}/settings/update`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      await capture(page, { id: `update-settings-${theme}`, screen: 'Update settings', route: '/settings/update', theme, viewport: '390x844', role: 'student' });
    }

    await context.close();

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    await login(adminPage, adminEmail, adminPassword);
    for (const theme of ['light', 'dark']) {
      await setTheme(adminPage, theme === 'light' ? 'Açık' : 'Koyu');
      await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
      await boot(adminPage);
      await adminPage.waitForTimeout(4500);
      await capture(adminPage, { id: `admin-analytics-${theme}`, screen: 'Admin Studio / populated analytics', route: '/studio', theme, viewport: '390x844', role: 'admin' });
      await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
      await boot(adminPage);
      await adminPage.waitForTimeout(2200);
      await capture(adminPage, { id: `admin-studio-navigation-${theme}`, screen: 'Admin Studio / visible management navigation', route: '/studio/manage', theme, viewport: '390x844', role: 'admin' });
      await adminPage.goto(`${WEB}/studio/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await boot(adminPage);
      await adminPage.waitForTimeout(2500);
      await capture(adminPage, { id: `admin-course-editor-${theme}`, screen: 'Admin Studio / sectioned course editor', route: '/studio/course-beun-cybersec-101', theme, viewport: '390x844', role: 'admin' });
    }
    await adminContext.close();
  } finally {
    await browser.close();
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'capture-manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), entries }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', captures: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
