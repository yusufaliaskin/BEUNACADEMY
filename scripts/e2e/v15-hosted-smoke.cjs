#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHmac, randomBytes } = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');

function resolvePlaywright() {
  if (process.env.PW_PATH) return require(process.env.PW_PATH);
  try {
    return require('playwright');
  } catch (_) {
    const npxDir = path.join(os.homedir(), 'AppData', 'Local', 'npm-cache', '_npx');
    if (fs.existsSync(npxDir)) {
      for (const entry of fs.readdirSync(npxDir)) {
        const candidate = path.join(npxDir, entry, 'node_modules', 'playwright');
        if (fs.existsSync(candidate)) return require(candidate);
      }
    }
    throw new Error('Playwright module not found. Set PW_PATH env var.');
  }
}

function loadEnv(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  const content = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function sanitizeErrorMessage(raw) {
  let firstLine = String(raw || '').split(/\r?\n/)[0].trim();
  for (const value of [process.env.BEUN_QA_STUDENT_EMAIL, process.env.BEUN_QA_STUDENT_PASSWORD]) {
    if (value) firstLine = firstLine.split(value).join('[REDACTED]');
  }
  return firstLine
    .replace(/eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/g, '[REDACTED_JWT]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED_TOKEN]')
    .replace(/((?:token|access_token|refresh_token|apikey|password|secret)=)[^&\s"']+/gi, '$1[REDACTED]')
    .slice(0, 240);
}

const origin = (process.env.QA_WEB_ORIGIN || 'http://localhost:18085').replace(/\/$/, '');
const hosted = 'uyallpcykygkdcezpgym.supabase.co';
const output = path.resolve(__dirname, '../../artifacts/v15/audit/hosted-smoke.json');
const courseId = 'course-beun-linux-101';
const lessonOne = '/lesson/lesson-beun-linux-m1-l1';
const lessonTwo = '/lesson/lesson-beun-linux-m1-l2';
const checks = {};

function sanitizeRestUrl(rawUrl, reportKey) {
  const url = new URL(rawUrl);
  const table = url.pathname.match(/^\/rest\/v1\/(?:rpc\/)?([a-z][a-z_]{0,63})$/)?.[1];
  const isRpc = url.pathname.startsWith('/rest/v1/rpc/');
  const endpoint = `/rest/v1/${isRpc ? 'rpc/' : ''}${table || '[redacted]'}`;
  const safeKeys = new Set(['select', 'order', 'limit', 'offset', 'id', 'course_id',
    'lesson_id', 'module_id', 'profile_id', 'user_id', 'status']);
  const query = new URLSearchParams();
  for (const key of url.searchParams.keys()) {
    query.append(safeKeys.has(key) ? key : 'redacted_param', '[redacted]');
  }
  const fingerprint = createHmac('sha256', reportKey).update(rawUrl).digest('hex').slice(0, 16);
  return `${url.origin}${endpoint}${query.size ? `?${query}` : ''}#request-${fingerprint}`;
}

async function navigate(page, route) {
  await page.evaluate((target) => {
    history.pushState({}, '', target);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
}

async function fillLogin(page, email, password, options) {
  const login = page.getByTestId('login-screen');
  await login.getByLabel(/^(E-posta|Email|E-mail)$/i).fill(email, options);
  await login.getByLabel(/^(Parola|Password)$/i).fill(password, options);
  await login.getByRole('button', { name: /^(Giriş Yap|Sign In)$/i }).click(options);
}

async function verifySignOutConfirmation(page) {
  await navigate(page, '/settings');
  const signOut = page.getByTestId('settings-sign-out-button');
  const dialog = page.getByTestId('settings-sign-out-dialog');
  await dialog.waitFor({ state: 'hidden' });
  await signOut.click();
  const cancel = dialog.getByRole('button', { name: /^(Vazgeç|Cancel)$/i });
  const confirm = dialog.getByRole('button', { name: /^(Çıkış Yap|Sign Out)$/i });
  await dialog.waitFor({ state: 'visible' });
  await cancel.waitFor({ state: 'visible' });
  await confirm.waitFor({ state: 'visible' });
  if (new URL(page.url()).pathname !== '/settings' || !await cancel.isEnabled() || !await confirm.isEnabled()) {
    throw new Error('VQA-005 confirmation did not preserve Settings with both actions enabled');
  }

  const screenshot = 'artifacts/v15/audit/vqa005-signout-dialog.png';
  await dialog.screenshot({ path: path.join(ROOT, screenshot), animations: 'disabled' });
  await cancel.click();
  await dialog.waitFor({ state: 'hidden' });
  await signOut.waitFor({ state: 'visible' });
  if (new URL(page.url()).pathname !== '/settings') {
    throw new Error('VQA-005 cancellation did not preserve the signed-in Settings screen');
  }
  checks.signOutConfirmation = true;
  checks.vqa005 = { dialogOpened: true, cancelVisible: true, confirmVisible: true, stayedSignedIn: true, screenshot };
}

async function measureLessonRest(page) {
  // Match V13F's course-to-lesson entry and same-session lesson revisit.
  await navigate(page, `/course/${courseId}`);
  await page.getByTestId('course-primary-cta').waitFor();
  await page.waitForTimeout(500);

  const gets = new Map();
  const reportKey = randomBytes(32);
  const steps = [
    { from: 'course-detail', to: lessonOne, open: () => navigate(page, `${lessonOne}?courseId=${courseId}`), settleMs: 450 },
    { from: lessonOne, to: lessonTwo, open: () => page.getByTestId('lesson-next-btn').click(), settleMs: 1800 },
    { from: lessonTwo, to: lessonOne, open: () => page.getByTestId('lesson-prev-btn').click(), settleMs: 1800 },
  ];
  const trackGet = (request) => {
    const rawUrl = request.url();
    const url = new URL(rawUrl);
    if (url.hostname === hosted && url.pathname.startsWith('/rest/v1/') && request.method() === 'GET') {
      gets.set(rawUrl, (gets.get(rawUrl) || 0) + 1);
    }
  };
  page.on('request', trackGet);
  try {
    for (const step of steps) {
      await step.open();
      await page.waitForURL((url) => url.pathname === step.to);
      await page.getByTestId('lesson-screen').waitFor();
      await page.waitForTimeout(step.settleMs);
    }
  } finally {
    page.off('request', trackGet);
    const counted = [...gets];
    const repeated = counted.filter(([, count]) => count > 1);
    checks.lessonRest = {
      scope: 'All hosted REST GETs during one SPA session',
      steps: steps.map(({ from, to, settleMs }) => ({ from, to, settleMs })),
      gets: counted.reduce((total, [, count]) => total + count, 0),
      duplicates: repeated.reduce((total, [, count]) => total + count - 1, 0),
      // The fragment distinguishes exact requests whose redacted URLs look alike.
      duplicateUrls: repeated.map(([url]) => sanitizeRestUrl(url, reportKey)),
    };
  }
}

async function run(page, context, setStage) {
  setStage('login');
  await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => {
    const root = document.getElementById('root') || document.body;
    return Boolean(root && root.children.length > 0);
  }, { timeout: 15000 }).catch(() => undefined);
  await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
  await fillLogin(page, process.env.BEUN_QA_STUDENT_EMAIL, process.env.BEUN_QA_STUDENT_PASSWORD);
  await page.waitForURL('**/home');
  await page.getByTestId('home-notifications-button').waitFor();
  checks.studentLogin = true;

  setStage('lesson-rest');
  await measureLessonRest(page);

  setStage('settings-signout');
  await verifySignOutConfirmation(page);

  setStage('explore-offline');
  await navigate(page, '/explore');
  const courses = page.locator('[data-testid^="explore-course-"]');
  await courses.first().waitFor();
  const online = await courses.count();
  try {
    await context.setOffline(true);
    await page.getByTestId('explore-offline-banner').waitFor({ timeout: 10000 });
    checks.offlineCatalog = { online, cached: await courses.count(), banner: true };
  } finally {
    await context.setOffline(false);
  }
  await page.getByTestId('explore-offline-banner').waitFor({ state: 'hidden' });
  checks.offlineCatalog.recovered = await courses.count();

  setStage('session-refresh');
  await navigate(page, '/settings');
  await page.getByTestId('settings-sign-out-button').waitFor({ state: 'visible' });
  const expiryChanged = await page.evaluate((host) => {
    const key = `sb-${host.split('.')[0]}-auth-token`;
    const stored = localStorage.getItem(key);
    if (!stored) return false;
    const session = JSON.parse(stored);
    if (typeof session.expires_at !== 'number') return false;
    session.expires_at = 1;
    localStorage.setItem(key, JSON.stringify(session));
    return true;
  }, hosted);
  if (expiryChanged) {
    const refresh = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.hostname === hosted && url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token';
    }, { timeout: 15000 });
    const [response] = await Promise.all([refresh, page.reload()]);
    await page.getByTestId('settings-sign-out-button').waitFor();
    checks.sessionRefresh = { status: response.status(), restored: true };
  } else {
    checks.sessionRefresh = { status: 'NOT_RUN_STORAGE_FORMAT' };
  }
}

async function main() {
  loadEnv('.env.qa.local');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  if (!process.env.BEUN_QA_STUDENT_EMAIL || !process.env.BEUN_QA_STUDENT_PASSWORD) {
    const evidence = {
      origin,
      generatedAt: new Date().toISOString(),
      failure: 'BLOCKED_CREDENTIAL',
      failureStage: 'preflight',
      failureMessage: 'Missing BEUN_QA_STUDENT_EMAIL or BEUN_QA_STUDENT_PASSWORD in environment or .env.qa.local',
      checks,
    };
    fs.writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence));
    process.exitCode = 1;
    return;
  }

  const { chromium } = resolvePlaywright();
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let failure = null;
  let failureStage = null;
  let failureMessage = null;
  let currentStage = 'init';
  const setStage = (stage) => { currentStage = stage; };
  try {
    await run(page, context, setStage);
    currentStage = 'assertions';
    if (!checks.lessonRest.gets || checks.lessonRest.duplicates ||
        checks.offlineCatalog.cached !== checks.offlineCatalog.online ||
        checks.offlineCatalog.recovered !== checks.offlineCatalog.online ||
        !checks.signOutConfirmation || checks.sessionRefresh.status !== 200) {
      failure = 'ASSERTION';
      failureStage = 'assertions';
      failureMessage = 'One or more hosted smoke assertions failed';
    }
  } catch (error) {
    failure = (error && error.name) || 'Error';
    failureStage = currentStage;
    failureMessage = sanitizeErrorMessage(error && error.message ? error.message : error);
  } finally {
    await browser.close();
  }
  const evidence = { origin, generatedAt: new Date().toISOString(), failure, failureStage, failureMessage, checks };
  fs.writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify(evidence));
  if (failure) process.exitCode = 1;
}

module.exports = { fillLogin, loadEnv, navigate, resolvePlaywright };

if (require.main === module) {
  main().catch((err) => {
    console.error(`FATAL: ${sanitizeErrorMessage(err && err.message ? err.message : err)}`);
    process.exitCode = 1;
  });
}
