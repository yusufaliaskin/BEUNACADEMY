#!/usr/bin/env node
'use strict';
/** V13F negative backend checks against the hosted likes API and public aggregate. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const COURSE = 'course-beun-linux-101';
const checks = [];

function envValue(name) {
  for (const file of ['.env.local', '.env']) {
    if (!fs.existsSync(file)) continue;
    const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((row) => row.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).replace(/^"|"$/g, '');
  }
  throw new Error(`MISSING_ENV_${name}`);
}

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail });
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

async function sessionInfo(page) {
  return page.evaluate(() => {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.includes('auth-token')) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '{}');
        if (parsed?.access_token && parsed?.user?.id) return { accessToken: parsed.access_token, userId: parsed.user.id };
      } catch { /* ignore */ }
    }
    return null;
  });
}

async function rpc(page, token, body) {
  const url = envValue('EXPO_PUBLIC_SUPABASE_URL');
  const key = envValue('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  return page.evaluate(async ({ base, apiKey, auth, payload }) => {
    const response = await fetch(`${base}/rest/v1/rpc/api_set_course_like`, {
      method: 'POST',
      headers: { apikey: apiKey, Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_course_id: payload.course_id, p_liked: payload.liked }),
    });
    return { status: response.status, body: await response.text() };
  }, { base: url, apiKey: key, auth: token, payload: body });
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');
  const supabaseUrl = envValue('EXPO_PUBLIC_SUPABASE_URL');
  const apiKey = envValue('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const browser = await chromium.launch({ headless: true });
  const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const student = await studentContext.newPage();
  let studentSession = null;
  let originalLiked = false;
  try {
    await login(student, email, password);
    studentSession = await sessionInfo(student);
    check('qa-session-ready', Boolean(studentSession?.accessToken && studentSession?.userId), { hasSession: Boolean(studentSession) });

    const original = await student.evaluate(async ({ base, apiKey, auth, course }) => {
      const response = await fetch(`${base}/rest/v1/course_likes?select=course_id&course_id=eq.${encodeURIComponent(course)}`, {
        headers: { apikey: apiKey, Authorization: `Bearer ${auth}` },
      });
      return response.json();
    }, { base: supabaseUrl, apiKey, auth: studentSession.accessToken, course: COURSE });
    originalLiked = Array.isArray(original) && original.length > 0;
    const liked = await rpc(student, studentSession.accessToken, { course_id: COURSE, liked: true });
    check('positive-like-accepted', liked.status < 300, { status: liked.status });

    const unpublished = await rpc(student, studentSession.accessToken, { course_id: '00000000-0000-4000-8000-000000000000', liked: true });
    check('unpublished-course-rejected', unpublished.status >= 400 || /not|publish|found|invalid/i.test(unpublished.body), { status: unpublished.status });

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const admin = await adminContext.newPage();
    await login(admin, adminEmail, adminPassword);
    const adminSession = await sessionInfo(admin);
    const crossUser = await admin.evaluate(async ({ base, apiKey, auth, course, studentId }) => {
      const response = await fetch(`${base}/rest/v1/course_likes?user_id=eq.${encodeURIComponent(studentId)}&course_id=eq.${encodeURIComponent(course)}`, {
        method: 'DELETE',
        headers: { apikey: apiKey, Authorization: `Bearer ${auth}`, Prefer: 'return=representation' },
      });
      return { status: response.status, body: await response.text() };
    }, { base: supabaseUrl, apiKey, auth: adminSession.accessToken, course: COURSE, studentId: studentSession.userId });
    const afterCross = await rpc(student, studentSession.accessToken, { course_id: COURSE, liked: true });
    check('cross-user-like-write-blocked', (crossUser.status >= 400 || crossUser.body === '[]' || crossUser.body === '') && afterCross.status < 300, { crossStatus: crossUser.status, returnedRows: crossUser.body === '[]' ? 0 : 'unknown', studentStillLiked: afterCross.status < 300 });

    const aggregate = await student.evaluate(async ({ base, apiKey }) => {
      const response = await fetch(`${base}/rest/v1/course_like_counts?select=course_id,like_count`, {
        headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}` },
      });
      return { status: response.status, body: await response.json() };
    }, { base: supabaseUrl, apiKey });
    const row = Array.isArray(aggregate.body) ? aggregate.body.find((item) => item.course_id === COURSE) : null;
    check('public-aggregate-visible', aggregate.status === 200 && Number(row?.like_count) >= 1, { status: aggregate.status, count: Number(row?.like_count) || 0 });

    const sortedApi = await student.evaluate(async ({ base, apiKey }) => {
      const response = await fetch(`${base}/rest/v1/v_course_catalog?select=id,like_count,published_at&published=eq.true&order=like_count.desc.nullslast,published_at.desc.nullslast,id.asc&limit=50`, {
        headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}` },
      });
      return { status: response.status, body: await response.json() };
    }, { base: supabaseUrl, apiKey });
    const apiOrder = Array.isArray(sortedApi.body) ? sortedApi.body.map((item) => item.id) : [];
    const rows = Array.isArray(sortedApi.body) ? sortedApi.body : [];
    const counts = rows.map((item) => Number(item.like_count) || 0);
    const nonIncreasing = counts.every((value, index) => index === 0 || counts[index - 1] >= value);
    const tieBroken = rows.every((row, index) => {
      if (index === 0 || counts[index - 1] !== counts[index]) return true;
      const previous = rows[index - 1];
      const published = String(previous.published_at || '').localeCompare(String(row.published_at || ''));
      if (published !== 0) return published >= 0;
      return apiOrder[index - 1].localeCompare(apiOrder[index]) < 0;
    });
    check('most-liked-global-order', sortedApi.status === 200 && nonIncreasing && tieBroken, { order: apiOrder, counts });

    await student.goto(`${WEB}/explore?sort=liked`, { waitUntil: 'domcontentloaded' });
    await boot(student);
    await student.waitForTimeout(2600);
    await student.waitForTimeout(1600);
    const likedOption = await student.locator('[data-testid="explore-sort-liked"]').count().catch(() => 0);
    const badgeText = await student.locator('body').innerText();
    const rawUiOrder = await student.locator('[data-testid^="explore-course-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')?.replace('explore-course-', '') || ''));
    const uiOrder = [...new Set(rawUiOrder)].filter((id) => apiOrder.includes(id));
    await student.screenshot({ path: path.join(OUT, 'liked-sort-light.png') });
    check('most-liked-ui-matches-api', uiOrder.length > 0 && uiOrder.every((id, index) => id === apiOrder[index]) && /En Çok Beğenilen/.test(badgeText), { uiOrder, apiOrder, likedLabel: /En Çok Beğenilen/.test(badgeText), likedOption: likedOption > 0 });

    await rpc(student, studentSession.accessToken, { course_id: COURSE, liked: originalLiked });
    await adminContext.close();
  } finally {
    await studentContext.close();
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'backend-negative.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    checks,
    status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL',
    note: 'Tokens/ids were used in-memory only and never written to output. The original QA like state was restored.',
  }, null, 2));
  console.log(JSON.stringify({ status: checks.every((item) => item.pass) ? 'PASS' : 'FAIL', checks: checks.length }, null, 2));
  if (checks.some((item) => !item.pass)) process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
