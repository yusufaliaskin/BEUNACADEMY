'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13');
const WIDTHS = [320, 360, 390, 430, 768];
const ROUTES = [
  '/home', '/profile', '/profile/liked-courses', '/course/course-beun-linux-101',
  '/settings', '/explore', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101',
];

(async () => {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(path.join(OUT, 'responsive'), { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      for (const route of ROUTES) {
        const errors = [];
        const onError = (error) => errors.push(String(error.message || error).split('\n')[0]);
        page.on('pageerror', onError);
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(route === '/home' ? 3200 : 1600);
        const metrics = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          text: document.body.innerText.trim().length,
          likeButtons: document.querySelectorAll('[data-testid$="-like"]').length,
        }));
        page.off('pageerror', onError);
        const record = { width, route, ...metrics, errors };
        results.push(record);
        if (metrics.overflow > 1 || metrics.text < 20 || errors.length) {
          console.log('ISSUE', JSON.stringify(record));
        }
      }
      await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2800);
      await page.screenshot({ path: path.join(OUT, 'responsive', `home-${width}.png`) });
      await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1800);
      await page.screenshot({ path: path.join(OUT, 'responsive', `profile-${width}.png`) });
    }
    await context.close();
  } finally {
    await browser.close();
  }
  const issues = results.filter((item) => item.overflow > 1 || item.text < 20 || item.errors.length);
  fs.writeFileSync(path.join(OUT, 'responsive-audit.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: '2e32249',
    widths: WIDTHS,
    routes: ROUTES,
    checks: results.length,
    issues,
    status: issues.length ? 'FAIL' : 'PASS',
    results,
  }, null, 2));
  console.log(JSON.stringify({ status: issues.length ? 'FAIL' : 'PASS', checks: results.length, issues: issues.length }, null, 2));
  if (issues.length) process.exit(1);
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
