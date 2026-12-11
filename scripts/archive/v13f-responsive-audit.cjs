#!/usr/bin/env node
'use strict';
/** V12.5 responsive audit for student/guest/admin routes. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./playwright-resolver.cjs').resolvePlaywright();

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f', 'responsive');
const WIDTHS = [320, 390];
const EXTRA_WIDTHS = [360, 430, 768];
const EXTRA_ROUTES = new Set([
  '/login', '/register', '/home', '/explore', '/my-learning', '/course/course-beun-linux-101',
  '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', '/quiz/quiz-beun-linux-m1',
  '/settings', '/studio', '/studio/manage',
]);
const GUEST_ROUTES = ['/login', '/register', '/reset-password', '/onboarding', '/course-preview/siber-guvenlige-giris'];
const STUDENT_ROUTES = [
  '/home', '/explore', '/my-learning', '/saved', '/search', '/notifications', '/announcements', '/profile', '/profile/edit',
  '/settings', '/settings/appearance', '/settings/accessibility', '/settings/notifications', '/settings/learning',
  '/settings/language', '/settings/security', '/settings/privacy', '/settings/legal', '/settings/consents',
  '/settings/help', '/settings/support', '/settings/about', '/settings/update', '/settings/study-plan',
  '/settings/calendar', '/settings/history', '/settings/stats', '/settings/saved-lessons', '/settings/reminders',
  '/course/course-beun-linux-101', '/course/course-beun-linux-101/curriculum', '/course/course-beun-linux-101/projects',
  '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101',
  '/quiz/quiz-beun-linux-m1', '/final/course-beun-linux-101',
  '/quiz-history', '/projects', '/projects/linux-sistem-yonetimi-sistem-saglik-kontrolu',
  '/learning-paths', '/learning-paths/sistem-ve-ag-yonetimi', '/categories', '/category/siber-guvenlik',
];
const ADMIN_ROUTES = ['/studio', '/studio/manage', '/studio/support', '/studio/course-beun-linux-101'];

const results = [];
const issues = [];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await boot(page);
}

async function audit(page, role, width, route) {
  console.log('AUDIT', role, width, route);
  const errors = [];
  const onError = (error) => errors.push(String(error.message || error).split('\n')[0]);
  page.on('pageerror', onError);
  const started = Date.now();
  await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((error) => errors.push(`goto:${String(error.message).split('\n')[0]}`));
  await boot(page);
  await page.waitForTimeout(route === '/home' || route === '/explore' ? 2600 : 900);
  const metrics = await page.evaluate(() => {
    const overflowElements = Array.from(document.querySelectorAll('*')).filter((element) => {
      const style = getComputedStyle(element);
      if (style.position === 'fixed') return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && (rect.right > window.innerWidth + 2 || rect.left < -2);
    }).slice(0, 5).map((element) => ({
      tag: element.tagName,
      testid: element.getAttribute('data-testid'),
      right: Math.round(element.getBoundingClientRect().right),
      width: Math.round(element.getBoundingClientRect().width),
    }));
    return {
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
      bodyText: document.body.innerText.trim().length,
      overflowElements,
    };
  });
  page.off('pageerror', onError);
  const record = { role, width, route, ms: Date.now() - started, ...metrics, errors };
  results.push(record);
  const failed = metrics.documentOverflow > 1 || metrics.bodyText < 20 || errors.length > 0;
  if (failed) {
    issues.push(record);
    console.log('ISSUE', JSON.stringify(record));
  }
  return record;
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const guestPage = await guestContext.newPage();
    for (const width of WIDTHS) {
      await guestPage.setViewportSize({ width, height: 844 });
      for (const route of GUEST_ROUTES) await audit(guestPage, 'guest', width, route);
    }
    for (const width of EXTRA_WIDTHS) {
      await guestPage.setViewportSize({ width, height: 844 });
      for (const route of GUEST_ROUTES.filter((item) => EXTRA_ROUTES.has(item))) await audit(guestPage, 'guest', width, route);
    }
    await guestContext.close();

    const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const studentPage = await studentContext.newPage();
    await login(studentPage, email, password);
    for (const width of WIDTHS) {
      await studentPage.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      for (const route of STUDENT_ROUTES) await audit(studentPage, 'student', width, route);
    }
    for (const width of EXTRA_WIDTHS) {
      await studentPage.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      for (const route of STUDENT_ROUTES.filter((item) => EXTRA_ROUTES.has(item))) await audit(studentPage, 'student', width, route);
    }
    await studentContext.close();

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    await login(adminPage, adminEmail, adminPassword);
    for (const width of WIDTHS) {
      await adminPage.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      for (const route of ADMIN_ROUTES) await audit(adminPage, 'admin', width, route);
    }
    for (const width of EXTRA_WIDTHS) {
      await adminPage.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      for (const route of ADMIN_ROUTES.filter((item) => EXTRA_ROUTES.has(item))) await audit(adminPage, 'admin', width, route);
    }
    await adminContext.close();
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT, 'responsive-audit.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082',
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    widths: WIDTHS,
    routes: { guest: GUEST_ROUTES.length, student: STUDENT_ROUTES.length, admin: ADMIN_ROUTES.length },
    total: results.length,
    issues,
    results,
    status: issues.length === 0 ? 'PASS' : 'FAIL',
  }, null, 2));
  console.log(JSON.stringify({ status: issues.length === 0 ? 'PASS' : 'FAIL', audits: results.length, issues: issues.length }, null, 2));
  if (issues.length) process.exit(1);
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
