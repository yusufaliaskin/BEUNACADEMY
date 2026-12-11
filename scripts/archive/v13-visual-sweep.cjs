'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13', 'sweep');
const STUDENT = [
  '/home', '/explore', '/my-learning', '/saved', '/search', '/notifications', '/announcements', '/profile', '/profile/edit', '/profile/notes',
  '/profile/highlights', '/profile/liked-courses', '/settings', '/settings/appearance', '/settings/accessibility',
  '/settings/notifications', '/settings/learning', '/settings/study-plan', '/settings/stats', '/settings/calendar',
  '/settings/history', '/settings/saved-lessons', '/settings/security', '/settings/privacy', '/settings/legal',
  '/settings/consents', '/settings/email', '/settings/password', '/settings/mfa', '/settings/app-lock', '/settings/reminders', '/settings/language',
  '/settings/update', '/settings/help', '/settings/support', '/settings/about', '/course/course-beun-linux-101',
  '/course/course-beun-linux-101/curriculum', '/course/course-beun-linux-101/projects', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101',
  '/quiz/quiz-beun-linux-m1', '/final/course-beun-linux-101', '/learning-paths', '/learning-paths/sistem-ve-ag-yonetimi',
  '/projects', '/projects/linux-sistem-yonetimi-sistem-saglik-kontrolu', '/quiz-history', '/categories', '/category/siber-guvenlik',
];
const ADMIN = ['/studio', '/studio/manage', '/studio/support', '/studio/course-beun-linux-101'];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [role, routes, emailKey, passwordKey] of [
      ['student', STUDENT, 'BEUN_QA_STUDENT_EMAIL', 'BEUN_QA_STUDENT_PASSWORD'],
      ['admin', ADMIN, 'BEUN_QA_ADMIN_EMAIL', 'BEUN_QA_ADMIN_PASSWORD'],
    ]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
      await context.addInitScript(() => {
        const install = () => {
          const style = document.createElement('style');
          style.textContent = [
            '[data-testid="profile-email"] { filter: blur(7px) !important; }',
            '[data-testid="settings-current-email"] { filter: blur(7px) !important; }',
            '[data-testid="settings-account-email"] { filter: blur(7px) !important; }',
            '[data-testid^="studio-student-name-"] { filter: blur(7px) !important; }',
            '[data-testid^="admin-support-request-"] { filter: blur(7px) !important; }',
            'input[type="email"] { filter: blur(6px) !important; }',
          ].join(' ');
          document.head?.appendChild(style);
        };
        if (document.head) install();
        else document.addEventListener('DOMContentLoaded', install, { once: true });
      });
      const page = await context.newPage();
      await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      const inputs = page.locator('input');
      await inputs.nth(0).fill(process.env[emailKey]);
      await inputs.nth(1).fill(process.env[passwordKey]);
      await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
      await page.waitForURL(/\/home/, { timeout: 45000 });
      const boot = async () => {
        const intro = page.locator('[data-testid="brand-intro"]');
        await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
        await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
      };
      await boot();
      for (const route of routes) {
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
        await boot();
        if (route.startsWith('/lesson/')) {
          await page.locator('[data-testid="lesson-screen"], [data-testid="lesson-error-state"], [data-testid="lesson-not-found-state"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
        }
        await page.waitForTimeout(4200);
        const name = route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';
        await page.screenshot({ path: path.join(OUT, `${role}-${name}.png`) });
        console.log('SHOT', role, route);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
