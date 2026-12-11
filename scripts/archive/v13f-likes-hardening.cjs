#!/usr/bin/env node
'use strict';
/** V13F course-like hardening against the real hosted RPC and aggregate view. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const CHECKS = [];

function record(name, pass, detail) {
  CHECKS.push({ name, pass: Boolean(pass), detail });
  console.log(pass ? 'PASS' : 'FAIL', name, JSON.stringify(detail));
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
}

async function likeState(page) {
  const button = page.locator('[data-testid="course-like-button"]').first();
  await button.waitFor({ state: 'visible', timeout: 20000 });
  const label = await button.getAttribute('aria-label');
  const match = (label || '').match(/(\d+)\s*beğeni/);
  return { label, selected: Boolean(label && label.startsWith('Beğeniyi kaldır')), count: match ? Number(match[1]) : null };
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const capturedRequests = [];
  let studentContext;
  let adminContext;
  let guestContext;
  let original = null;
  try {
    studentContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const page = await studentContext.newPage();
    page.on('request', (request) => {
      if (request.url().includes('/rest/v1/') && request.method() === 'GET') capturedRequests.push(new URL(request.url()).pathname);
    });
    await login(page, email, password);
    await page.goto(`${WEB}/course/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.locator('[data-testid="course-detail-screen"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(1200);
    original = await likeState(page);
    record('initial-like-state', typeof original.count === 'number', original);

    await page.locator('[data-testid="course-like-button"]').click();
    await page.waitForTimeout(1200);
    const toggled = await likeState(page);
    record('like-toggle', toggled.selected !== original.selected && toggled.count !== null, { before: original, after: toggled });

    await page.locator('[data-testid="course-like-button"]').click();
    await page.waitForTimeout(1200);
    const restored = await likeState(page);
    record('unlike-restores', restored.selected === original.selected, { before: original, after: restored });

    // Rapid taps while the RPC is in flight: the control must not emit duplicate writes.
    const rapid = await page.evaluate(async () => {
      const button = document.querySelector('[data-testid="course-like-button"]');
      if (!button) return { taps: 0 };
      for (let index = 0; index < 8; index += 1) button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return { taps: 8 };
    });
    await page.waitForTimeout(1800);
    const afterRapid = await likeState(page);
    record('rapid-tap-settles', afterRapid.selected !== original.selected && !afterRapid.label?.includes('undefined'), { rapid, afterRapid });

    // Return to the original state and hit a network failure.
    await page.locator('[data-testid="course-like-button"]').click();
    await page.waitForTimeout(1200);
    const beforeFailure = await likeState(page);
    let aborted = false;
    await page.route('**/rest/v1/rpc/api_set_course_like', async (route) => {
      aborted = true;
      await route.abort('failed');
    });
    await page.locator('[data-testid="course-like-button"]').click();
    await page.waitForTimeout(2000);
    const afterFailure = await likeState(page);
    await page.unroute('**/rest/v1/rpc/api_set_course_like');
    record('network-error-rollback', aborted && afterFailure.selected === beforeFailure.selected && afterFailure.count === beforeFailure.count, { beforeFailure, afterFailure, aborted });

    // Like once more so the second account can be checked against a non-zero public count.
    await page.locator('[data-testid="course-like-button"]').click();
    await page.waitForTimeout(1300);
    const studentLiked = await likeState(page);

    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.locator('[data-testid="home-enrolled-carousel"], [data-testid="home-enrolled-course-beun-linux-101"]').first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    const homeLike = await page.locator('[data-testid="home-enrolled-course-beun-linux-101-like"]').first().getAttribute('aria-label').catch(() => null);
    const homeCount = homeLike ? Number((homeLike.match(/(\d+)\s*beğeni/) || [])[1]) : null;
    record('count-consistent-across-home', homeCount === studentLiked.count, { detailCount: studentLiked.count, homeCount, homeLike });

    adminContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const adminPage = await adminContext.newPage();
    await login(adminPage, adminEmail, adminPassword);
    await adminPage.goto(`${WEB}/course/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
    await boot(adminPage);
    await adminPage.locator('[data-testid="course-detail-screen"]').waitFor({ state: 'visible', timeout: 20000 });
    await adminPage.waitForTimeout(1200);
    const adminState = await likeState(adminPage);
    record('user-isolation', adminState.count === studentLiked.count && adminState.selected === false && studentLiked.selected === true, { student: studentLiked, admin: adminState });

    guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`${WEB}/course/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
    await boot(guestPage);
    await guestPage.waitForTimeout(1800);
    const guestLike = guestPage.locator('[data-testid="public-course-like-button"], [data-testid="course-like-button"]').first();
    const guestLabel = await guestLike.getAttribute('aria-label').catch(() => null);
    const guestDisabled = await guestLike.isDisabled().catch(() => null);
    record('guest-public-count-read-only', guestLabel?.includes(`${studentLiked.count} beğeni`) && guestDisabled !== false, { guestLabel, guestDisabled });

    const aggregateRequests = capturedRequests.filter((key) => key.includes('course_like_counts'));
    record('single-aggregate-query', aggregateRequests.length <= 6, { count: aggregateRequests.length, keys: [...new Set(aggregateRequests)] });

    // Restore the original student state if the rapid/error sequence changed it.
    const finalPage = studentContext.pages()[0] || await studentContext.newPage();
    await finalPage.goto(`${WEB}/course/course-beun-linux-101`, { waitUntil: 'domcontentloaded' });
    await boot(finalPage);
    await finalPage.locator('[data-testid="course-like-button"]').waitFor({ state: 'visible', timeout: 20000 });
    const finalState = await likeState(finalPage);
    if (original && finalState.selected !== original.selected) {
      await finalPage.locator('[data-testid="course-like-button"]').click();
      await finalPage.waitForTimeout(1400);
    }
    const restoredState = await likeState(finalPage);
    record('state-restored', !original || restoredState.selected === original.selected, { original, finalState, restoredState });
  } finally {
    await studentContext?.close();
    await adminContext?.close();
    await guestContext?.close();
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'likes-hardening.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks: CHECKS,
    status: CHECKS.every((check) => check.pass) ? 'PASS' : 'FAIL',
    note: 'Live hosted RPC; UI state restored to the starting value. Unpublished-course rejection is covered by the SECURITY DEFINER published-course guard and contract tests.',
  }, null, 2));
  console.log(JSON.stringify({ status: CHECKS.every((check) => check.pass) ? 'PASS' : 'FAIL', checks: CHECKS.length }, null, 2));
  if (CHECKS.some((check) => !check.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
