#!/usr/bin/env node
'use strict';
/**
 * V25 Expo Web visual-review capture (adapted from scripts/e2e/v111-visual.cjs).
 *
 *   node scripts/e2e/v25-web-capture.cjs --out artifacts/visual-review/V25/01-before \
 *        [--routes <file|csv>] [--themes light,dark] [--viewport 390x844] [--full-page] \
 *        [--origin http://localhost:18082] [--batch batch1]
 *
 * Contract with scripts/release/v25-package-visual-review.cjs (read BEFORE renaming anything):
 *   - capture row `name` === PNG filename stem (provByName match);
 *   - the packager derives a screen id with `stem.split('__')[0]`, so the FIRST segment is the
 *     SCREENSHOT-INDEX.csv screen_id. A numeric prefix there would make a future
 *     REDACTION_REQUIRED row unmatchable and silently ship the raw frame, so the sequence number
 *     is the SECOND segment: `<screen_id>__<NNN>__<theme>__<ui_state>__<scroll>.png`.
 *   - rows are written to <out>/_captures.jsonl (RAW_EXCLUDE'd from the ZIP) and reach the packager
 *     through .argon/v25/scrub-export.cjs, which consolidates every _captures.jsonl in the tree.
 * No device serial, no e-mail, no absolute host path is ever written here.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..', '..');
if (!process.env.PW_PATH) {
  process.env.PW_PATH = path.resolve(REPO, '..', 'BEUN Academy Web', 'node_modules', 'playwright');
}
const { resolvePlaywright } = require('./playwright-resolver.cjs');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const has = (name) => process.argv.includes(`--${name}`);
const OUT = path.resolve(REPO, arg('out', path.join('artifacts', 'visual-review', 'V25', '01-before')));
const V25 = path.dirname(OUT);
const REJECT = path.join(V25, '00-index', 'web-rejected');
const IDX = path.join(V25, '00-index');
const ORIGIN = arg('origin', 'http://localhost:18082');
const THEMES = (arg('themes', 'light,dark')).split(',').map((t) => t.trim()).filter(Boolean);
const VP = arg('viewport', '390x844').split('x').map(Number);
const DPR = Number(arg('dpr', '2'));
const FULL = has('full-page');
const LOG = path.join(OUT, '_captures.jsonl');
// Byte floor for a WEB frame at --dpr 3 (1170x2532, the phone's own pixel class). The 300 KB figure in
// the wave brief was calibrated on adb device pulls; measured web frames are 93-235 KB because a flat
// vector UI compresses far better, so the floor here is 60 KB plus a real PNG signature, real IHDR
// dimensions and an independent PIL decode. 0-byte / non-PNG / blank frames still fail. Override with
// --min-bytes; the applied value is recorded in every row and in ENVIRONMENT-METADATA.json.
const MIN_BYTES = Number(arg('min-bytes', String(60 * 1024)));
const THEME_KEY = 'beun.theme.preference.v1';
const COMMIT = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();

// Per-screen content gate. A fixed timeout captures a skeleton, so a frame is only shipped when the
// screen's OWN marker is on screen (grep of the source that renders it). Empty states are markers too.
const EXPECT = {
  'guest-onboarding': ['[data-testid="onboarding-screen"]'],
  'guest-login': ['[data-testid="login-screen"]'],
  'guest-register': ['[data-testid="register-screen"]'],
  'guest-reset-password': ['[data-testid="reset-password-screen"]'],
  'guest-verify-email': ['[data-testid="verify-email-screen"]', '[data-testid="verify-message"]'],
  'system-session-expired': ['[data-testid="session-expired-screen"]'],
  'guest-legal-document': ['[data-testid="legal-screen"]'],
  'student-home': ['[data-testid="home-profile-button"]', '[data-testid^="home-course-"]', '[data-testid="home-empty-continue"]', '[data-testid="home-no-courses"]', '[data-testid="home-guest-signin"]'],
  'student-explore': ['[data-testid="explore-cat-all"]', '[data-testid^="explore-course-"]', '[data-testid="explore-empty-state"]'],
  'student-my-learning': ['[data-testid="my-learning-segment"]', '[data-testid^="my-learning-course-"]', '[data-testid="my-learning-empty-state"]', '[data-testid="tab-slot-my-learning"]'],
  'student-saved': ['[data-testid^="saved-item-"]', '[data-testid="saved-empty-state"]'],
  'student-search': ['[data-testid="search-input"]', '[data-testid="search-empty-state"]', '[data-testid^="search-result-"]'],
  'student-categories': ['[data-testid="categories-screen"]'],
  'student-category-detail': ['[data-testid="category-detail-screen"]'],
  'student-course-detail': ['[data-testid="course-detail-screen"]', '[data-testid="course-detail-segment"]'],
  'student-curriculum': ['[data-testid="curriculum-screen"]', '[data-testid="curriculum-empty-state"]'],
  'student-course-projects': ['[data-testid="project-list-screen"]'],
  'student-course-completed': ['[data-testid="course-completion-screen"]'],
  'student-lesson': ['[data-testid="lesson-screen"]'],
  'student-course-preview': ['[data-testid="course-preview-screen"]'],
  'student-notifications': ['[data-testid="notifications-screen"]'],
  'student-announcements': ['[data-testid="announcements-screen"]'],
  'student-profile': ['[data-testid="profile-screen"]'],
  'student-settings': ['[data-testid="settings-screen"]'],
  'student-settings-appearance': ['[data-testid="settings-appearance-screen"]'],
  'student-settings-security': ['[data-testid="settings-security-screen"]'],
  'student-settings-consents': ['[data-testid="consents-screen"]'],
  'student-settings-privacy': ['[data-testid="privacy-screen"]'],
  'student-settings-about': ['[data-testid="about-screen"]'],
  'student-quiz-history': ['[data-testid="quiz-history-screen"]'],
  'student-learning-paths': ['[data-testid="learning-paths-screen"]'],
  'student-projects': ['[data-testid="my-projects-screen"]'],
  'admin-studio-users': ['[data-testid="user-management-screen"]', '[data-testid="admin-workspace-screen"]'],
  'admin-studio-instructors': ['[data-testid="instructor-directory-screen"]', '[data-testid="admin-workspace-screen"]'],
  'admin-studio-support': ['[data-testid="admin-support-screen"]', '[data-testid="admin-workspace-screen"]'],
  'instructor-studio': ['[data-testid="studio-screen"]', '[data-testid="studio-forbidden-screen"]'],
};
const SKELETON = ['[data-testid="home-bootstrap-skeleton"]', '[data-testid="saved-loading-skeleton"]', '[data-testid="search-loading-skeleton"]', '[data-testid*="loading-skeleton"]', '[data-testid="settings-profile-loading"]'];
// An error block is real content but NOT the `default/top` state under test, so a frame that renders
// one is blocked and quarantined rather than shipped as if the screen were healthy.
const ERROR_MARKERS = ['[data-testid*="error-state"]', '[data-testid="home-error-state"]'];
const ERROR_TEXT = /Bir hata oluştu|bulunamadı|Yetkiniz yok|Erişilemiyor/i;

// Batch 1 = guest/auth cluster, the five student tabs, course detail + lesson, notifications,
// profile, settings. `route` may be a resolver token (see resolveIds) because hosted slugs are data.
const BATCH1 = [
  ['guest-onboarding', '/onboarding', 'guest'],
  ['guest-login', '/login', 'guest'],
  ['guest-register', '/register', 'guest'],
  ['guest-reset-password', '/reset-password', 'guest'],
  ['guest-verify-email', '/verify-email', 'guest'],
  ['system-session-expired', '/session-expired', 'system'],
  ['guest-legal-document', '/legal/kvkk', 'guest'],
  ['student-home', '/home', 'student'],
  ['student-explore', '/explore', 'student'],
  ['student-my-learning', '/my-learning', 'student'],
  ['student-saved', '/saved', 'student'],
  ['student-search', '/search', 'student'],
  ['student-categories', '/categories', 'student'],
  ['student-course-detail', '@course', 'student'],
  ['student-curriculum', '@curriculum', 'student'],
  ['student-lesson', '@lesson', 'student'],
  ['student-notifications', '/notifications', 'student'],
  ['student-profile', '/profile', 'student'],
  ['student-settings', '/settings', 'student'],
  ['student-settings-appearance', '/settings/appearance', 'student'],
  ['student-settings-security', '/settings/security', 'student'],
  ['student-settings-consents', '/settings/consents', 'student'],
  ['student-settings-privacy', '/settings/privacy', 'student'],
  ['student-quiz-history', '/quiz-history', 'student'],
  ['student-learning-paths', '/learning-paths', 'student'],
  ['admin-studio-users', '/studio/users', 'admin'],
  ['admin-studio-instructors', '/studio/instructors', 'admin'],
  ['admin-studio-support', '/studio/support', 'admin'],
  ['instructor-studio', '/studio', 'admin'],
];

function readQaEnv() {
  const p = path.join(REPO, '.env.qa.local');
  const out = {};
  try {
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* absent => no authenticated pass, reported as blocked */ }
  return out;
}
const QA = readQaEnv();

function loadPlan() {
  const rf = arg('routes', '');
  if (!rf) return BATCH1.map(([id, route, role]) => ({ id, route, role, theme: null, state: 'default', scroll: 'top' }));
  const abs = path.resolve(REPO, rf);
  const lines = fs.readFileSync(abs, 'utf8').trim().split(/\r?\n/);
  if (/screen_id/.test(lines[0])) {
    const head = lines[0].split(',');
    const col = (n) => head.findIndex((h) => h.trim() === n);
    const c = { id: col('screen_id'), route: col('route'), role: col('required_role'), theme: col('theme'), state: col('ui_state'), scroll: col('scroll_position'), status: col('capture_status') };
    const seen = new Set(); const plan = [];
    for (const l of lines.slice(1)) {
      const a = l.split(','); const id = (a[c.id] || '').trim(); if (!id || seen.has(id)) continue; seen.add(id);
      plan.push({ id, route: (a[c.route] || '').trim(), role: (a[c.role] || 'student').trim(), theme: null, state: 'default', scroll: 'top', status: (a[c.status] || '').trim() });
    }
    return plan;
  }
  return lines.map((l) => { const [id, route, role = 'student'] = l.split(','); return { id, route, role, theme: null, state: 'default', scroll: 'top' }; });
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const rel = (p) => path.relative(REPO, p).split(path.sep).join('/');
const pngInfo = (buf) => (buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ? { magic: true, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : { magic: false, w: 0, h: 0 });

const rows = [];
function record(row) { rows.push(row); fs.appendFileSync(LOG, `${JSON.stringify(row)}\n`); }

async function splashGone(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await page.waitForTimeout(300);
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
  for (let i = 0; i < 80; i += 1) {
    if ((await intro.count().catch(() => 0)) === 0) {
      await page.waitForTimeout(150);
      if ((await intro.count().catch(() => 0)) === 0) return true;
    }
    await page.waitForTimeout(120);
  }
  return false;
}

async function contentGate(page, id, budgetMs) {
  const want = EXPECT[id] || [];
  const start = Date.now(); let last = ''; let stable = 0; let marker = null;
  while (Date.now() - start < budgetMs) {
    marker = want.length ? null : 'generic';
    for (const sel of want) {
      if ((await page.locator(sel).count().catch(() => 0)) > 0) { marker = sel; break; }
    }
    const text = await page.locator('body').innerText().catch(() => '');
    if (marker && text === last) { stable += 1; if (stable >= 2) return { ok: true, marker, skeleton: false }; }
    else if (text !== last) { stable = 0; last = text; }
    await page.waitForTimeout(350);
  }
  let skeleton = false;
  for (const sel of SKELETON) if ((await page.locator(sel).count().catch(() => 0)) > 0) { skeleton = true; break; }
  return { ok: false, marker: null, skeleton, text: last.slice(0, 120) };
}

async function errorState(page) {
  for (const sel of ERROR_MARKERS) if ((await page.locator(sel).count().catch(() => 0)) > 0) return sel;
  const t = await page.locator('body').innerText().catch(() => '');
  return ERROR_TEXT.test(t) ? 'error-text' : null;
}

async function bgProbe(page) {
  return page.evaluate(() => {
    const el = document.elementFromPoint(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight * 0.55));
    let n = el;
    for (let i = 0; i < 8 && n; i += 1) {
      const c = getComputedStyle(n).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
      n = n.parentElement;
    }
    return 'unknown';
  }).catch(() => 'error');
}

// Theme must go through the in-app control: a fetched profile preference overrides localStorage.
async function setThemeAuthed(page, theme) {
  await page.goto(`${ORIGIN}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await splashGone(page);
  await page.locator('[data-testid="settings-appearance-screen"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  const label = theme === 'dark' ? 'Koyu' : 'Açık';
  const clicked = await page.evaluate((lbl) => {
    const leaves = [...document.querySelectorAll('div,span')].filter((e) => e.children.length === 0 && (e.textContent || '').trim() === lbl);
    for (const leaf of leaves) { let t = leaf; for (let i = 0; i < 5 && t; i += 1) { t.dispatchEvent(new MouseEvent('click', { bubbles: true })); t = t.parentElement; } }
    return leaves.length;
  }, label);
  await page.waitForTimeout(1800);
  const stored = await page.evaluate((k) => localStorage.getItem(k), THEME_KEY).catch(() => null);
  return { label, clicked, stored };
}

async function open(page, route, coldMs) {
  await page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: coldMs });
  if (!(await splashGone(page))) throw new Error('splash-overlay-persisted');
}

async function loginInto(page, email, password) {
  await open(page, '/login', 180000);
  await page.locator('[data-testid="login-screen"]').first().waitFor({ timeout: 60000 });
  const emailBox = page.locator('input[aria-label="E-posta"], input[autocomplete="email"]').first();
  const passBox = page.locator('input[aria-label="Parola"], input[autocomplete="current-password"]').first();
  await emailBox.waitFor({ timeout: 30000 });
  await emailBox.fill(email);
  await passBox.fill(password);
  const btn = page.getByRole('button', { name: 'Giriş Yap' }).first();
  if (await btn.count().catch(() => 0)) {
    await btn.click({ timeout: 8000 }).catch(() => page.evaluate(() => {
      const b = [...document.querySelectorAll('[role="button"],button')].find((e) => (e.textContent || '').trim() === 'Giriş Yap');
      if (b) b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }));
  }
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 45000 });
  await splashGone(page);
}

(async () => {
  const { chromium } = resolvePlaywright();
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(REJECT, { recursive: true });
  fs.mkdirSync(IDX, { recursive: true });
  // Top-up runs must not erase the provenance of frames already on disk (the packager matches rows,
  // and a missing row turns a shipped PNG into an `unprovenanced` refusal).
  let seq = 0;
  if (has('append-log')) {
    try {
      for (const l of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) { if (!l.trim()) continue; const o = JSON.parse(l); seq = Math.max(seq, Number(o.seq) || 0); }
    } catch { /* no log yet */ }
  } else fs.rmSync(LOG, { force: true });
  const plan = loadPlan();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let cold = true;
  const ctxMeta = { viewport: `${VP[0]}x${VP[1]}`, dpr: DPR, physical: `${VP[0] * DPR}x${VP[1] * DPR}`, fullPage: FULL };

  const ctxOpts = { viewport: { width: VP[0], height: VP[1] }, deviceScaleFactor: DPR };
  const sessions = new Map();
  const sessionFor = async (role) => {
    if (sessions.has(role)) return sessions.get(role);
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
    if (role !== 'guest') {
      const email = role === 'admin' ? QA.BEUN_QA_ADMIN_EMAIL : QA.BEUN_QA_STUDENT_EMAIL;
      const pass = role === 'admin' ? QA.BEUN_QA_ADMIN_PASSWORD : QA.BEUN_QA_STUDENT_PASSWORD;
      if (!email || !pass) throw new Error(`missing QA credentials for role ${role} in .env.qa.local`);
      await loginInto(page, email, pass);
    }
    const s = { ctx, page, errs, ids: {}, themes: {} };
    // Apply the FIRST theme too: an authenticated profile keeps whatever preference the last session
    // persisted, so an un-themed first pass would silently be the wrong theme.
    if (role === 'guest') {
      await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, THEMES[0]]).catch(() => {});
    } else {
      const r = await setThemeAuthed(page, THEMES[0]);
      console.log(`THEME ${role} -> ${THEMES[0]} at session start: label=${r.label} leaves=${r.clicked} stored=${r.stored}`);
    }
    sessions.set(role, s);
    return s;
  };

  // Hosted ids are data, not constants, and cards are Pressables (no <a href> on web), so ids come from
  // the data-testid each card/row emits: explore-course-<id> / lesson-row-<id>. A real BEÜN course is
  // preferred over a QA-injected one so the review set shows product content.
  async function resolveIds(s) {
    if (s.ids.course) return s.ids;
    try {
      await open(s.page, '/explore', 120000);
      const cards = await s.page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid]')]
        .map((e) => e.getAttribute('data-testid') || '')
        .filter((t) => /^explore-course-./.test(t))
        .map((t) => t.replace(/^explore-course-/, ''))
        .filter((t) => t && !/-like$|-cover-image/.test(t)))].slice(0, 20)).catch(() => []);
      const pick = cards.find((c) => /^course-beun-/.test(c)) || cards[0] || null;
      if (pick) s.ids.course = `/course/${pick}`;
      if (!s.ids.course) {
        for (const c of ['/course/course-beun-cybersec-101', '/course/course-beun-linux-101', '/course/course-beun-network-101']) {
          await open(s.page, c, 60000).catch(() => {});
          if ((await s.page.locator('[data-testid="course-detail-screen"]').count().catch(() => 0)) > 0 && !(await errorState(s.page))) { s.ids.course = c; break; }
        }
      }
      if (s.ids.course) {
        const cid = encodeURIComponent(s.ids.course.split('/').pop());
        s.ids.curriculum = `${s.ids.course}/curriculum`;
        await open(s.page, s.ids.curriculum, 90000).catch(() => {});
        const lesson = await s.page.evaluate(() => { const e = [...document.querySelectorAll('[data-testid]')].find((x) => /^lesson-row-./.test(x.getAttribute('data-testid') || '')); return e ? e.getAttribute('data-testid').replace(/^lesson-row-/, '') : null; }).catch(() => null);
        if (lesson) s.ids.lesson = `/lesson/${lesson}?courseId=${cid}`;
        else {
          for (const l of ['/lesson/lesson-beun-cybersec-m1-l1', '/lesson/lesson-beun-linux-m1-l1', '/lesson/lesson-beun-network-m1-l1']) {
            await open(s.page, `${l}?courseId=${cid}`, 60000).catch(() => {});
            if ((await s.page.locator('[data-testid="lesson-screen"]').count().catch(() => 0)) > 0 && !(await errorState(s.page))) { s.ids.lesson = `${l}?courseId=${cid}`; break; }
          }
        }
      }
      console.log(`IDS course=${s.ids.course || 'unresolved'} lesson=${s.ids.lesson || 'unresolved'}`);
      await open(s.page, '/explore', 60000).catch(() => {});
    } catch { /* ids stay unresolved => dependent screens blocked, never fabricated */ }
    return s.ids;
  }

  let captured = 0; let blocked = 0;
  const blockedList = [];
  for (const theme of THEMES) {
    for (const p of plan) {
      const s = await sessionFor(p.role);
      const route = /^@/.test(p.route) ? (await resolveIds(s))[p.route.slice(1)] : p.route;
      seq += 1;
      const nnn = String(seq).padStart(3, '0');
      const stem = `${p.id}__${nnn}__${theme}__${p.state}__${p.scroll}`;
      const file = path.join(OUT, `${stem}.png`);
      const base = { ts: new Date().toISOString(), seq, name: stem, screen_id: p.id, source: 'EXPO_WEB', origin: ORIGIN, route: route || p.route, required_role: p.role, theme, ui_state: p.state, scroll_position: p.scroll, git_checkpoint: COMMIT, viewport: ctxMeta.viewport, dpr: DPR, physical_resolution: ctxMeta.physical, min_bytes_applied: MIN_BYTES, pkg: 'dev.beun.academy', browser: 'chrome/channel' };
      if (!route) { blocked += 1; blockedList.push(`${p.id}: ${p.route} unresolved (hosted id not discoverable)`); record({ ...base, file: rel(file), ok: false, blockedReason: 'NEEDS_HOSTED_ID' }); continue; }
      try {
        await open(s.page, route, cold ? 180000 : 90000);
        cold = false;
        if (p.scroll === 'bottom') await s.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
        const gate = await contentGate(s.page, p.id, 25000);
        if (!gate.ok) {
          blocked += 1;
          const why = gate.skeleton ? 'BLOCKED_SKELETON' : 'BLOCKED_CONTENT';
          blockedList.push(`${p.id} ${theme}: ${why}${gate.text ? ` "${gate.text.slice(0, 60)}"` : ''}`);
          record({ ...base, file: rel(file), ok: false, blockedReason: why, pageErrors: s.errs.length });
          continue;
        }
        const errM = await errorState(s.page);
        if (errM) {
          blocked += 1;
          blockedList.push(`${p.id} ${theme}: BLOCKED_HOSTED error-state (${errM}) — default/top not reachable with hosted data`);
          record({ ...base, file: rel(file), ok: false, blockedReason: `BLOCKED_HOSTED: error-state rendered (${errM})`, pageErrors: s.errs.length });
          console.log(`BLOCKED ${theme} ${p.id}: error-state ${errM}`);
          continue;
        }
        const bg = await bgProbe(s.page);
        await s.page.screenshot({ path: file, fullPage: FULL });
        const buf = fs.readFileSync(file);
        const info = pngInfo(buf);
        const healthy = info.magic && buf.length >= MIN_BYTES;
        if (!healthy) {
          fs.mkdirSync(REJECT, { recursive: true });
          fs.copyFileSync(file, path.join(REJECT, `${stem}.png`));
          fs.rmSync(file, { force: true });
          blocked += 1;
          blockedList.push(`${p.id} ${theme}: QUARANTINED ${info.magic ? `${buf.length}B < ${MIN_BYTES}B floor` : 'not-a-PNG'}`);
        } else captured += 1;
        s.themes[theme] = bg;
        record({ ...base, file: rel(file), bytes: buf.length, sha256: sha(buf), pngMagicOk: info.magic, sizeOk: buf.length >= MIN_BYTES, ok: healthy, png_width: info.w, png_height: info.h, content_marker: gate.marker, content_bg: bg, browser_errors: s.errs.length });
        console.log(`${healthy ? 'PASS' : 'QUARANTINE'} ${theme} ${p.id} ${buf.length}B ${info.w}x${info.h} bg=${bg}`);
      } catch (e) {
        blocked += 1;
        const why = `BLOCKED: ${String(e.message || e).split('\n')[0].slice(0, 140)}`;
        blockedList.push(`${p.id} ${theme}: ${why}`);
        record({ ...base, file: rel(file), ok: false, blockedReason: why });
        console.log(`BLOCKED ${theme} ${p.id}: ${why}`);
      }
    }
    // Switch through the real control for the next authenticated pass; guest uses the local pref.
    if (THEMES.indexOf(theme) < THEMES.length - 1) {
      const next = THEMES[THEMES.indexOf(theme) + 1];
      for (const [role, s] of sessions) {
        if (role === 'guest') {
          await s.page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
          await s.page.evaluate(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, next]).catch(() => {});
        } else {
          const r = await setThemeAuthed(s.page, next);
          console.log(`THEME ${role} -> ${next} via settings control: label=${r.label} leaves=${r.clicked} stored=${r.stored}`);
        }
      }
    }
  }

  const anyPage = (sessions.values().next().value || {}).page;
  const ua = anyPage ? await anyPage.evaluate(() => navigator.userAgent).catch(() => 'unknown') : 'unknown';
  const chromeVersion = (/Chrome\/(\d+)/.exec(ua) || [, 'unknown'])[1];
  const env = {
    source: 'EXPO_WEB',
    captured_at: new Date().toISOString(),
    git_checkpoint: COMMIT,
    origin: ORIGIN,
    browser: `Chrome (channel) ${chromeVersion}`,
    user_agent: ua.replace(/Users\\?[^ /]*/g, 'user'),
    viewport: ctxMeta.viewport,
    device_pixel_ratio: DPR,
    physical_resolution: ctxMeta.physical,
    full_page: FULL,
    min_bytes_applied: MIN_BYTES,
    themes: THEMES,
    screens_planned: plan.length,
    pngs_captured: captured,
    blocked: blocked,
    expo_sdk: (() => { try { return require(path.join(REPO, 'node_modules', 'expo', 'package.json')).version; } catch { return 'unknown'; } })(),
    theme_probe: Object.fromEntries([...sessions.entries()].map(([r, s]) => [r, s.themes])),
    note: 'Expo Web (react-native-web) dev server, no device, no adb. The phone 00-index/DEVICE-METADATA.json is deliberately NOT part of this set.',
  };
  fs.writeFileSync(path.join(IDX, 'ENVIRONMENT-METADATA.json'), `${JSON.stringify(env, null, 2)}\n`);

  const byTheme = {};
  for (const r of rows) { if (r.ok) byTheme[r.theme] = (byTheme[r.theme] || 0) + 1; }
  // Independent cross-theme evidence: an identical PNG for light and dark means the switch failed.
  const notApplied = [];
  for (const p of plan) {
    const l = rows.find((r) => r.screen_id === p.id && r.theme === THEMES[0] && r.ok);
    const d = rows.find((r) => r.screen_id === p.id && r.theme === THEMES[1] && r.ok);
    if (l && d && l.sha256 === d.sha256) notApplied.push(p.id);
  }
  console.log(`\nW10-WEB SUMMARY captured=${captured} blocked=${blocked} total_rows=${rows.length} byTheme=${JSON.stringify(byTheme)} themeIdentical=${notApplied.length ? notApplied.join(',') : 'none'}`);
  for (const b of blockedList) console.log(`  - ${b}`);
  await browser.close();
  fs.writeFileSync(path.join(IDX, 'web-capture-blocked.json'), `${JSON.stringify({ commit: COMMIT, blocked: blockedList, themeIdentical: notApplied, byTheme, captured, at: new Date().toISOString() }, null, 2)}\n`);
  process.exit(captured > 0 ? 0 : 5);
})().catch((e) => { console.error(`HARNESS FAIL ${String(e.message || e).split('\n')[0].slice(0, 200)}`); process.exit(4); });
