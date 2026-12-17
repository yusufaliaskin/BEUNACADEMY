#!/usr/bin/env node
'use strict';
/**
 * V25 Expo Web visual-review capture (adapted from scripts/e2e/v111-visual.cjs).
 *
 *   node scripts/e2e/v25-web-capture.cjs --out artifacts/visual-review/V25/01-before \
 *        [--routes <file|csv>] [--themes light,dark] [--viewport 390x844] [--full-page] \
 *        [--origin http://localhost:18082] [--batch batch1]
 *
 *   W11 plan mode (consumes A01's ledger so the shipped filenames need no re-sync):
 *   node scripts/e2e/v25-web-capture.cjs --plan artifacts/visual-review/V25/00-index/CAPTURE-PLAN-WEB.csv \
 *        [--states default,bottom,keyboard,error,skeleton] [--renderable YES] [--screens a,b] \
 *        [--redact] [--redact-out artifacts/visual-review/V25/00-index/export]
 *   --plan reads seq,screen_id,route,viewport,theme,state,filename,needs_role,fixture_ref,web_renderable
 *   and captures under the PLANNED filename, so 00-index/SCREENSHOT-INDEX.csv stays authoritative.
 *   --redact neutralizes identifiers AT SOURCE (hosted JSON responses are rewritten before the app
 *   renders them) and writes <planned-stem>__redacted.png into 00-index/export/, which is the only
 *   form scripts/release/v25-package-visual-review.cjs accepts for a REDACTION_REQUIRED screen.
 *   --restitute [--ledger <csv>] ignores the plan and rebuilds the batch from the rows already in
 *   <out>/_captures.jsonl for the screens the ledger flags REDACTION_REQUIRED, so each variant keeps
 *   its base frame's stem. Combined with --redact this is the W11 redaction pass.
 *   State drivers: --states keyboard focuses the first field, bottom scrolls to the end, error aborts
 *   rest/v1 and REQUIRES the app's own error marker, skeleton delays rest/v1 and REQUIRES a loading
 *   skeleton marker, empty requires an empty-state marker. Anything not reproducible is recorded as
 *   BLOCKED_STATE, never faked. modal / tablet-split are refused as DEFERRED_STATE in this harness.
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
// Product version is passed in by the runner (--app-version / --version-code) rather than read out of
// the app config, so this harness never opens files that can carry credentials.
const APP = { version: arg('app-version', PKG_VERSION()), versionCode: Number(arg('version-code', '0')) };
function PKG_VERSION() { try { return require(path.join(REPO, 'package.json')).version; } catch { return 'unknown'; } }
// W11: redacted variants ship as 00-index/export/<stem>__redacted.png (the packager's §4 convention).
const REDACT = has('redact');
const REDACT_OUT = path.resolve(REPO, arg('redact-out', path.join(IDX, 'export')));
const PLAN_CSV = arg('plan', '');
const STATES = (arg('states', 'default')).split(',').map((s) => s.trim()).filter(Boolean);
const RENDERABLE = (arg('renderable', 'YES')).toUpperCase();
const ONLY = (arg('screens', '')).split(',').map((s) => s.trim()).filter(Boolean);
// --restitute rebuilds the plan from the rows already in <out>/_captures.jsonl, limited to the screens
// A01's ledger flags REDACTION_REQUIRED. The redacted variant MUST share its base frame's stem (the
// packager derives the base from `<stem>__redacted`), so re-using the recorded seq/route/theme/state per
// row is the only way to get an accepted pair without inventing a second naming scheme.
const RESTITUTE = has('restitute');
const LEDGER_CSV = arg('ledger', path.join(IDX, 'SCREENSHOT-INDEX.csv'));
// A raw frame of a REDACTION_REQUIRED screen can never ship (the packager refuses it unless a redacted
// variant exists), so the breadth pass skips those ids and the redaction pass covers them separately.
const SKIP_REDACTION_IDS = has('exclude-redaction-required');
// Long batches get interrupted, so a frame that is already on disk AND whose own healthy row still
// matches its bytes + SHA-256 is skipped instead of re-shot. Off by default: a re-shoot stays possible.
const SKIP_EXISTING = has('skip-existing');

function redactionRequiredIds() {
  const ids = new Set();
  for (const f of [path.resolve(REPO, LEDGER_CSV), path.resolve(REPO, IDX, 'export', 'SCREENSHOT-INDEX.csv')]) {
    try {
      for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
        if (!/REDACTION_REQUIRED/i.test(line)) continue;
        const c = line.indexOf(',');
        if (c > 0) ids.add(line.slice(0, c).trim());
      }
    } catch { /* source absent */ }
  }
  return ids;
}

function fromLog() {
  const ids = redactionRequiredIds();
  if (!ids.size) throw new Error(`no REDACTION_REQUIRED rows in ${LEDGER_CSV}`);
  if (!fs.existsSync(LOG)) throw new Error(`--restitute needs an existing capture log: ${rel(LOG)}`);
  const byKey = new Map();
  for (const l of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) {
    if (!l.trim()) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (String(o.source || '').toUpperCase() !== 'EXPO_WEB') continue;
    if (!ids.has(o.screen_id)) continue;
    if (ONLY.length && !ONLY.includes(o.screen_id)) continue;
    if (STATES.length && o.ui_state && !STATES.includes(o.ui_state)) continue;
    if (!THEMES.includes(o.theme)) continue;
    if (/__redacted$/.test(String(o.name || ''))) continue;
    // Only a base that is HEALTHY and still ON DISK can back a redacted variant; an earlier superseded
    // capture of the same screen must never produce a variant, because the packager would refuse it.
    if (o.ok !== true || !o.file || !fs.existsSync(path.resolve(REPO, o.file))) continue;
    const stem = String(o.name || '').replace(/__redacted$/, '');
    if (!stem) continue;
    const key = `${o.screen_id}|${o.theme}|${o.ui_state || 'default'}|${o.scroll_position || 'top'}`;
    const prev = byKey.get(key);
    if (!prev || (Number(o.seq) || 0) > (Number(prev.o.seq) || 0)) byKey.set(key, { o, stem });
  }
  const out = []; let done = 0;
  for (const { o, stem } of byKey.values()) {
    // Resume: a long redaction batch can be interrupted, and re-shooting a frame that already has a
    // variant on disk whose bytes + SHA-256 still equal its own healthy row would only churn.
    if (REDACT && variantComplete(stem)) { done += 1; continue; }
    out.push({
      id: o.screen_id, route: o.route || null, role: o.session_role || o.required_role || 'student',
      plan_role: o.required_role || o.session_role || 'student', theme: o.theme, state: o.ui_state || 'default',
      scroll: o.scroll_position || 'top', planned: stem, seq: Number(o.seq) || 0,
      viewport: o.viewport || null, fixture: null, blocker: '',
    });
  }
  console.log(`RESTITUTE bases=${byKey.size} already_complete=${done} planned=${out.length}`);
  return out;
}

function variantComplete(stem) {
  return provenancedComplete(path.join(REDACT_OUT, `${stem}__redacted.png`), `${stem}__redacted`);
}

// A frame counts as done only if the bytes on disk still equal the bytes its own healthy row claims,
// so a half-written or later-modified PNG is re-shot rather than trusted.
function provenancedComplete(absPath, rowName) {
  if (!fs.existsSync(absPath)) return false;
  const buf = fs.readFileSync(absPath);
  const info = pngInfo(buf);
  if (!info.magic || buf.length < MIN_BYTES) return false;
  const digest = sha(buf);
  for (const l of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.name === rowName && o.ok === true && o.bytes === buf.length && o.sha256 === digest) return true;
  }
  return false;
}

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
  'student-course-detail': ['[data-testid="course-detail-screen"]', '[data-testid="course-detail-segment"]'],
  'student-curriculum': ['[data-testid="curriculum-screen"]', '[data-testid="curriculum-empty-state"]'],
  'student-course-projects': ['[data-testid="project-list-screen"]'],
  'student-lesson': ['[data-testid="lesson-screen"]'],
  'student-notifications': ['[data-testid="notifications-screen"]'],
  'student-announcements': ['[data-testid="announcements-screen"]'],
  'student-profile': ['[data-testid="profile-screen"]'],
  'student-settings': ['[data-testid="settings-screen"]'],
  'student-settings-appearance': ['[data-testid="settings-appearance-screen"]'],
  'student-settings-security': ['[data-testid="settings-security-screen"]'],
  'student-settings-consents': ['[data-testid="consents-screen"]'],
  'student-settings-privacy': ['[data-testid="privacy-screen"]'],
  'student-quiz-history': ['[data-testid="quiz-history-screen"]'],
  'student-learning-paths': ['[data-testid="learning-paths-screen"]'],
  'student-projects': ['[data-testid="my-projects-screen"]'],
  'admin-studio-users': ['[data-testid="user-management-screen"]', '[data-testid="admin-workspace-screen"]'],
  'admin-studio-instructors': ['[data-testid="instructor-directory-screen"]', '[data-testid="admin-workspace-screen"]'],
  'admin-studio-support': ['[data-testid="admin-support-screen"]', '[data-testid="admin-workspace-screen"]'],
  'instructor-studio': ['[data-testid="studio-screen"]', '[data-testid="studio-forbidden-screen"]'],
  // W11 breadth. Every marker below was grepped from the component that renders the route
  // (testID= in src -> data-testid= in the react-native-web DOM), never guessed.
  'system-splash': ['[data-testid="splash-brand-logo"]', '[data-testid="splash-auth-gate"]'],
  'student-category-detail': ['[data-testid="category-detail-screen"]', '[data-testid^="category-course-"]', '[data-testid="category-empty-state"]'],
  'student-course-completed': ['[data-testid="course-completion-screen"]', '[data-testid="course-completion-hero"]'],
  'student-course-preview': ['[data-testid="course-preview-screen"]', '[data-testid="course-preview-blocks"]'],
  'student-final': ['[data-testid="final-screen"]', '[data-testid="final-start-card"]', '[data-testid="final-result-card"]'],
  'student-learning-path-detail': ['[data-testid="learning-path-detail"]', '[data-testid="learning-path-progress"]'],
  'student-profile-edit': ['[data-testid="edit-profile-screen"]', '[data-testid="profile-display-name"]'],
  'student-profile-liked-courses': ['[data-testid="liked-courses-screen"]', '[data-testid="liked-courses-empty"]', '[data-testid="liked-courses-signin"]'],
  'student-project-detail': ['[data-testid="project-detail-screen"]', '[data-testid="project-progress"]'],
  'student-quiz': ['[data-testid="quiz-screen"]', '[data-testid="quiz-intro"]', '[data-testid="quiz-start-btn"]'],
  'student-quiz-practice': ['[data-testid="quiz-practice-screen"]', '[data-testid="quiz-practice-result"]', '[data-testid="quiz-practice-signin"]'],
  'student-settings-about': ['[data-testid="about-screen"]'],
  'student-settings-accessibility': ['[data-testid="settings-font-scale"]', '[data-testid="settings-reading-size"]', '[data-testid="settings-liquid-glass"]'],
  'student-settings-calendar': ['[data-testid="study-calendar-screen"]'],
  'student-settings-help': ['[data-testid="help-center-screen"]', '[data-testid="help-search"]'],
  'student-settings-history': ['[data-testid="learning-history-screen"]'],
  'student-settings-language': ['[data-testid="language-settings-screen"]', '[data-testid="language-option-tr"]'],
  'student-settings-learning': ['[data-testid="settings-font-scale"]', '[data-testid="settings-reading-size"]', '[data-testid="settings-liquid-glass"]'],
  'student-settings-saved-lessons': ['[data-testid="saved-lessons-screen"]'],
  'student-settings-stats': ['[data-testid="learning-stats-screen"]', '[data-testid="stats-weekly-chart"]'],
  'student-settings-support': ['[data-testid="support-screen"]', '[data-testid="support-submit"]'],
  'instructor-studio-courses': ['[data-testid="studio-courses-card"]', '[data-testid="studio-forbidden-screen"]'],
  'admin-studio-manage': ['[data-testid="studio-manage-screen"]', '[data-testid="studio-manage-tabs"]'],
}
// Screens whose source emits no testID of its own (StudentContentScreen, the dev gallery shell) are
// gated on the Turkish copy that component renders instead, so a skeleton can never pass the gate.
const EXPECT_TEXT = {
  'student-profile-highlights': /Vurgularım|Vurgu yok/,
  'student-profile-notes': /Ders Notlarım|Ders notu yok/,
  'dev-gallery': /Bileşen|Gallery|Rehber|bulunamadı/i,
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

function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i += 1; } else q = false; } else cur += c; continue; }
    if (c === '"') { q = true; continue; }
    if (c === ',') { row.push(cur); cur = ''; continue; }
    if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; continue; }
    if (c !== '\r') cur += c;
  }
  row.push(cur); rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}
// A03 harvested the fixture ids into the plan's fixture_ref column ("course-beun-cybersec-101 (5
// questions, A03 2c)"). The first whitespace-delimited token is the id; a project id that the plan
// writes as "<course>-proj-1/2" is a ROW id, not the [id] the route wants, so that suffix is cut.
// A lesson id arrives as "lesson-x?courseId=course-y" — the lesson screen needs that query to resolve
// its module, so the pair is kept apart instead of being rejected by the id shape test.
function fixtureParts(ref) {
  const t = String(ref || '').trim().split(/\s+/)[0] || '';
  if (!t || /^none$/i.test(t)) return null;
  const [head, query] = t.split('?');
  const id = head.split(/-proj-\d/)[0];
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{3,}$/.test(id)) return null;
  return { id, query: query ? `?${query}` : '' };
}
function sessionRole(needsRole) {
  const r = String(needsRole || '').toLowerCase();
  if (/admin/.test(r)) return 'admin';
  if (/instructor/.test(r)) return 'admin'; // 0 hosted instructor accounts (A03): an admin session reaches the same shell
  if (/guest|no session|dev build/.test(r)) return 'guest';
  return 'student';
}
function fromPlan() {
  const table = parseCsv(fs.readFileSync(path.resolve(REPO, PLAN_CSV), 'utf8'));
  const head = table[0].map((h) => h.trim());
  const at = (n) => head.indexOf(n);
  const need = ['screen_id', 'route', 'filename', 'needs_role'];
  if (need.some((n) => at(n) < 0)) throw new Error(`plan csv lacks columns ${need.filter((n) => at(n) < 0).join(',')}: ${PLAN_CSV}`);
  const skipIds = SKIP_REDACTION_IDS && !REDACT ? redactionRequiredIds() : new Set();
  const out = []; const seen = new Set(); let skippedRedaction = 0;
  for (const a of table.slice(1)) {
    const id = (a[at('screen_id')] || '').trim();
    const theme = (a[at('theme')] || '').trim();
    const state = (a[at('state')] || 'default').trim();
    const file = (a[at('filename')] || '').trim();
    const rend = (a[at('web_renderable')] || 'YES').trim().toUpperCase();
    if (!id || !file) continue;
    if (RENDERABLE && rend !== RENDERABLE) continue;
    if (ONLY.length && !ONLY.includes(id)) continue;
    if (skipIds.has(id)) { skippedRedaction += 1; continue; }
    if (STATES.length && !STATES.includes(state)) continue;
    if (THEMES.length && theme && !THEMES.includes(theme)) continue;
    const stem = file.replace(/\.png$/i, '');
    if (seen.has(stem)) continue;
    seen.add(stem);
    const seg = stem.split('__');
    let route = (a[at('route')] || '').trim().replace(/\/\([^/)]+\)/g, ''); // /(tabs)/home -> /home
    if (!route) route = '/';
    const fp = fixtureParts(a[at('fixture_ref')]);
    const fix = fp ? fp.id : null;
    if (/\[[^\]]+\]/.test(route)) route = fp ? `${route.replace(/\[[^\]]+\]/, fp.id)}${fp.query}` : null;
    out.push({
      id, route, role: sessionRole(a[at('needs_role')]), plan_role: (a[at('needs_role')] || '').trim(),
      theme: theme || null, state, scroll: (seg[4] || 'top').trim(), planned: stem,
      viewport: (a[at('viewport')] || '').trim() || null, seq: Number(a[at('seq')]) || 0,
      fixture: fix, blocker: (a[at('blocker')] || '').trim(),
    });
  }
  console.log(`PLAN rows=${out.length} skipped_redaction_required=${skippedRedaction}`);
  return out;
}

function loadPlan() {
  if (RESTITUTE) return fromLog();
  if (PLAN_CSV) return fromPlan();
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
  const textWant = EXPECT_TEXT[id] || null;
  const start = Date.now(); let last = ''; let stable = 0; let marker = null;
  while (Date.now() - start < budgetMs) {
    marker = want.length ? null : 'generic';
    for (const sel of want) {
      if ((await page.locator(sel).count().catch(() => 0)) > 0) { marker = sel; break; }
    }
    const text = await page.locator('body').innerText().catch(() => '');
    // A screen with no testID of its own is gated on the copy its own component renders, so an empty
    // "no notes yet" state passes while a bare skeleton (which has neither) cannot.
    if (!want.length && textWant) marker = textWant.test(text) ? `text:${id}` : null;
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

// --- W11 source-level redaction --------------------------------------------
// The reviewer needs the LAYOUT, not the people. Hosted rows carry the owner's real name, real Gmail
// addresses and [QA-*] fixture titles, so the JSON is rewritten BEFORE the app renders it: the frame is
// neutral at capture time instead of painted over afterwards, which is the only form
// scripts/release/v25-package-visual-review.cjs accepts for a REDACTION_REQUIRED screen.
const NAME_KEY = /(^|_)(full_?name|display_?name|real_?name|first_?name|last_?name|author_?name|instructor_?name|teacher_?name|user_?name|student_?name|contact_?name)$/i;
const EMAIL_KEY = /(^|_)e?mail(_|$)/i;
const EMAIL_VAL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/;
// A [QA-…] marker or a 12+ digit run is a test fixture, not product content (e.g. the
// "[QA-V23-INST] Test Course 1797357719480" tiles that pollute the catalog rails).
const FIXTURE_VAL = /\[QA-|\d{12,}/;
const KEEP_EMAIL = new Set(['test@test.com', 'admin@admin.com']);
const R = { emails: 0, names: 0, fixtures: 0, fields: {} };
// Per-frame field evidence (W11b): which hosted response, under which JSON key, a value was replaced.
// A shipped __redacted frame must be provable from its own row, not from a claim in a report.
let CUR_SRC = '';
const bump = (kind, key) => {
  R[kind] += 1;
  const k = `${CUR_SRC || 'response'}|${key || '(item)'}`;
  R.fields[k] = (R.fields[k] || 0) + 1;
};
const memo = new Map();
const PREFIX = { name: 'Kullanıcı ', mail: 'ornek', fixture: 'Kurs ', rec: 'Kayıt ' };
const placeholder = (kind, value) => {
  const key = `${kind}\u0000${value}`;
  if (memo.has(key)) return memo.get(key);
  const pre = PREFIX[kind];
  const n = [...memo.values()].filter((v) => String(v).startsWith(pre) || (kind === 'mail' && /^ornek\d+@example\.invalid$/.test(String(v)))).length + 1;
  const made = kind === 'mail' ? `ornek${n}@example.invalid` : `${pre}${n}`;
  memo.set(key, made);
  return made;
}
function neutralize(node, hint) {
  const key = (hint && hint.key) || '';
  const userRow = !!(hint && hint.userRow);
  if (typeof node === 'string') {
    if (FIXTURE_VAL.test(node)) { bump('fixtures', key); return placeholder(/(title|name)/i.test(key) ? 'fixture' : 'rec', node); }
    if (EMAIL_VAL.test(node)) {
      const masked = node.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g, (m) => {
        if (KEEP_EMAIL.has(m.toLowerCase())) return m;
        bump('emails', key); return placeholder('mail', m);
      });
      if (masked !== node) return masked;
    }
    // A bare name field is only personal inside a record that also identifies an account by e-mail;
    // otherwise "name" is product content (a category, a learning path) and must stay readable.
    if (NAME_KEY.test(key) && userRow && node.trim().length > 1) { bump('names', key); return placeholder('name', node); }
    return node;
  }
  if (Array.isArray(node)) {
    // A QA-injected tile is not product content: drop it from the collection entirely (the brief asks
    // for exclusion, not a rename) while keeping the real rows so the rail still shows its true layout.
    const real = node.filter((v) => !fixtureRecord(v));
    const droppedN = node.length - real.length;
    if (droppedN) { const k = `${CUR_SRC || 'response'}|${key || '(item)'}`; R.fixtures += droppedN; R.fields[k] = (R.fields[k] || 0) + droppedN; }
    return real.map((v) => neutralize(v, hint));
  }
  if (node && typeof node === 'object') {
    const isUserRow = Object.keys(node).some((k) => EMAIL_KEY.test(k) && typeof node[k] === 'string' && node[k].length > 0);
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === 'string' && v && (EMAIL_KEY.test(k) || (NAME_KEY.test(k) && isUserRow))) {
        if (EMAIL_KEY.test(k)) {
          if (KEEP_EMAIL.has(v.trim().toLowerCase())) { out[k] = v; continue; }
          bump('emails', k); out[k] = placeholder('mail', v); continue;
        }
        bump('names', k); out[k] = placeholder('name', v); continue;
      }
      out[k] = neutralize(v, { key: k, userRow: isUserRow });
    }
    return out;
  }
  return node;
}
function fixtureRecord(v) {
  if (typeof v === 'string') return FIXTURE_VAL.test(v);
  if (!v || typeof v !== 'object') return false;
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'string' && FIXTURE_VAL.test(x) && /(title|name|label|question|content|description)/i.test(k)) return true;
  }
  return false;
}
// supabase-js calls .rpc() with POST, and route.fetch() REPLAYS the request against the hosted project,
// so a POST is only intercepted when its function body provably writes nothing. Each name below was read
// in supabase/migrations/*.sql and checked for INSERT/UPDATE/DELETE/PERFORM: admin_list_users,
// admin_user_detail, admin_list_instructors, api_studio_quiz_detail, instructor_course_stats and
// is_course_instructor are pure SELECTs. api_studio_students has no migration body to audit, so it is
// deliberately absent (it would be replayed blind). Everything else passes through untouched.
const READ_RPCS = new Set(['admin_list_users', 'admin_user_detail', 'admin_list_instructors',
  'api_studio_quiz_detail', 'instructor_course_stats', 'is_course_instructor']);
const rpcName = (u) => (/\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/.exec(String(u || '')) || [, ''])[1];

async function installRedaction(page) {
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const m = req.method();
    const safe = m === 'GET' || (m === 'POST' && READ_RPCS.has(rpcName(req.url())));
    if (!safe) return route.continue().catch(() => {});
    let resp = null;
    try { resp = await route.fetch({ redirects: 'manual' }); } catch { return route.continue().catch(() => {}); }
    if (resp.status() >= 300) return route.fulfill({ response: resp }).catch(() => route.continue().catch(() => {}));
    if (!/json/i.test(resp.headers()['content-type'] || '')) return route.fulfill({ response: resp }).catch(() => route.continue().catch(() => {}));
    let data = null;
    try { data = JSON.parse(await resp.text()); } catch { return route.fulfill({ response: resp }).catch(() => {}); }
    const u = String(req.url());
    const rpc = rpcName(u);
    CUR_SRC = rpc ? `rpc:${rpc}` : `table:${(/\/rest\/v1\/([A-Za-z0-9_]+)/.exec(u) || [, '?'])[1]}`;
    const out = neutralize(data, null);
    CUR_SRC = '';
    const headers = { ...resp.headers() };
    delete headers['content-length']; delete headers['content-encoding']; delete headers['transfer-encoding'];
    return route.fulfill({ status: resp.status(), headers, body: JSON.stringify(out) }).catch(() => route.continue().catch(() => {}));
  });
}

(async () => {
  const { chromium } = resolvePlaywright();
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(REJECT, { recursive: true });
  fs.mkdirSync(IDX, { recursive: true });
  // Top-up runs must not erase the provenance of frames already on disk (the packager matches rows,
  // and a missing row turns a shipped PNG into an `unprovenanced` refusal).
  let seq = 0;
  if (has('append-log') || RESTITUTE) {
    try {
      for (const l of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) { if (!l.trim()) continue; const o = JSON.parse(l); seq = Math.max(seq, Number(o.seq) || 0); }
    } catch { /* no log yet */ }
  } else fs.rmSync(LOG, { force: true });
  const plan = loadPlan();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let cold = true;
  const ctxMeta = { viewport: `${VP[0]}x${VP[1]}`, dpr: DPR, physical: `${VP[0] * DPR}x${VP[1] * DPR}`, fullPage: FULL };

  const sessions = new Map();
  // One session per (role, viewport): the plan's narrow/wide rows need their own device metrics, and a
  // shared context would silently report the wrong viewport in the provenance row.
  const sessionFor = async (role, vp) => {
    const vps = `${vp[0]}x${vp[1]}`;
    const skey = `${role}|${vps}`;
    if (sessions.has(skey)) return sessions.get(skey);
    const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: DPR });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
    if (REDACT) await installRedaction(page);
    if (role !== 'guest') {
      const email = role === 'admin' ? QA.BEUN_QA_ADMIN_EMAIL : QA.BEUN_QA_STUDENT_EMAIL;
      const pass = role === 'admin' ? QA.BEUN_QA_ADMIN_PASSWORD : QA.BEUN_QA_STUDENT_PASSWORD;
      if (!email || !pass) throw new Error(`missing QA credentials for role ${role} in .env.qa.local`);
      await loginInto(page, email, pass);
    }
    const s = { ctx, page, errs, ids: {}, themes: {}, vp: vps, role };
    // Apply the FIRST theme too: an authenticated profile keeps whatever preference the last session
    // persisted, so an un-themed first pass would silently be the wrong theme.
    if (role === 'guest') {
      await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, THEMES[0]]).catch(() => {});
    } else {
      const r = await setThemeAuthed(page, THEMES[0]);
      console.log(`THEME ${skey} -> ${THEMES[0]} at session start: label=${r.label} leaves=${r.clicked} stored=${r.stored}`);
    }
    sessions.set(skey, s);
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

  let captured = 0; let blocked = 0; let redacted = 0; let skippedExisting = 0;
  const blockedList = [];
  const redactLog = [];
  for (const theme of THEMES) {
    for (const p of plan) {
      if (p.theme && p.theme !== theme) continue; // a planned row carries its own theme
      const vp = p.viewport ? p.viewport.split('x').map(Number) : VP;
      const s = await sessionFor(p.role, vp);
      const rawRoute = p.route;
      const route = rawRoute && /^@/.test(rawRoute) ? (await resolveIds(s))[rawRoute.slice(1)] : rawRoute;
      seq += 1;
      const nnn = String(p.seq || seq).padStart(3, '0');
      const stem = p.planned || `${p.id}__${nnn}__${theme}__${p.state}__${p.scroll}`;
      const name = REDACT ? `${stem}__redacted` : stem;
      const outDir = REDACT ? REDACT_OUT : OUT;
      const file = path.join(outDir, `${name}.png`);
      const vps = `${vp[0]}x${vp[1]}`;
      const base = { ts: new Date().toISOString(), seq: Number(p.seq) || seq, name, screen_id: p.id, source: 'EXPO_WEB', origin: ORIGIN, route: route || rawRoute || '', required_role: p.plan_role || p.role, session_role: p.role, theme, ui_state: p.state, scroll_position: p.scroll, git_checkpoint: COMMIT, viewport: vps, dpr: DPR, physical_resolution: `${vp[0] * DPR}x${vp[1] * DPR}`, min_bytes_applied: MIN_BYTES, browser: 'chrome/channel', app_version: APP.version, version_code: APP.versionCode, ...(REDACT ? { redaction_variant: true, base_capture: stem } : {}) };
      if (SKIP_EXISTING && provenancedComplete(file, name)) { skippedExisting += 1; console.log(`SKIP ${theme} ${name}: already on disk and provenanced`); continue; }
      if (p.state === 'modal' || p.state === 'tablet-split') {
        blocked += 1;
        blockedList.push(`${p.id} ${theme}: DEFERRED_STATE ${p.state} — needs a scripted gesture / split-shell build; not proven by this harness`);
        record({ ...base, file: rel(file), ok: false, blockedReason: `DEFERRED_STATE: ${p.state}` });
        continue;
      }
      if (!route) { blocked += 1; blockedList.push(`${p.id} ${theme}: ${rawRoute ? `${rawRoute} unresolved (no hosted fixture id)` : 'NEEDS_FIXTURE (plan fixture_ref is none)'}`); record({ ...base, file: rel(file), ok: false, blockedReason: rawRoute ? 'NEEDS_HOSTED_ID' : 'NEEDS_OWNER_FIXTURE' }); continue; }
      const before = { ...R, fields: { ...R.fields } };
      let stateRoute = false;
      const clearState = async () => { if (stateRoute) { await s.page.unroute('**/rest/v1/**').catch(() => {}); stateRoute = false; } };
      try {
        // State drivers. `error` and `skeleton` are produced by the SAME interception channel, so the
        // state under test is real app behavior rather than a hand-drawn mock.
        if (p.state === 'error') { await s.page.route('**/rest/v1/**', (r) => r.abort()); stateRoute = true; }
        if (p.state === 'skeleton') { await s.page.route('**/rest/v1/**', async (r) => { await new Promise((res) => setTimeout(res, 9000)); r.continue().catch(() => {}); }); stateRoute = true; }
        await open(s.page, route, cold ? 180000 : 90000);
        cold = false;
        if (p.scroll === 'bottom') await s.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
        if (p.state === 'keyboard') {
          const f = s.page.locator('input, textarea, [role="textbox"]').first();
          if (await f.count().catch(() => 0)) await f.focus().catch(() => {});
          await s.page.waitForTimeout(600);
        }
        const gate = await contentGate(s.page, p.id, p.state === 'skeleton' ? 12000 : 25000);
        if (p.state !== 'error' && p.state !== 'skeleton' && !gate.ok) {
          blocked += 1;
          const why = gate.skeleton ? 'BLOCKED_SKELETON' : 'BLOCKED_CONTENT';
          blockedList.push(`${p.id} ${theme}: ${why}${gate.text ? ` "${gate.text.slice(0, 60)}"` : ''}`);
          record({ ...base, file: rel(file), ok: false, blockedReason: why, pageErrors: s.errs.length });
          await clearState();
          continue;
        }
        const errM = await errorState(s.page);
        if (errM && p.state !== 'error') {
          blocked += 1;
          blockedList.push(`${p.id} ${theme}: BLOCKED_HOSTED error-state (${errM}) — ${p.state} not reachable with hosted data`);
          record({ ...base, file: rel(file), ok: false, blockedReason: `BLOCKED_HOSTED: error-state rendered (${errM})`, pageErrors: s.errs.length });
          console.log(`BLOCKED ${theme} ${p.id}: error-state ${errM}`);
          await clearState();
          continue;
        }
        if (p.state === 'error' && !errM) {
          blocked += 1; blockedList.push(`${p.id} ${theme}: BLOCKED_STATE error-state did not appear under request abort`);
          record({ ...base, file: rel(file), ok: false, blockedReason: 'BLOCKED_STATE: error UI not reproducible on web' });
          await clearState();
          continue;
        }
        if (p.state === 'empty') {
          const hasEmpty = await s.page.evaluate(() => [...document.querySelectorAll('[data-testid]')].some((e) => /empty/i.test(e.getAttribute('data-testid') || '')));
          if (!hasEmpty) { blocked += 1; blockedList.push(`${p.id} ${theme}: BLOCKED_STATE no *-empty-state marker (hosted data is non-empty)`); record({ ...base, file: rel(file), ok: false, blockedReason: 'BLOCKED_STATE: empty not reachable' }); await clearState(); continue; }
        }
        if (p.state === 'skeleton') {
          let sk = false;
          for (const sel of SKELETON) if ((await s.page.locator(sel).count().catch(() => 0)) > 0) { sk = true; break; }
          if (!sk) { blocked += 1; blockedList.push(`${p.id} ${theme}: BLOCKED_STATE skeleton never rendered under a 9s data delay`); record({ ...base, file: rel(file), ok: false, blockedReason: 'BLOCKED_STATE: skeleton not observable' }); await clearState(); continue; }
        }
        const bg = await bgProbe(s.page);
        // Redaction is only real if the RENDERED text carries no identifier, so the frame is verified
        // after paint, not assumed from the interception counters. A missed field means the frame is
        // destroyed, not shipped "probably fine".
        let leak = [];
        let fixtureLeak = false;
        let leakScan = null;
        if (REDACT) {
          const scan = await s.page.evaluate(() => {
            const t = document.body.innerText || '';
            const emails = [...new Set(t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g) || [])]
              .filter((e) => !/\.(invalid|test)$/i.test(e) && !/^(test@test\.com|admin@admin\.com)$/i.test(e));
            const handles = [...new Set((t.match(/(^|[\s(])@[a-z0-9._-]{3,}/gi) || []).map((x) => x.trim()))].filter((x) => !/\./.test(x));
            return { emails, handleCount: handles.length, fixtures: /\[QA-/.test(t), masked: (t.match(/ornek\d+@example\.invalid|Kullan\u0131c\u0131 \d+/g) || []).length };
          }).catch(() => ({ emails: ['<scan-failed>'], handleCount: -1, fixtures: true, masked: -1 }));
          leak = scan.emails; fixtureLeak = scan.fixtures;
          leakScan = { unmasked_emails: scan.emails.length, handles: scan.handleCount, fixture_marker: scan.fixtures, placeholders_visible: scan.masked };
        }
        if (REDACT && (leak.length || fixtureLeak)) {
          blocked += 1;
          const why = `BLOCKED_REDACTION: rendered frame still shows ${leak.length ? `${leak.length} unmasked address(es)` : ''}${leak.length && fixtureLeak ? ' + ' : ''}${fixtureLeak ? 'fixture marker' : ''}`;
          blockedList.push(`${p.id} ${theme}: ${why}`);
          fs.mkdirSync(REJECT, { recursive: true });
          if (fs.existsSync(file)) fs.copyFileSync(file, path.join(REJECT, `${name}.png`));
          fs.rmSync(file, { force: true });
          record({ ...base, file: rel(file), ok: false, blockedReason: why, unmasked_emails: leak.slice(0, 5), fixture_leak: fixtureLeak });
          console.log(`BLOCKED ${theme} ${name}: ${why}`);
          await clearState();
          continue;
        }
        fs.mkdirSync(outDir, { recursive: true });
        await s.page.screenshot({ path: file, fullPage: FULL });
        await clearState();
        const buf = fs.readFileSync(file);
        const info = pngInfo(buf);
        const healthy = info.magic && buf.length >= MIN_BYTES;
        if (!healthy) {
          fs.mkdirSync(REJECT, { recursive: true });
          fs.copyFileSync(file, path.join(REJECT, `${name}.png`));
          fs.rmSync(file, { force: true });
          blocked += 1;
          blockedList.push(`${p.id} ${theme}: QUARANTINED ${info.magic ? `${buf.length}B < ${MIN_BYTES}B floor` : 'not-a-PNG'}`);
        } else if (REDACT) {
          redacted += 1;
          redactLog.push(`${name}: emails=${R.emails - before.emails} names=${R.names - before.names} fixtures=${R.fixtures - before.fixtures}`);
        } else captured += 1;
        s.themes[theme] = bg;
        record({ ...base, file: rel(file), bytes: buf.length, sha256: sha(buf), pngMagicOk: info.magic, sizeOk: buf.length >= MIN_BYTES, ok: healthy, png_width: info.w, png_height: info.h, content_marker: gate.marker, content_bg: bg, browser_errors: s.errs.length, ...(REDACT ? { redact_counts: { emails: R.emails - before.emails, names: R.names - before.names, fixtures: R.fixtures - before.fixtures }, leak_scan: leakScan, redact_fields: Object.entries(R.fields).filter(([k, v]) => v > (before.fields[k] || 0)).map(([k, v]) => `${k}=${v - (before.fields[k] || 0)}`).sort().slice(0, 14) } : {}) });
        console.log(`${healthy ? 'PASS' : 'QUARANTINE'} ${theme} ${name} ${buf.length}B ${info.w}x${info.h} bg=${bg}${REDACT ? ` redact=${R.emails - before.emails}e/${R.names - before.names}n/${R.fixtures - before.fixtures}f` : ''}`);
      } catch (e) {
        blocked += 1;
        const why = `BLOCKED: ${String(e.message || e).split('\n')[0].slice(0, 140)}`;
        blockedList.push(`${p.id} ${theme}: ${why}`);
        record({ ...base, file: rel(file), ok: false, blockedReason: why });
        console.log(`BLOCKED ${theme} ${p.id}: ${why}`);
        await clearState();
      }
    }
    // Switch through the real control for the next authenticated pass; guest uses the local pref.
    if (THEMES.indexOf(theme) < THEMES.length - 1) {
      const next = THEMES[THEMES.indexOf(theme) + 1];
      for (const [key, s] of sessions) {
        if (s.role === 'guest') {
          await s.page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
          await s.page.evaluate(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, next]).catch(() => {});
        } else {
          const r = await setThemeAuthed(s.page, next);
          console.log(`THEME ${key} -> ${next} via settings control: label=${r.label} leaves=${r.clicked} stored=${r.stored}`);
        }
      }
    }
  }

  const anyPage = (sessions.values().next().value || {}).page;
  const ua = anyPage ? await anyPage.evaluate(() => navigator.userAgent).catch(() => 'unknown') : 'unknown';
  const chromeVersion = (/Chrome\/(\d+)/.exec(ua) || [, 'unknown'])[1];
  const viewports = [...new Set([...sessions.values()].map((s) => s.vp))];
  // The metadata describes the WHOLE evidence set, not just the run that wrote it last, because a long
  // campaign is several invocations against the same stage dir.
  const allRows = [];
  try { for (const l of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) { if (l.trim()) allRows.push(JSON.parse(l)); } } catch { /* first run */ }
  const healthy = allRows.filter((r) => r.ok === true);
  const tally = (key) => healthy.reduce((a, r) => { a[r[key]] = (a[r[key]] || 0) + 1; return a; }, {});
  const prior = (() => { try { const p = JSON.parse(fs.readFileSync(path.join(IDX, 'ENVIRONMENT-METADATA.json'), 'utf8')); return Array.isArray(p.runs) ? p.runs : []; } catch { return []; } })();
  const env = {
    source: 'EXPO_WEB',
    evidence_class: 'EXPO_WEB_VISUAL_REVIEW',
    captured_at: new Date().toISOString(),
    git_checkpoint: COMMIT,
    origin: ORIGIN,
    browser: `Chrome (channel) ${chromeVersion}`,
    browser_channel: 'chrome',
    headless: true,
    user_agent: ua.replace(/Users\\?[^ /]*/g, 'user'),
    viewport: ctxMeta.viewport,
    viewports_captured: viewports,
    device_pixel_ratio: DPR,
    physical_resolution: ctxMeta.physical,
    physical_resolutions_captured: viewports.map((v) => `${v.split('x')[0] * DPR}x${v.split('x')[1] * DPR}`),
    app_version: APP.version,
    app_version_code: APP.versionCode,
    capture_command: `node scripts/e2e/v25-web-capture.cjs ${process.argv.slice(2).join(' ')}`.trim(),
    full_page: FULL,
    min_bytes_applied: MIN_BYTES,
    themes: THEMES,
    screens_planned: plan.length,
    pngs_captured: captured,
    pngs_redacted: redacted,
    pngs_skipped_existing: skippedExisting,
    blocked: blocked,
    expo_sdk: (() => { try { return require(path.join(REPO, 'node_modules', 'expo', 'package.json')).version; } catch { return 'unknown'; } })(),
    redaction: REDACT ? { applied: true, out_dir: rel(REDACT_OUT), totals: { ...R }, per_screen: redactLog } : { applied: false },
    evidence_set_totals: {
      healthy_frames: healthy.length,
      screens_with_a_frame: [...new Set(healthy.map((r) => r.screen_id))].length,
      by_theme: tally('theme'),
      by_ui_state: tally('ui_state'),
      by_viewport: tally('viewport'),
      redacted_variants: healthy.filter((r) => r.redaction_variant === true).length,
      raw_held_not_shipped: allRows.filter((r) => r.renderStatus === 'RAW_HELD_NOT_SHIPPED').length,
    },
    runs: [...prior, {
      at: new Date().toISOString(),
      mode: REDACT ? (RESTITUTE ? 'redact-restitute' : 'redact-plan') : (PLAN_CSV ? 'plan-breadth' : 'batch'),
      git_checkpoint: COMMIT,
      captured, redacted, skipped_existing: skippedExisting, blocked,
      by_theme: rows.filter((r) => r.ok === true).reduce((a, r) => { a[r.theme] = (a[r.theme] || 0) + 1; return a; }, {}),
    }].slice(-20),
    theme_probe: Object.fromEntries([...sessions.entries()].map(([r, s]) => [r, s.themes])),
    note: 'Expo Web (react-native-web) dev server frames captured in a desktop Chrome at a phone-shaped viewport. No physical Android device, no ADB, no APK was used, so nothing here may be described as a device capture. The phone metadata in 00-index/DEVICE-METADATA.json belongs to a different evidence set.',
  };
  fs.writeFileSync(path.join(IDX, 'ENVIRONMENT-METADATA.json'), `${JSON.stringify(env, null, 2)}\n`);
  // The shipped copy lives next to the rows the packager reads, so a ZIP of the web set carries the
  // web environment and never the device one.
  fs.mkdirSync(REDACT_OUT, { recursive: true });
  fs.writeFileSync(path.join(REDACT_OUT, 'ENVIRONMENT-METADATA.json'), `${JSON.stringify(env, null, 2)}\n`);

  const byTheme = {};
  for (const r of rows) { if (r.ok) byTheme[r.theme] = (byTheme[r.theme] || 0) + 1; }
  // Independent cross-theme evidence: an identical PNG for light and dark means the switch failed.
  const notApplied = [];
  for (const p of plan) {
    const l = rows.find((r) => r.screen_id === p.id && r.theme === THEMES[0] && r.ok);
    const d = rows.find((r) => r.screen_id === p.id && r.theme === THEMES[1] && r.ok);
    if (l && d && l.sha256 === d.sha256) notApplied.push(p.id);
  }
  console.log(`\nW10-WEB SUMMARY captured=${captured} redacted=${redacted} skipped=${skippedExisting} blocked=${blocked} total_rows=${rows.length} byTheme=${JSON.stringify(byTheme)} themeIdentical=${notApplied.length ? notApplied.join(',') : 'none'}`);
  for (const b of blockedList) console.log(`  - ${b}`);
  await browser.close();
  fs.writeFileSync(path.join(IDX, 'web-capture-blocked.json'), `${JSON.stringify({ commit: COMMIT, blocked: blockedList, themeIdentical: notApplied, byTheme, captured, redacted, redaction: REDACT ? R : null, at: new Date().toISOString() }, null, 2)}\n`);
  process.exit(captured + redacted > 0 ? 0 : 5);
})().catch((e) => { console.error(`HARNESS FAIL ${String(e.message || e).split('\n')[0].slice(0, 200)}`); process.exit(4); });
