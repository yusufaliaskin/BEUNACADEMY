#!/usr/bin/env node
'use strict';
/** Authenticated route smoke: every lesson, quiz, final, project and learning path. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v127');

const courses = {
  cybersec: 'course-beun-cybersec-101',
  linux: 'course-beun-linux-101',
  network: 'course-beun-network-101',
};
const lessonIds = [
  ...['cybersec', 'linux', 'network'].flatMap((course) =>
    [1, 2, 3, 4, 5].flatMap((module) => [1, 2, 3].map((lesson) => `lesson-beun-${course}-m${module}-l${lesson}`))),
];
const quizIds = ['cybersec', 'linux', 'network'].flatMap((course) => [1, 2, 3, 4, 5].map((module) => `quiz-beun-${course}-m${module}`));
const finalIds = ['course-beun-cybersec-101', 'course-beun-linux-101', 'course-beun-network-101'];
const projectSlugs = [
  'bilgisayar-aglari-ag-problem-analizi',
  'bilgisayar-aglari-ofis-ip-plani',
  'linux-sistem-yonetimi-izin-laboratuvari',
  'linux-sistem-yonetimi-sistem-saglik-kontrolu',
  'siber-guvenlige-giris-cihaz-guvenlik-kontrol-listesi',
  'siber-guvenlige-giris-phishing-savunma-analizi',
];
const pathSlugs = ['siber-guvenlik-temelleri', 'sistem-ve-ag-yonetimi'];

function courseForLesson(lessonId) {
  if (lessonId.includes('cybersec')) return courses.cybersec;
  if (lessonId.includes('linux')) return courses.linux;
  return courses.network;
}

const routes = [
  ...lessonIds.map((id) => ({ kind: 'lesson', route: `/lesson/${id}?courseId=${courseForLesson(id)}`, minText: 400 })),
  ...quizIds.map((id) => ({ kind: 'quiz', route: `/quiz/${id}`, minText: 80 })),
  ...finalIds.map((id) => ({ kind: 'final', route: `/final/${id}`, minText: 80 })),
  ...projectSlugs.map((id) => ({ kind: 'project', route: `/projects/${id}`, minText: 40 })),
  ...pathSlugs.map((id) => ({ kind: 'path', route: `/learning-paths/${id}`, minText: 40 })),
];

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(60000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error.message || error).split('\n')[0]));
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    const inputs = page.locator('input');
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
    await page.waitForURL(/\/home/, { timeout: 45000 });

    for (const [index, item] of routes.entries()) {
      errors.length = 0;
      const started = Date.now();
      await page.goto(`${WEB}${item.route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await boot(page);
      await page.waitForTimeout(item.kind === 'lesson' ? 1600 : 900);
      const textLength = await page.evaluate(() => document.body.innerText.trim().length);
      const failed = errors.length > 0 || textLength < item.minText;
      const record = { index: index + 1, kind: item.kind, route: item.route, textLength, errors: [...errors], ms: Date.now() - started, ok: !failed };
      results.push(record);
      if (failed) console.log('FAIL', JSON.stringify(record));
      if (index % 10 === 0) console.log('SMOKE', index + 1, '/', routes.length, item.kind);
    }
    await context.close();
  } finally {
    await browser.close();
  }

  const failed = results.filter((item) => !item.ok);
  fs.writeFileSync(path.join(OUT, 'authenticated-smoke.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082',
    totals: { lessons: lessonIds.length, quizzes: quizIds.length, finals: finalIds.length, projects: projectSlugs.length, paths: pathSlugs.length },
    checked: results.length,
    failed: failed.length,
    failures: failed,
    results,
  }, null, 2));
  console.log(JSON.stringify({ status: failed.length === 0 ? 'PASS' : 'FAIL', checked: results.length, failed: failed.length }, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
