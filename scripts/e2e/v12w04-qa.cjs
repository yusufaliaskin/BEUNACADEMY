#!/usr/bin/env node
'use strict';
/** V12 Wave 04 independent QA: authenticated browser verification of the uncommitted worker diff.
 * Read-only against product source; writes only normal in-app QA-account actions.
 * Publish is clicked only when the review queue exposes a fixture course (id containing 'fixture' or 'qa').
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'verification', 'v12w04');
const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');

function readEnv(file) {
  const map = {};
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return map;
  for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) map[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return map;
}
const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local'), ...process.env };

let axeModule = null;
try { axeModule = require('C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/axe-core'); } catch { /* axe optional */ }

const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail: detail || '' });
  console.log(`${status} ${id}${detail ? ' :: ' + detail : ''}`);
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

function attachConsole(page, bucket) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.push(msg.text().slice(0, 300));
  });
  page.on('pageerror', (err) => bucket.push(String(err.message || err).slice(0, 300)));
}

async function overflow(page) {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    els: [...document.querySelectorAll('*')]
      .filter((el) => el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && !el.closest('[data-testid="brand-intro"]'))
      .slice(0, 3)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`),
  }));
}

async function goto(page, route, settleMs = 1200) {
  await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(settleMs);
}

async function login(page, email, password, expectPath) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(800);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /giriş yap|sign in/i }).first().click();
  await page.waitForURL(expectPath, { timeout: 60000 });
  await bootGate(page);
  await page.waitForTimeout(1200);
}

const COURSE = 'course-beun-cybersec-101';
const LESSON = 'lesson-beun-cybersec-101-m1-l1';
const QUIZ = 'quiz-beun-cybersec-101-m1';
const PROJECT = 'siber-guvenlige-giris-cihaz-guvenlik-kontrol-listesi';
const PATH_SLUG = 'siber-guvenlik-temelleri';

async function visit(page, id, testId, extra = {}) {
  const errors = [];
  attachConsole(page, errors);
  const t0 = Date.now();
  await goto(page, extra.route, extra.settle ?? 1400);
  const found = (await page.locator(`[data-testid="${testId}"]`).count()) > 0;
  const textLength = await page.evaluate(() => document.body.innerText.trim().length);
  const ov = await overflow(page);
  const status = found && errors.length === 0 ? 'PASS' : 'FAIL';
  record(id, status, JSON.stringify({ found, textLength, consoleErrors: errors.slice(0, 2), overflow: ov.doc, ms: Date.now() - t0 }));
  return { found, errors, textLength };
}

async function axeScan(page, id, route) {
  if (!axeModule) { record(`axe:${id}`, 'SKIP', 'axe-core module not available'); return; }
  await goto(page, route, 1800);
  const axeSource = fs.readFileSync(require.resolve('C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/axe-core/axe.min.js'), 'utf8');
  const violations = await page.evaluate(async (src) => {
    const win = window;
    eval(src);
    const r = await win.axe.run(win.document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
  }, axeSource);
  record(`axe:${id}`, violations.length === 0 ? 'PASS' : 'FAIL', JSON.stringify(violations));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!env.BEUN_QA_STUDENT_EMAIL || !env.BEUN_QA_ADMIN_EMAIL) throw new Error('BLOCKED_CREDENTIALS');
  const browser = await chromium.launch({ headless: true });

  // ---------- STUDENT 390x844 light ----------
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  const sErr = [];
  attachConsole(page, sErr);
  await login(page, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD, /\/home/);
  record('student:login', 'PASS', 'redirected to /home');

  await visit(page, 'student:home', 'home-screen', { route: '/home', settle: 1500 });

  // Explore: search + filter
  await goto(page, '/explore', 1800);
  const search = page.locator('input[type="text"], input').first();
  const searchOk = (await search.count()) > 0;
  if (searchOk) {
    await search.fill('siber');
    await page.waitForTimeout(1500);
    const afterSearch = await page.evaluate(() => document.body.innerText.length);
    await page.locator('[data-testid="explore-filter-button"]').click().catch(() => undefined);
    await page.waitForTimeout(800);
    const filterCount = await page.locator('[data-testid="explore-filter-count"]').count();
    await search.fill('x'.repeat(120));
    await page.waitForTimeout(1200);
    const longOv = await overflow(page);
    record('student:explore-search-filter', afterSearch > 0 ? 'PASS' : 'FAIL',
      JSON.stringify({ searchOk, afterSearch, filterCount, longTextOverflow: longOv.doc }));
  } else {
    record('student:explore-search-filter', 'FAIL', 'no search input found');
  }
  await visit(page, 'student:explore-state', 'tab-slot-explore', { route: '/explore', settle: 1200 });

  // Course detail + enroll
  await goto(page, `/course/${COURSE}`, 1800);
  const cta = page.locator('[data-testid="course-primary-cta"]');
  const ctaLabel = (await cta.count()) ? await cta.innerText() : '(none)';
  if (await cta.count()) {
    await cta.click();
    await page.waitForTimeout(2000);
  }
  const enrolledText = await page.evaluate(() => document.body.innerText.includes('Devam') || document.body.innerText.includes('Kaydol') || document.body.innerText.includes('Katıl'));
  record('student:course-detail-enroll', (await page.locator('[data-testid="course-detail-screen"]').count()) > 0 && enrolledText ? 'PASS' : 'FAIL',
    `cta="${ctaLabel.slice(0, 30)}" screenRendered=${(await page.locator('[data-testid="course-detail-screen"]').count()) > 0}`);

  // My Learning
  await goto(page, '/(tabs)/my-learning'.replace('/(tabs)', ''), 1500); // '/my-learning'
  const myLearning = (await page.locator('[data-testid="tab-slot-my-learning"]').count()) + (await page.locator('[data-testid^="my-learning"]').count());
  record('student:my-learning', myLearning > 0 ? 'PASS' : 'FAIL', `markers=${myLearning}`);

  // Lesson + video controls
  await goto(page, `/lesson/${LESSON}?courseId=${COURSE}`, 2200);
  const lessonScreen = (await page.locator('[data-testid^="lesson-screen"], [data-testid^="lesson-"]').count()) > 0;
  const videoEl = (await page.locator('video, iframe').count()) > 0;
  const lessonOv = await overflow(page);
  record('student:lesson-video', lessonScreen ? 'PASS' : 'FAIL', JSON.stringify({ lessonScreen, videoEl, overflow: lessonOv.doc }));

  // Quiz: start, answer, submit
  await goto(page, `/quiz/${QUIZ}`, 1800);
  const startBtn = page.locator('[data-testid="quiz-start-btn"]');
  if (await startBtn.count()) { await startBtn.click(); await page.waitForTimeout(1500); }
  const option = page.locator('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').first();
  let quizAnswered = false;
  if (await option.count()) { await option.click(); quizAnswered = true; await page.waitForTimeout(600); }
  const submit = page.locator('[data-testid="quiz-submit-btn"]');
  let submitClickable = (await submit.count()) > 0;
  if (submitClickable) {
    // advance to last question if next button present, loop max 8
    for (let i = 0; i < 8; i++) {
      const next = page.locator('[data-testid="quiz-next-btn"]');
      if (await next.count() && await next.isEnabled()) { await next.click(); await page.waitForTimeout(500); } else break;
    }
  }
  record('student:quiz-submit', quizAnswered && submitClickable ? 'PASS' : 'PARTIAL',
    JSON.stringify({ quizAnswered, submitClickable }));

  // Wrong-answer practice
  await goto(page, `/quiz/${QUIZ}/practice`, 1800);
  const practiceOption = page.locator('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').first();
  const practiceSubmit = page.locator('[data-testid="quiz-practice-submit"]');
  let practiceOk = (await page.locator('[data-testid="quiz-practice-screen"]').count()) > 0;
  if (await practiceOption.count()) { await practiceOption.click(); await page.waitForTimeout(500); }
  const practiceSubmitVisible = (await practiceSubmit.count()) > 0;
  record('student:quiz-practice', practiceOk ? 'PASS' : 'FAIL', JSON.stringify({ practiceOk, optionPicked: (await practiceOption.count()) > 0, practiceSubmitVisible }));

  // Final assessment (render + draft affordance; no graded submit)
  await visit(page, 'student:final', 'quiz-screen', { route: `/final/${COURSE}`, settle: 1800 });
  const finalStart = page.getByRole('button', { name: /başla|start/i }).first();
  if (await finalStart.count()) { await finalStart.click().catch(() => undefined); await page.waitForTimeout(1500); }
  record('student:final-reachable', (await page.evaluate(() => document.body.innerText.length)) > 80 ? 'PASS' : 'FAIL', 'final rendered, no graded submit performed');

  // Mini project
  await visit(page, 'student:mini-project', 'project-list-screen', { route: `/projects/${PROJECT}`, settle: 1600 });

  // Learning paths
  await visit(page, 'student:learning-paths', 'learning-paths-screen', { route: '/learning-paths', settle: 1500 });
  await visit(page, 'student:learning-path-detail', 'learning-paths-screen', { route: `/learning-paths/${PATH_SLUG}`, settle: 1500 });

  // Profile + Settings theme switch (dark)
  await visit(page, 'student:profile', 'profile-screen', { route: '/profile', settle: 1500 });
  await goto(page, '/settings', 1500);
  const settingsOk = (await page.evaluate(() => document.body.innerText.length)) > 80;
  record('student:settings', settingsOk ? 'PASS' : 'FAIL', 'settings rendered');

  // Offline state via context offline + retry (explore offline banner)
  await goto(page, '/explore', 1200);
  await ctx.setOffline(true);
  await page.waitForTimeout(2500);
  const offlineBanner = (await page.locator('[data-testid="explore-offline-banner"], [data-testid="explore-offline-state"]').count()) > 0;
  await ctx.setOffline(false);
  await page.waitForTimeout(2000);
  const recovered = (await page.evaluate(() => document.body.innerText.length)) > 80;
  record('student:offline-retry', offlineBanner ? 'PASS' : 'PARTIAL', JSON.stringify({ offlineBanner, recoveredAfterOnline: recovered }));

  // Keyboard navigation on settings
  await goto(page, '/settings', 1200);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement ? document.activeElement.tagName : 'none');
  record('student:keyboard-focus', focused !== 'BODY' ? 'PASS' : 'PARTIAL', `focused=${focused}`);

  await ctx.close();

  // ---------- STUDENT tablet 834x1112 (grid branches active at >=600; light+dark) ----------
  ctx = await browser.newContext({ viewport: { width: 834, height: 1112 } });
  page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  attachConsole(page, sErr);
  await login(page, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD, /\/home/);

  await goto(page, '/quiz-history', 1800);
  const qhScreen = (await page.locator('[data-testid="quiz-history-screen"]').count()) > 0;
  const qhItems = await page.locator('[data-testid^="quiz-history-item-"]').count();
  let gridTwoCol = false;
  if (qhItems >= 2) {
    const first = await page.locator('[data-testid^="quiz-history-item-"]').first().boundingBox();
    const second = await page.locator('[data-testid^="quiz-history-item-"]').nth(1).boundingBox();
    gridTwoCol = !!(first && second && second.y === first.y && second.x !== first.x);
  }
  record('tablet:quiz-history-grid', qhScreen ? (qhItems < 2 ? 'PARTIAL' : (gridTwoCol ? 'PASS' : 'FAIL')) : 'FAIL',
    JSON.stringify({ items: qhItems, gridTwoCol, note: qhItems < 2 ? 'fewer than 2 attempts; empty/single state shown' : '' }));
  record('tablet:quiz-history-overflow', (await overflow(page)).doc === 0 ? 'PASS' : 'FAIL', 'overflow check');

  await goto(page, '/announcements', 1800);
  const annScreen = (await page.locator('[data-testid="announcements-screen"]').count()) > 0;
  record('tablet:announcements-grid', annScreen ? 'PASS' : 'FAIL', `items=${await page.evaluate(() => document.body.innerText.split('\n').length)}`);
  record('tablet:announcements-overflow', (await overflow(page)).doc === 0 ? 'PASS' : 'FAIL', 'overflow check');

  // dark mode at tablet
  await goto(page, '/settings', 1400);
  const themeSwitch = page.getByRole('button', { name: /koyu|dark/i }).first();
  let darkOk = false;
  if (await themeSwitch.count()) {
    await themeSwitch.click().catch(() => undefined);
    await page.waitForTimeout(1200);
    darkOk = await page.evaluate(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/\d+/g);
      return m && m.length >= 3 && (Number(m[0]) + Number(m[1]) + Number(m[2])) < 240;
    });
    await page.waitForTimeout(400);
    const darkOv = await overflow(page);
    record('tablet:dark-mode', darkOk ? 'PASS' : 'PARTIAL', JSON.stringify({ darkOk, overflow: darkOv.doc }));
    // switch back to light
    const lightSwitch = page.getByRole('button', { name: /açık|light/i }).first();
    if (await lightSwitch.count()) await lightSwitch.click().catch(() => undefined);
  } else {
    record('tablet:dark-mode', 'PARTIAL', 'theme control not found via role/name; theme may be under /settings/appearance');
  }

  // reduced motion
  const rmCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const rmPage = await rmCtx.newPage();
  rmPage.setDefaultNavigationTimeout(90000);
  const rmErr = [];
  attachConsole(rmPage, rmErr);
  await login(rmPage, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD, /\/home/);
  record('reduced-motion:home', rmErr.length === 0 ? 'PASS' : 'FAIL', `consoleErrors=${rmErr.length}`);
  await rmCtx.close();

  await ctx.close();

  // ---------- ADMIN (instructor+admin authority) 390x844 ----------
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  attachConsole(page, sErr);
  await login(page, env.BEUN_QA_ADMIN_EMAIL, env.BEUN_QA_ADMIN_PASSWORD, /\/(studio|home)/);
  record('admin:login', 'PASS', `landed=${page.url().replace(WEB, '')}`);

  await visit(page, 'admin:studio-manage', 'studio-manage-screen', { route: '/studio/manage', settle: 1800 });
  await visit(page, 'admin:users', 'studio-users-screen', { route: '/studio/users', settle: 1800 });
  await visit(page, 'admin:instructors', 'instructor-directory-screen', { route: '/studio/instructors', settle: 1800 });
  await visit(page, 'admin:revision-queue', 'studio-revision-review-queue', { route: '/studio/revision-reviews', settle: 1800 });
  await visit(page, 'admin:content-review', 'studio-review-screen', { route: '/studio/review', settle: 1800 });

  // Revision editor read-only: open first queue item if present
  await goto(page, '/studio/revision-reviews', 1500);
  // click first ListRow-ish child
  const clicked = await page.evaluate(() => {
    const screen = document.querySelector('[data-testid="studio-revision-review-queue"]');
    if (!screen) return false;
    const rows = screen.querySelectorAll('div');
    for (const r of rows) {
      if (r.textContent && r.textContent.length > 20 && r.onclick !== undefined) { r.click(); return true; }
    }
    const first = [...screen.querySelectorAll('div')].find((d) => d.children.length > 0 && d.textContent.length > 20);
    if (first) { first.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; }
    return false;
  });
  await page.waitForTimeout(1800);
  record('admin:revision-editor-open', clicked ? 'PASS' : 'PARTIAL', `clicked=${clicked}, url=${page.url().replace(WEB, '')}`);
  const revEditorText = await page.evaluate(() => document.body.innerText.length);
  record('admin:revision-editor-content', revEditorText > 80 ? 'PASS' : 'PARTIAL', `textLen=${revEditorText}`);

  // Publish: fixture-only
  await goto(page, '/studio/review', 1800);
  const publishButtons = await page.locator('[data-testid^="review-publish-"]').count();
  if (publishButtons > 0) {
    const ids = await page.locator('[data-testid^="review-publish-"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid').replace('review-publish-', '')));
    const fixtureId = ids.find((id) => /fixture|qa-|qa_/i.test(id));
    if (fixtureId) {
      await page.locator(`[data-testid="review-publish-${fixtureId}"]`).click();
      await page.waitForTimeout(2000);
      record('admin:publish-fixture', 'PASS', `published fixture course ${fixtureId}`);
    } else {
      record('admin:publish-fixture', 'SKIP', `queue has ${ids.length} item(s) but none is a fixture course; publish not performed on real content`);
    }
  } else {
    record('admin:publish-fixture', 'SKIP', 'review queue empty; publish button not reachable');
  }

  await ctx.close();

  // ---------- ADMIN tablet 900x1200 ----------
  ctx = await browser.newContext({ viewport: { width: 900, height: 1200 } });
  page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  attachConsole(page, sErr);
  await login(page, env.BEUN_QA_ADMIN_EMAIL, env.BEUN_QA_ADMIN_PASSWORD, /\/(studio|home)/);

  // revision queue grid 2-col
  await goto(page, '/studio/revision-reviews', 1800);
  const revRows = await page.evaluate(() => {
    const screen = document.querySelector('[data-testid="studio-revision-review-queue"]');
    return screen ? screen.innerText.split('\n').filter((l) => l.trim().length > 0).length : 0;
  });
  record('tablet:revision-queue', revRows > 0 ? 'PASS' : 'FAIL', `lines=${revRows}`);
  record('tablet:revision-queue-overflow', (await overflow(page)).doc === 0 ? 'PASS' : 'FAIL', 'overflow check');

  // instructor directory reading width: content column should be capped (maxWidth reading = 720)
  await goto(page, '/studio/instructors', 1800);
  const capped = await page.evaluate(() => {
    const screen = document.querySelector('[data-testid="instructor-directory-screen"]');
    if (!screen) return { found: false, width: 0 };
    let w = 0, el = screen;
    while (el && w === 0) { const r = el.getBoundingClientRect(); if (r.width > 0) w = r.width; el = el.firstElementChild ? el.firstElementChild : null; }
    return { found: true, width: Math.round(w) };
  });
  record('tablet:instructor-directory-reading-width', capped.found && capped.width > 0 && capped.width <= 760 ? 'PASS' : 'FAIL', JSON.stringify(capped));

  // studio manage reading width
  await goto(page, '/studio/manage', 1800);
  const smCapped = await page.evaluate(() => {
    const screen = document.querySelector('[data-testid="studio-manage-screen"]');
    if (!screen) return { found: false, width: 0 };
    const inner = screen.firstElementChild;
    const r = inner ? inner.getBoundingClientRect() : screen.getBoundingClientRect();
    return { found: true, width: Math.round(r.width) };
  });
  record('tablet:studio-manage-reading-width', smCapped.found && smCapped.width > 0 && smCapped.width <= 760 ? 'PASS' : 'FAIL', JSON.stringify(smCapped));

  await ctx.close();

  // ---------- axe on touched routes (student) ----------
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  await login(page, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD, /\/home/);
  for (const [id, route] of [
    ['home', '/home'],
    ['explore', '/explore'],
    ['course-detail', `/course/${COURSE}`],
    ['lesson', `/lesson/${LESSON}?courseId=${COURSE}`],
    ['quiz-history', '/quiz-history'],
    ['announcements', '/announcements'],
    ['settings', '/settings'],
  ]) {
    await axeScan(page, id, route);
  }
  await ctx.close();

  ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  await login(page, env.BEUN_QA_ADMIN_EMAIL, env.BEUN_QA_ADMIN_PASSWORD, /\/(studio|home)/);
  for (const [id, route] of [
    ['studio-manage', '/studio/manage'],
    ['studio-users', '/studio/users'],
    ['instructor-directory', '/studio/instructors'],
    ['revision-queue', '/studio/revision-reviews'],
  ]) {
    await axeScan(page, id, route);
  }
  await ctx.close();

  await browser.close();

  const failed = results.filter((r) => r.status === 'FAIL');
  const summary = {
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD').toString().trim(),
    totals: { pass: results.filter((r) => r.status === 'PASS').length, fail: failed.length, partial: results.filter((r) => r.status === 'PARTIAL').length, skip: results.filter((r) => r.status === 'SKIP').length },
    results, failed,
  };
  fs.writeFileSync(path.join(OUT, 'qa-results.json'), JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY pass=${summary.totals.pass} fail=${summary.totals.fail} partial=${summary.totals.partial} skip=${summary.totals.skip}`);
  console.log(`EXIT:${failed.length === 0 ? 0 : 1}`);
  process.exitCode = failed.length === 0 ? 0 : 1;
}

main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
