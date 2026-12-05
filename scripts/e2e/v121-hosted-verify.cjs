#!/usr/bin/env node
'use strict';
/**
 * V12.1.1 hosted authenticated verification harness.
 * Credentials are supplied only through environment variables and are never
 * written to disk or logs:
 *   BEUN_QA_STUDENT_EMAIL / BEUN_QA_STUDENT_PASSWORD
 *   BEUN_QA_ADMIN_EMAIL   / BEUN_QA_ADMIN_PASSWORD
 * Run: PW_PATH=<playwright> QA_WEB_ORIGIN=http://localhost:18082 node scripts/e2e/v121-hosted-verify.cjs
 * Without credentials the script reports BLOCKED_CREDENTIAL and exits without failure.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v121', 'authenticated');
const STUDENT = {
  email: process.env.BEUN_QA_STUDENT_EMAIL || '',
  password: process.env.BEUN_QA_STUDENT_PASSWORD || '',
};
const ADMIN = {
  email: process.env.BEUN_QA_ADMIN_EMAIL || '',
  password: process.env.BEUN_QA_ADMIN_PASSWORD || '',
};
const results = [];

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? `: ${detail}` : ''}`);
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function login(page, account) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(account.email);
  await inputs.nth(1).fill(account.password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 30000 });
  await bootGate(page);
}

async function capture(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

async function visit(page, name, route, marker) {
  try {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await bootGate(page);
    await page.waitForTimeout(1200);
    const body = await page.locator('body').innerText();
    if (marker && !marker.test(body)) throw new Error(`marker not found: ${marker}`);
    await capture(page, `${name}-light`);
    record(name, 'PASS', route);
  } catch (error) {
    record(name, 'FAIL', String(error.message || error).split('\n')[0]);
  }
}

async function main() {
  if (!STUDENT.email || !STUDENT.password) {
    record('student-auth', 'BLOCKED_CREDENTIAL', 'BEUN_QA_STUDENT_EMAIL/PASSWORD not supplied');
    console.log(JSON.stringify({ status: 'BLOCKED_CREDENTIAL', results }, null, 2));
    return;
  }
  const origin = new URL(WEB);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
    throw new Error('Hosted QA requires a loopback Expo Web origin.');
  }

  const browser = await chromium.launch({ headless: true });
  const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const studentPage = await studentContext.newPage();
  try {
    await login(studentPage, STUDENT);
    record('student-login', 'PASS');

    const flows = [
      ['home', '/home', /ana sayfa|home|öğrenmeye|start learning/i],
      ['my-learning', '/my-learning', /öğrenimim|my learning|kurs|course/i],
      ['explore', '/explore', /keşfet|explore/i],
      ['search', '/search', /arama|search/i],
      ['notifications', '/notifications', /bildirim|notification|duyuru|announcement/i],
      ['announcements', '/announcements', /duyuru|announcement/i],
      ['saved', '/saved', /kayded|saved/i],
      ['learning-paths', '/learning-paths', /yol|path/i],
      ['projects', '/projects', /proje|project/i],
      ['profile', '/profile', /profil|profile/i],
      ['settings', '/settings', /ayarlar|settings/i],
      ['settings-language', '/settings/language', /dil|language/i],
      ['settings-privacy', '/settings/privacy', /gizlilik|privacy/i],
      ['settings-consents', '/settings/consents', /onay|consent/i],
      ['settings-support', '/settings/support', /destek|support/i],
      ['settings-help', '/settings/help', /yardım|help/i],
      ['settings-stats', '/settings/stats', /istatistik|statistics|İstatistik/i],
      ['settings-calendar', '/settings/calendar', /takvim|calendar/i],
      ['settings-study-plan', '/settings/study-plan', /plan/i],
      ['settings-update', '/settings/update', /güncelle|update/i],
    ];
    for (const [name, route, marker] of flows) await visit(studentPage, name, route, marker);

    await visit(studentPage, 'course-detail', '/course/course-beun-cybersec-101', /kurs|course/i);
    await visit(studentPage, 'lesson', '/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101', /ders|lesson/i);
    await visit(studentPage, 'quiz', '/quiz/quiz-beun-cybersec-m1', /sınav|assessment|quiz/i);
    await visit(studentPage, 'quiz-history', '/quiz-history', /geçmiş|history/i);
    await visit(studentPage, 'final', '/final/course-beun-cybersec-101', /final/i);
  } catch (error) {
    record('student-flow', 'FAIL', String(error.message || error).split('\n')[0]);
  } finally {
    await studentContext.close();
  }

  if (ADMIN.email && ADMIN.password) {
    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    try {
      await login(adminPage, ADMIN);
      record('admin-login', 'PASS');
      await visit(adminPage, 'studio', '/studio', /stüdyo|studio|içerik|content/i);
      await visit(adminPage, 'studio-manage', '/studio/manage', /yönetim|management|öğrenci|student/i);
      await visit(adminPage, 'studio-support', '/studio/support', /destek|support/i);
    } catch (error) {
      record('admin-flow', 'FAIL', String(error.message || error).split('\n')[0]);
    } finally {
      await adminContext.close();
    }
  } else {
    record('admin-auth', 'BLOCKED_CREDENTIAL', 'BEUN_QA_ADMIN_EMAIL/PASSWORD not supplied');
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    origin: WEB,
    results,
  }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', results }, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
