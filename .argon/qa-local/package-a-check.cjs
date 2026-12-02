#!/usr/bin/env node
'use strict';

/**
 * Beün Academy — Package A independent acceptance runner (skeleton, not executed yet).
 *
 * Read-only against the product: it only drives a real Chromium through the local Expo Web
 * preview and writes artifacts under `.argon/qa-local/`. It never edits product code, starts
 * servers, installs packages, or writes to the shared development database.
 *
 * Usage (after the runbook servers are up):
 *   node .argon/qa-local/package-a-check.cjs --phase=guest
 *   QA_EMAIL=... QA_PASSWORD=... node .argon/qa-local/package-a-check.cjs --phase=learning
 *   QA_EMAIL=... QA_PASSWORD=... node .argon/qa-local/package-a-check.cjs --phase=all --hold-for-restart
 *   QA_EMAIL=... QA_PASSWORD=... node .argon/qa-local/package-a-check.cjs --phase=after-restart
 *
 * Options:
 *   --phase=guest|learning|quiz|after-restart|all   (default: all)
 *   --headed                                        show Chromium
 *   --hold-for-restart                              after the learning phase, wait for Enter so the
 *                                                   operator can restart the authority, then reload
 *                                                   the same browser context (session + progress check)
 *
 * Environment (names only; no secrets are written to disk):
 *   QA_WEB_ORIGIN       default http://localhost:18081
 *   QA_EMAIL            test account e-mail (required for learning/quiz/after-restart)
 *   QA_PASSWORD         test account password (required unless a new account is registered in-process)
 *   QA_QUIZ_IDS         comma list, default quiz-beun-python-m1,m2,m3
 *   QA_PLAYWRIGHT_PATH  optional absolute path to a `playwright` package directory
 *
 * Exit codes: 0 = no FAIL, 2 = at least one FAIL, 3 = BLOCKED (tooling/environment).
 */

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const OUT_DIR = __dirname;
const SCREENS_DIR = path.join(OUT_DIR, 'screens');
const EVIDENCE_DIR = path.join(OUT_DIR, 'evidence');
const WEB_ORIGIN = (process.env.QA_WEB_ORIGIN || 'http://localhost:18081').replace(/\/+$/, '');
const STARTED_AT = new Date();
const STAMP = STARTED_AT.toISOString().replace(/[:.]/g, '-');

const COURSE_ID = 'course-beun-python-101';
const COURSE_SLUG = 'python-temelleri';
const LESSON_WITH_VIDEO = 'lesson-beun-python-m1-l2';
const LESSON_READING = 'lesson-beun-python-m1-l1';
const PREVIEW_ROUTE_CANDIDATES = [
  `/course-preview/${COURSE_SLUG}`,
  `/course-preview/${COURSE_ID}`,
];

const args = process.argv.slice(2);
function argValue(name, fallback) {
  const inline = args.find((value) => value.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1) || fallback;
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
function hasFlag(name) {
  return args.includes(name);
}

const PHASE = argValue('--phase', 'all');
const HEADED = hasFlag('--headed');
const HOLD_FOR_RESTART = hasFlag('--hold-for-restart');
const EMAIL = process.env.QA_EMAIL || '';
const PASSWORD = process.env.QA_PASSWORD || '';
const QUIZ_IDS = (process.env.QA_QUIZ_IDS || 'quiz-beun-python-m1,quiz-beun-python-m2,quiz-beun-python-m3')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

/**
 * QA fixture knowledge: the seeded answer keys live in the public course content files.
 * The harness reads them (read-only) so it can answer quizzes correctly and prove the
 * quiz_pass lesson completion rule instead of relying on random answers.
 */
function loadQuizSeeds() {
  const map = new Map();
  const root = path.resolve(__dirname, '..', '..');
  const coursesDir = path.join(root, 'content', 'courses');
  let files = [];
  try {
    files = fs.readdirSync(coursesDir).filter((name) => name.endsWith('.json'));
  } catch {
    return map;
  }
  for (const file of files) {
    try {
      const json = JSON.parse(fs.readFileSync(path.join(coursesDir, file), 'utf8'));
      for (const module of json.modules || []) {
        for (const lesson of module.lessons || []) {
          const quiz = lesson.quiz;
          if (!quiz || typeof quiz.id !== 'string') continue;
          map.set(quiz.id, {
            passPercent: typeof quiz.passPercent === 'number' ? quiz.passPercent : null,
            questions: new Map((quiz.questions || []).map((question) => [question.id, question])),
          });
        }
      }
    } catch {
      /* malformed content file — ignore in QA harness */
    }
  }
  return map;
}

const QUIZ_SEEDS = loadQuizSeeds();

const results = [];
const consoleLines = [];
const httpLines = [];
let playwrightInfo = null;
let page = null;
let context = null;
let browser = null;
let enrolled = false;

function ensureDirs() {
  for (const dir of [SCREENS_DIR, EVIDENCE_DIR]) fs.mkdirSync(dir, { recursive: true });
}

function record(id, status, detail, evidence) {
  const entry = { id, status, detail: detail || '', evidence: evidence || '' };
  results.push(entry);
  const marker = status.padEnd(7, ' ');
  console.log(`[${marker}] ${id} — ${entry.detail}`);
}

function fail(id, detail, evidence) {
  record(id, 'FAIL', detail, evidence);
}

function blocked(id, detail, evidence) {
  record(id, 'BLOCKED', detail, evidence);
}

function pass(id, detail, evidence) {
  record(id, 'PASS', detail, evidence);
}

/** Observation that is not a Package A pass/fail gate (kept out of the exit code). */
function info(id, detail, evidence) {
  record(id, 'INFO', detail, evidence);
}

function cmpVersionDesc(a, b) {
  const pa = String(a.version).split('.').map(Number);
  const pb = String(b.version).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const av = pa[i] || 0;
    const bv = pb[i] || 0;
    if (av !== bv) return bv - av;
  }
  return 0;
}

/** Resolve Playwright without installing anything. */
function resolvePlaywright() {
  const tried = [];
  if (process.env.QA_PLAYWRIGHT_PATH) {
    const candidate = path.resolve(process.env.QA_PLAYWRIGHT_PATH);
    try {
      return { module: require(candidate), source: candidate, version: readVersion(candidate) };
    } catch (error) {
      tried.push(`${candidate} (${error.code || error.message})`);
    }
  }
  try {
    const module = require('playwright');
    return { module, source: 'project node_modules', version: readVersion('playwright') };
  } catch (error) {
    tried.push(`project node_modules/playwright (${error.code || 'missing'})`);
  }

  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm-cache', '_npx'),
  ].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root)) {
      const packageJson = path.join(root, entry, 'node_modules', 'playwright', 'package.json');
      if (!fs.existsSync(packageJson)) continue;
      try {
        const version = JSON.parse(fs.readFileSync(packageJson, 'utf8')).version;
        candidates.push({ dir: path.dirname(packageJson), version });
      } catch {
        /* ignore malformed cache entry */
      }
    }
  }
  candidates.sort(cmpVersionDesc);
  for (const candidate of candidates) {
    try {
      return { module: require(candidate.dir), source: candidate.dir, version: candidate.version };
    } catch (error) {
      tried.push(`${candidate.dir} (${error.code || error.message})`);
    }
  }
  const error = new Error(`Playwright is not resolvable. Tried: ${tried.join('; ')}`);
  error.blocked = true;
  throw error;
}

function readVersion(packagePath) {
  try {
    const pkg = require(path.join(packagePath, 'package.json'));
    return pkg.version;
  } catch {
    return 'unknown';
  }
}

function wireObservers(targetPage) {
  targetPage.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    consoleLines.push({ kind: 'console', type: message.type(), text: message.text().slice(0, 1200), at: new Date().toISOString() });
  });
  targetPage.on('pageerror', (error) => {
    consoleLines.push({ kind: 'pageerror', text: String(error && error.message ? error.message : error).slice(0, 1200), at: new Date().toISOString() });
  });
  targetPage.on('requestfailed', (request) => {
    httpLines.push({ kind: 'requestfailed', method: request.method(), url: request.url(), failure: request.failure()?.errorText || '', at: new Date().toISOString() });
  });
  targetPage.on('request', (request) => {
    // Local-mode proof: any remote Supabase traffic is a defect for Package A acceptance.
    if (/\.supabase\.co\b/i.test(request.url())) {
      httpLines.push({ kind: 'remote-supabase-request', method: request.method(), url: request.url(), at: new Date().toISOString() });
    }
  });
  targetPage.on('response', (response) => {
    const url = response.url();
    if (!url.startsWith(WEB_ORIGIN) && !url.startsWith('http://127.0.0.1:') && !url.startsWith('http://localhost:')) return;
    if (!/\/api\//.test(url)) return;
    httpLines.push({ kind: 'response', status: response.status(), method: response.request().method(), url, at: new Date().toISOString() });
  });
}

async function settle(targetPage, ms = 900) {
  await targetPage.waitForTimeout(ms);
  try {
    await targetPage.waitForLoadState('networkidle', { timeout: 6000 });
  } catch {
    /* Metro keeps a websocket open; networkidle is best effort. */
  }
}

async function goto(targetPath, timeout = 120000) {
  const response = await page.goto(WEB_ORIGIN + targetPath, { waitUntil: 'domcontentloaded', timeout });
  await settle(page);
  return response;
}

async function shot(name, fullPage = true) {
  const file = path.join(SCREENS_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage }).catch(() => {});
  return file;
}

async function bodyText() {
  return (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
}

async function waitTestId(testId, timeout = 25000) {
  const locator = page.locator(`[data-testid="${testId}"]`).first();
  await locator.waitFor({ state: 'visible', timeout });
  return locator;
}

async function waitAnyTestId(testIds, timeout = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    for (const testId of testIds) {
      const locator = page.locator(`[data-testid="${testId}"]`).first();
      if (await locator.isVisible().catch(() => false)) return testId;
    }
    await page.waitForTimeout(250);
  }
  return null;
}

async function textOfTestId(testId) {
  const locator = page.locator(`[data-testid="${testId}"]`).first();
  if (!(await locator.count())) return '';
  return (await locator.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
}

async function clickTestId(testId, timeout = 20000) {
  const locator = await waitTestId(testId, timeout);
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.click({ timeout });
}

async function waitForTextInTestId(testId, regex, timeout = 25000) {
  const started = Date.now();
  let last = '';
  while (Date.now() - started < timeout) {
    last = await textOfTestId(testId);
    if (regex.test(last)) return last;
    await page.waitForTimeout(300);
  }
  throw new Error(`Timed out waiting for ${regex} in [${testId}], last="${last}"`);
}

async function clickText(text, timeout = 20000) {
  const locator = page.getByText(text, { exact: true }).first();
  await locator.waitFor({ state: 'visible', timeout });
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.click({ timeout });
}

async function notFoundVisible() {
  return page.getByText('Bu sayfa bulunamadı.', { exact: false }).first().isVisible().catch(() => false);
}

async function apiSessionVisible() {
  return page.evaluate(async () => {
    try {
      const response = await fetch('/api/auth/session', { headers: { Accept: 'application/json' } });
      const body = await response.json();
      return { status: response.status, hasSession: Boolean(body && body.data && body.data.session) };
    } catch (error) {
      return { status: 0, hasSession: false, error: String(error) };
    }
  });
}

async function uiLogin() {
  await goto('/login');
  const email = page.getByLabel('E-posta', { exact: true }).first();
  await email.waitFor({ state: 'visible', timeout: 25000 });
  await email.fill(EMAIL);
  const password = page.getByLabel('Parola', { exact: true }).first();
  await password.fill(PASSWORD);
  await shot('login-filled-390', false);
  const submit = page.getByRole('button', { name: 'Giriş Yap', exact: true }).first();
  await submit.click({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await page.waitForURL(/\/(home|my-learning|explore)/, { timeout: 20000 }).catch(() => {});
}

async function ensureAuthenticated() {
  const session = await apiSessionVisible();
  if (session.hasSession) {
    record('AUTH-COOKIE', 'PASS', 'Local session cookie resolves through /api/auth/session.', '');
    return;
  }
  if (!EMAIL || !PASSWORD) {
    const error = new Error('QA_EMAIL and QA_PASSWORD are required to sign in to the local authority.');
    error.blocked = true;
    throw error;
  }
  await uiLogin();
  const after = await apiSessionVisible();
  if (!after.hasSession) {
    fail('AUTH-LOGIN', 'UI sign-in did not produce a local authority session.', await shot('auth-login-failed-390'));
    const error = new Error('UI sign-in failed');
    error.handled = true;
    throw error;
  }
  pass('AUTH-LOGIN', `UI sign-in succeeded (session status ${after.status}).`);
}

async function registerOrLoginViaApi() {
  if (!EMAIL || !PASSWORD) {
    const error = new Error('QA_EMAIL and QA_PASSWORD are required (set them for this run only).');
    error.blocked = true;
    throw error;
  }
  await goto('/');
  const outcome = await page.evaluate(async ({ email, password }) => {
    const register = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password, displayName: 'QA Package A', acceptTerms: true }),
    });
    if (register.status === 201) return { kind: 'register', status: register.status };
    if (register.status === 409) {
      const login = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      return { kind: 'login', status: login.status };
    }
    const text = (await register.text().catch(() => '')).slice(0, 400);
    return { kind: 'error', status: register.status, text };
  }, { email: EMAIL, password: PASSWORD });

  if (outcome.status !== 201 && outcome.status !== 200) {
    fail('AUTH-API', `Authority register/login failed: ${outcome.kind} ${outcome.status} ${outcome.text || ''}`.trim());
    const error = new Error('Authority auth bootstrap failed');
    error.handled = true;
    throw error;
  }
  pass('AUTH-API', `Local authority ${outcome.kind} returned ${outcome.status} (web-session cookie expected in-browser).`);
  await goto('/home');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page, 1400);
  const session = await apiSessionVisible();
  if (!session.hasSession) {
    await uiLogin();
  }
}

const BANNED_UI = [
  { label: 'XP', pattern: /\bXP\b/ },
  { label: 'seri/streak', pattern: /\bseri\b/i },
  { label: 'taç/crown', pattern: /taç|kingdom|crown/i },
  { label: 'premium', pattern: /premium/i },
  { label: 'fiyat/price', pattern: /fiyat|₺|\bTRY\b/i },
  { label: 'sahte mentor', pattern: /mentor/i },
];

async function checkRemoteSupabase() {
  const remote = httpLines.filter((line) => line.kind === 'remote-supabase-request');
  if (remote.length === 0) {
    pass('A-LOCAL-ONLY', 'No remote Supabase request observed during the browser journey.');
  } else {
    fail(
      'A-LOCAL-ONLY',
      `${remote.length} remote Supabase request(s) observed; local-mode journey must use the local authority only.`,
      path.join(SCREENS_DIR, `http-${PHASE}-${STAMP}.jsonl`),
    );
  }
}

async function scanForbiddenUi(screenName) {
  const text = await bodyText();
  const hits = BANNED_UI.filter((item) => item.pattern.test(text)).map((item) => item.label);
  if (hits.length) {
    record(
      `UI-NOFAKE-${screenName}`,
      'FAIL',
      `Possible forbidden monetization/gamification labels: ${hits.join(', ')}. Manual false-positive check required.`,
      await shot(`ui-nofake-${screenName.toLowerCase()}-390`),
    );
  } else {
    pass(`UI-NOFAKE-${screenName}`, 'No XP/streak/crown/premium/price/mentor label found in visible text.');
  }
}

async function guestPhase() {
  console.log('\n=== GUEST: Keşfet + Kurs Detayı + Önizleme ===');

  await goto('/explore');
  const exploreText = await bodyText();
  const exploreOk = /Python|Keşfet|Keşif/i.test(exploreText);
  if (!exploreOk) {
    fail('A-EXPLORE', 'Explore route did not render expected catalog UI.', await shot('guest-explore-390'));
  } else {
    pass('A-EXPLORE', 'Explore route rendered the local public catalog.', await shot('guest-explore-390'));
  }
  await scanForbiddenUi('Explore');

  await goto('/home');
  await settle(page, 1200);
  await scanForbiddenUi('Home');

  await goto(`/course/${COURSE_SLUG}`);
  const detailText = await bodyText();
  if (/Bu sayfa bulunamadı/.test(detailText)) {
    fail('A-DETAIL-GUEST', 'Public course detail route returned the Expo Router not-found screen.', await shot('guest-detail-notfound-390'));
  } else {
    await waitTestId('course-detail-screen', 25000).catch(() => {});
    const cta = await textOfTestId('course-primary-cta');
    const detailTextAfterLoad = await bodyText();
    if (!/Giriş Yap/.test(cta)) {
      fail('A-DETAIL-GUEST', `Guest course detail CTA should be "Giriş Yap"; observed "${cta}".`, await shot('guest-detail-390'));
    } else if (!/Python/i.test(detailTextAfterLoad)) {
      fail('A-DETAIL-GUEST', 'Guest course detail rendered without course metadata.', await shot('guest-detail-390'));
    } else {
      pass('A-DETAIL-GUEST', 'Guest can open the public course detail; CTA is "Giriş Yap".', await shot('guest-detail-390'));
    }
    await scanForbiddenUi('CourseDetail');

    // Guest curriculum headers are public; lesson bodies stay locked.
    if (await page.getByText('Müfredat', { exact: true }).first().isVisible().catch(() => false)) {
      await clickText('Müfredat');
      const guestCurriculum = await waitAnyTestId(['course-public-curriculum'], 15000);
      const guestHeaders = await page.locator('[data-testid="course-public-lesson-header"]').count();
      const lockedText = await page.getByText('Kursa kaydolunca açılır', { exact: false }).count();
      if (guestCurriculum && guestHeaders >= 1 && lockedText >= 1) {
        pass('A-GUEST-CURRICULUM', `Guest sees ${guestHeaders} curriculum headers; lesson bodies show "Kursa kaydolunca açılır".`, await shot('guest-curriculum-390'));
      } else {
        fail('A-GUEST-CURRICULUM', `Guest curriculum missing or unlocked (headers=${guestHeaders}, lockedLabels=${lockedText}).`, await shot('guest-curriculum-390'));
      }
      await clickText('Hakkında').catch(() => {});
    } else {
      fail('A-GUEST-CURRICULUM', 'Guest course detail has no Müfredat tab.', await shot('guest-curriculum-390'));
    }
  }

  // In-page preview (current implementation) — proves local preview API and guest access.
  const previewButton = page.getByRole('button', { name: 'Dersi önizle', exact: true }).first();
  if (await previewButton.isVisible().catch(() => false)) {
    await previewButton.click();
    const previewSignal = await waitAnyTestId(['course-preview'], 15000);
    const previewText = await bodyText();
    if (previewSignal || /Ders önizlemesi/.test(previewText)) {
      pass('A-PREVIEW-INPAGE', 'Guest in-page preview rendered local blocks ("Ders önizlemesi").', await shot('guest-preview-inpage-390'));
    } else {
      fail('A-PREVIEW-INPAGE', 'Preview control existed but preview content did not render.', await shot('guest-preview-inpage-390'));
    }
  } else {
    info('A-PREVIEW-INPAGE', 'No in-page preview control; the separate preview route is the Package A gate.', await shot('guest-detail-no-preview-390'));
  }

  // Separate route required by Package A.
  let previewRoute = null;
  for (const candidate of PREVIEW_ROUTE_CANDIDATES) {
    await goto(candidate);
    if (!(await notFoundVisible())) {
      previewRoute = candidate;
      break;
    }
  }
  if (!previewRoute) {
    fail(
      'A-PREVIEW-ROUTE',
      `No separate /course-preview/[id] route found. Tried: ${PREVIEW_ROUTE_CANDIDATES.join(', ')}.`,
      await shot('guest-preview-route-missing-390'),
    );
  } else {
    const screen = await waitAnyTestId(['course-preview-screen'], 20000);
    const text = await bodyText();
    const guestCta = await textOfTestId('course-preview-cta');
    if (screen && /Önizleme|Kursa Katıl|Kursa Devam Et/i.test(text) && !/Bu sayfa bulunamadı/.test(text)) {
      pass(
        'A-PREVIEW-ROUTE',
        `Guest preview route works at ${previewRoute}; CTA="${guestCta || 'n/a'}".`,
        await shot('guest-preview-route-390'),
      );
    } else {
      fail('A-PREVIEW-ROUTE', `Route ${previewRoute} exists but did not render preview content.`, await shot('guest-preview-route-390'));
    }
  }

  await checkRemoteSupabase();
}

async function openCourseDetailAsStudent() {
  await goto(`/course/${COURSE_SLUG}`);
  await waitTestId('course-primary-cta', 30000);
  let cta = await textOfTestId('course-primary-cta');
  if (/Giriş Yap/.test(cta)) {
    await uiLogin();
    await goto(`/course/${COURSE_SLUG}`);
    await waitTestId('course-primary-cta', 30000);
    cta = await textOfTestId('course-primary-cta');
  }
  return cta;
}

async function learningPhase() {
  console.log('\n=== LEARNING: Katıl → Öğrenimim → Modüller → Yazılı Ders → YouTube ===');
  if (!EMAIL || !PASSWORD) {
    const error = new Error('QA_EMAIL and QA_PASSWORD are required for the learning phase.');
    error.blocked = true;
    throw error;
  }
  await registerOrLoginViaApi();

  let cta = await openCourseDetailAsStudent();
  if (/Giriş Yap/.test(cta)) {
    fail('A-AUTH-SESSION', 'Course detail still treats the browser as guest after sign-in.', await shot('learning-auth-guest-390'));
    const error = new Error('Session not visible to the app');
    error.handled = true;
    throw error;
  }

  if (/Kursa Kaydol/.test(cta)) {
    await clickTestId('course-primary-cta');
    try {
      await waitForTextInTestId('course-primary-cta', /Başla|Devam et/, 30000);
      pass('A-ENROLL', 'Join CTA produced an active local enrollment.', await shot('learning-enrolled-390'));
      enrolled = true;
    } catch {
      const snack = await textOfTestId('course-snackbar');
      fail('A-ENROLL', `Enrollment did not reach "Başla/Devam et". Snackbar: "${snack}".`, await shot('learning-enroll-failed-390'));
    }
  } else if (/Başla|Devam et/.test(cta)) {
    pass('A-ENROLL', 'Account already has an active enrollment (resume path).', await shot('learning-enrolled-390'));
    enrolled = true;
  } else {
    fail('A-ENROLL', `Unexpected enrollment CTA "${cta}".`, await shot('learning-enroll-unknown-390'));
  }

  await goto('/my-learning');
  const myLearningCard = page.locator(`[data-testid="local-my-learning-course-${COURSE_ID}"]`).first();
  if (await myLearningCard.waitFor({ state: 'visible', timeout: 25000 }).then(() => true).catch(() => false)) {
    pass('A-MY-LEARNING', 'My Learning lists the enrolled Python course from the local authority.', await shot('learning-my-learning-390'));
  } else {
    fail('A-MY-LEARNING', 'My Learning did not list the enrolled course card.', await shot('learning-my-learning-390'));
  }
  await scanForbiddenUi('MyLearning');

  await goto(`/course/${COURSE_SLUG}`);
  await waitTestId('course-detail-segment', 30000).catch(() => {});
  if (await page.getByText('Müfredat', { exact: true }).first().isVisible().catch(() => false)) {
    await clickText('Müfredat');
    const curriculumVisible = await waitAnyTestId(['course-public-curriculum'], 15000);
    const headers = await page.locator('[data-testid="course-public-lesson-header"]').count();
    const moduleMarkers = await page.getByText(/^MODÜL \d+$/).count();
    if (curriculumVisible && headers >= 1) {
      pass('A-CURRICULUM', `Local curriculum rendered: ${headers} lesson rows, ${moduleMarkers} module headers.`, await shot('learning-modules-390'));
    } else {
      fail('A-CURRICULUM', `Curriculum tab rendered without local modules (headers=${headers}).`, await shot('learning-modules-390'));
    }
  } else {
    fail('A-CURRICULUM', 'Curriculum tab control was not visible on the local course detail.', await shot('learning-modules-missing-390'));
  }

  // Quiz lesson (m1-l2) carries the seeded YouTube block and the quiz-pass CTA; manual completion is hidden.
  await goto(`/lesson/${LESSON_WITH_VIDEO}?courseId=${COURSE_ID}`);
  const lessonMarker = await waitAnyTestId(['local-lesson-quiz-cta', 'local-lesson-complete', 'lesson-error-state', 'lesson-loading-state'], 30000);
  if (lessonMarker === 'lesson-error-state' || lessonMarker === null) {
    fail('A-LESSON', 'Written lesson did not load from the local authority.', await shot('learning-lesson-failed-390'));
    return;
  }
  pass('A-LESSON', `Written quiz lesson rendered local blocks (marker=${lessonMarker}).`, await shot('learning-lesson-390'));
  await scanForbiddenUi('Lesson');

  const quizCtaVisible = await page.locator('[data-testid="local-lesson-quiz-cta"]').first().isVisible().catch(() => false);
  const manualCompleteOnQuizLesson = await page.locator('[data-testid="local-lesson-complete"]').count();
  if (quizCtaVisible && manualCompleteOnQuizLesson === 0) {
    pass('A-QUIZ-CTA', 'Quiz lesson shows the "Sınava Geç" CTA and hides the manual completion button.', await shot('learning-quiz-cta-390'));
  } else if (quizCtaVisible) {
    fail('A-QUIZ-CTA', `Quiz lesson still renders a manual completion control (count=${manualCompleteOnQuizLesson}).`, await shot('learning-quiz-cta-390'));
  } else {
    fail('A-QUIZ-CTA', 'Quiz lesson did not render the "Sınava Geç" CTA.', await shot('learning-quiz-cta-390'));
  }

  const iframeCount = await page.locator('iframe[src*="youtube"]').count();
  if (iframeCount > 0) {
    const src = await page.locator('iframe[src*="youtube"]').first().getAttribute('src');
    const embedOk = /youtube(-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{11}/.test(src || '');
    const isApi = /enablejsapi=1/.test(src || '');
    record(
      'A-YOUTUBE-WEB',
      embedOk ? 'PASS' : 'FAIL',
      `iframe present (count=${iframeCount}); src=${src}; officialEmbed=${embedOk}; iframeApi=${isApi}. Playback itself is NOT asserted here (headless/network).`,
      await shot('learning-youtube-390'),
    );
    // Never claim playback from iframe presence alone; a real user gesture/network is required.
    record(
      'A-YOUTUBE-PLAYBACK',
      'BLOCKED',
      'Iframe presence is evidenced; actual playback was not asserted (headless, no user gesture, network unverified).',
      await shot('learning-youtube-390'),
    );
  } else {
    fail('A-YOUTUBE-WEB', 'No YouTube iframe found in the seeded lesson; seed/rendering not wired.', await shot('learning-youtube-missing-390'));
  }

  // Manual completion lives on the plain reading lesson (m1-l1, no quiz gate).
  await goto(`/lesson/${LESSON_READING}?courseId=${COURSE_ID}`);
  const readingMarker = await waitAnyTestId(['local-lesson-complete', 'lesson-error-state'], 30000);
  if (readingMarker !== 'local-lesson-complete') {
    fail('A-LESSON-READING', 'Reading lesson did not render the manual completion control.', await shot('learning-reading-failed-390'));
    return;
  }
  const readingQuizCta = await page.locator('[data-testid="local-lesson-quiz-cta"]').count();
  if (readingQuizCta === 0) {
    pass('A-LESSON-READING', 'Reading lesson keeps the manual "Dersi tamamla" control and no quiz CTA.', await shot('learning-reading-390'));
  } else {
    fail('A-LESSON-READING', 'Reading lesson unexpectedly rendered a quiz CTA.', await shot('learning-reading-390'));
  }

  // Completion + reload persistence on the reading lesson.
  try {
    await clickTestId('local-lesson-complete');
    await waitForTextInTestId('local-lesson-complete', /tamamlandı/i, 25000);
    pass('A-COMPLETE', 'Lesson completion was accepted by the local authority.', await shot('learning-completed-390'));
  } catch (error) {
    fail('A-COMPLETE', `Lesson completion failed: ${error.message}`, await shot('learning-complete-failed-390'));
  }

  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page, 1600);
  const afterReload = await waitAnyTestId(['local-lesson-complete', 'lesson-error-state'], 25000);
  if (afterReload === 'local-lesson-complete') {
    const text = await textOfTestId('local-lesson-complete');
    if (/tamamlandı/i.test(text)) {
      pass('A-RELOAD-PERSIST', 'After a page reload the lesson still shows completed from SQLite.', await shot('learning-reload-completed-390'));
    } else {
      fail('A-RELOAD-PERSIST', `After reload the completion button reads "${text}".`, await shot('learning-reload-completed-390'));
    }
  } else {
    fail('A-RELOAD-PERSIST', 'Lesson did not render after reload.', await shot('learning-reload-failed-390'));
  }

  if (HOLD_FOR_RESTART) {
    console.log('\n--- Restart the local authority now (same LOCALAPPDATA + DB), wait for it to listen, then press Enter here. ---');
    await new Promise((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question('', () => { rl.close(); resolve(); });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page, 2000);
    const held = await waitAnyTestId(['local-lesson-complete', 'lesson-error-state'], 30000);
    if (held === 'local-lesson-complete' && /tamamlandı/i.test(await textOfTestId('local-lesson-complete'))) {
      pass('A-RESTART-PERSIST', 'After authority restart + reload (same cookie) completion persisted.', await shot('learning-restart-completed-390'));
    } else {
      fail('A-RESTART-PERSIST', 'After authority restart completion was not restored.', await shot('learning-restart-failed-390'));
    }
    await goto('/my-learning');
    if (await page.locator(`[data-testid="local-my-learning-course-${COURSE_ID}"]`).first().isVisible().catch(() => false)) {
      pass('A-RESTART-MY-LEARNING', 'Enrollment still listed after authority restart.', await shot('learning-restart-my-learning-390'));
    } else {
      fail('A-RESTART-MY-LEARNING', 'Enrollment missing after authority restart.', await shot('learning-restart-my-learning-390'));
    }
  }

  await checkRemoteSupabase();
}

async function visibleQuestion() {
  const types = ['single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image'];
  for (const type of types) {
    const locator = page.locator(`[data-testid^="${type}-question-"]`).first();
    if (await locator.isVisible().catch(() => false)) {
      const testId = await locator.getAttribute('data-testid').catch(() => null);
      const questionId = testId ? testId.slice(`${type}-question-`.length) : null;
      return { type, questionId };
    }
  }
  return null;
}

function seedQuestion(quizId, questionId) {
  const quiz = QUIZ_SEEDS.get(quizId);
  if (!quiz || !questionId) return null;
  return quiz.questions.get(questionId) || null;
}

async function clickIfVisible(selector) {
  const locator = page.locator(selector).first();
  if (!(await locator.isVisible().catch(() => false))) return false;
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.click({ timeout: 10000 }).catch(() => {});
  return true;
}

/** Seed-aware answering; falls back to the previous naive strategy for unknown questions. */
async function answerCurrentQuestion(quizId) {
  const visible = await visibleQuestion();
  if (!visible) return null;
  const seed = seedQuestion(quizId, visible.questionId);
  if (!seed) return answerNaively();

  const correct = (seed.options || []).filter((option) => option.isCorrect);

  if (seed.type === 'single' && correct[0]) {
    return (await clickIfVisible(`[data-testid="single-option-${correct[0].id}"]`)) ? 'single' : null;
  }
  if (seed.type === 'boolean' && correct[0]) {
    return (await clickIfVisible(`[data-testid="boolean-option-${correct[0].id}"]`)) ? 'boolean' : null;
  }
  if (seed.type === 'multiple') {
    let clicked = false;
    for (const option of correct) {
      clicked = (await clickIfVisible(`[data-testid="multi-option-${option.id}"]`)) || clicked;
      await page.waitForTimeout(120);
    }
    return clicked ? 'multiple' : null;
  }
  if (seed.type === 'fill' && correct[0]) {
    const input = page.locator('[data-testid="fill-blank-input"]').first();
    if (!(await input.isVisible().catch(() => false))) return null;
    await input.fill(String(correct[0].label || ''));
    return 'fill';
  }
  if (seed.type === 'ordering') {
    const desired = [...(seed.options || [])].sort((a, b) => Number(a.matchKey || a.position || 0) - Number(b.matchKey || b.position || 0)).map((option) => option.id);
    const rowIds = async () => {
      const handles = await page.locator('[data-testid^="ordering-row-"]').all();
      const ids = [];
      for (const handle of handles) {
        const testId = await handle.getAttribute('data-testid').catch(() => null);
        if (testId) ids.push(testId.slice('ordering-row-'.length));
      }
      return ids;
    };
    for (let targetIndex = 0; targetIndex < desired.length; targetIndex += 1) {
      for (let guard = 0; guard < desired.length + 2; guard += 1) {
        const currentIds = await rowIds();
        const currentIndex = currentIds.indexOf(desired[targetIndex]);
        if (currentIndex <= targetIndex) break;
        await clickIfVisible(`[data-testid="ordering-move-up-${desired[targetIndex]}"]`);
        await page.waitForTimeout(150);
      }
    }
    await clickIfVisible(`[data-testid="ordering-confirm-${seed.id}"]`);
    return 'ordering';
  }
  if (seed.type === 'matching') {
    const prompts = [...(seed.options || [])].sort((a, b) => Number(a.position || 0) - Number(b.position || 0));
    let clicked = false;
    for (const prompt of prompts) {
      if (!prompt.matchKey) continue;
      await clickIfVisible(`[data-testid="matching-prompt-${prompt.id}"]`);
      await page.waitForTimeout(120);
      clicked = (await clickIfVisible(`[data-testid="matching-target-${prompt.matchKey}"]`)) || clicked;
      await page.waitForTimeout(120);
    }
    return clicked ? 'matching' : null;
  }
  if (seed.type === 'image') {
    const regionId = correct[0] ? correct[0].matchKey : null;
    if (regionId) {
      if (await clickIfVisible(`[data-testid="image-a11y-region-${regionId}"]`)) return 'image';
      if (await clickIfVisible(`[data-testid="image-overlay-region-${regionId}"]`)) return 'image';
    }
    if (await clickIfVisible('[data-testid="image-point-center-btn"]')) return 'image';
    return null;
  }
  return null;
}

async function answerNaively() {
  const clickFirst = async (selector) => {
    const locator = page.locator(selector).first();
    if (await locator.isVisible().catch(() => false)) {
      await locator.scrollIntoViewIfNeeded().catch(() => {});
      await locator.click({ timeout: 10000 }).catch(() => {});
      return true;
    }
    return false;
  };

  if (await clickFirst('[data-testid^="single-option-"]')) return 'single';
  if (await clickFirst('[data-testid^="boolean-option-"]')) return 'boolean';

  const multiOptions = page.locator('[data-testid^="multi-option-"]');
  if (await multiOptions.count()) {
    for (let i = 0; i < Math.min(2, await multiOptions.count()); i += 1) {
      await multiOptions.nth(i).scrollIntoViewIfNeeded().catch(() => {});
      await multiOptions.nth(i).click({ timeout: 10000 }).catch(() => {});
    }
    return 'multiple';
  }

  const fill = page.locator('[data-testid="fill-blank-input"]').first();
  if (await fill.isVisible().catch(() => false)) {
    await fill.fill('deneme');
    return 'fill';
  }

  const orderingConfirm = page.locator('[data-testid^="ordering-confirm-"]').first();
  if (await orderingConfirm.isVisible().catch(() => false)) {
    await orderingConfirm.scrollIntoViewIfNeeded().catch(() => {});
    await orderingConfirm.click({ timeout: 10000 }).catch(() => {});
    return 'ordering';
  }

  const prompts = page.locator('[data-testid^="matching-prompt-"]');
  const promptCount = await prompts.count();
  if (promptCount > 0) {
    const targets = page.locator('[data-testid^="matching-target-"]');
    const targetCount = await targets.count();
    for (let i = 0; i < promptCount; i += 1) {
      await prompts.nth(i).click({ timeout: 10000 }).catch(() => {});
      if (targetCount > 0) {
        await targets.nth(i % targetCount).click({ timeout: 10000 }).catch(() => {});
      }
    }
    return 'matching';
  }

  if (await clickFirst('[data-testid="image-point-center-btn"]')) return 'image';
  if (await clickFirst('[data-testid^="image-a11y-region-"]')) return 'image';
  if (await clickFirst('[data-testid^="image-overlay-region-"]')) return 'image';
  return null;
}

async function quizPhase() {
  console.log('\n=== QUIZ: 7 tip + çift submit tek attempt ===');
  await ensureAuthenticated();
  const seenTypes = new Set();
  let firstQuizVerified = false;

  for (const quizId of QUIZ_IDS) {
    console.log(`\n-- quiz ${quizId}`);
    await goto(`/quiz/${quizId}?courseId=${COURSE_ID}&lessonId=${LESSON_WITH_VIDEO}`);
    const marker = await waitAnyTestId(['quiz-screen', 'quiz-error-state', 'quiz-empty-state', 'quiz-loading-state'], 30000);
    if (marker !== 'quiz-screen') {
      fail(`A-QUIZ-${quizId}`, `Quiz route ended in ${marker || 'no known state'} (local quiz HTTP/proxy not available?).`, await shot(`quiz-${quizId}-unavailable-390`));
      await goto('/my-learning');
      continue;
    }
    if (quizId === QUIZ_IDS[0]) await scanForbiddenUi(`Quiz-${quizId}`);

    let answerLoopOk = false;
    for (let step = 0; step < 14; step += 1) {
      const type = await answerCurrentQuestion(quizId);
      if (type) seenTypes.add(type);
      await page.waitForTimeout(350);

      const next = page.locator('[data-testid="quiz-next-btn"]').first();
      const nextVisible = await next.isVisible().catch(() => false);
      const submit = page.locator('[data-testid="quiz-submit-btn"]').first();
      const submitVisible = await submit.isVisible().catch(() => false);
      if (nextVisible) {
        await next.click({ timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(400);
        continue;
      }
      if (submitVisible) {
        answerLoopOk = true;
        break;
      }
      break;
    }

    const validationError = await textOfTestId('quiz-validation-error');
    if (!answerLoopOk) {
      fail(`A-QUIZ-${quizId}`, `Could not reach a ready submit state. Validation: "${validationError}".`, await shot(`quiz-${quizId}-not-ready-390`));
      continue;
    }
    if (validationError) {
      fail(`A-QUIZ-${quizId}`, `Answer validation error: "${validationError}".`, await shot(`quiz-${quizId}-validation-390`));
      continue;
    }

    const submit = page.locator('[data-testid="quiz-submit-btn"]').first();
    const disabled = await submit.getAttribute('aria-disabled').catch(() => null);
    if (disabled === 'true') {
      fail(`A-QUIZ-${quizId}`, 'Submit stayed disabled after answering all questions.', await shot(`quiz-${quizId}-submit-disabled-390`));
      continue;
    }

    const postsBefore = httpLines.filter((line) => line.kind === 'response' && line.method === 'POST' && /\/api\/quizzes\/[^/]+\/attempts$/.test(line.url)).length;
    if (!firstQuizVerified) {
      // Double-submit probe: two rapid clicks must still produce one attempt POST.
      await Promise.all([
        submit.click({ timeout: 15000 }).catch(() => {}),
        page.waitForTimeout(40).then(() => submit.click({ force: true, timeout: 5000 }).catch(() => {})),
      ]);
    } else {
      await submit.click({ timeout: 15000 }).catch(() => {});
    }

    const resultMarker = await waitAnyTestId(['quiz-result-verified', 'quiz-result-error', 'quiz-result-pending'], 30000);
    const postsAfter = httpLines.filter((line) => line.kind === 'response' && line.method === 'POST' && /\/api\/quizzes\/[^/]+\/attempts$/.test(line.url)).length;
    const posts = postsAfter - postsBefore;

    if (resultMarker === 'quiz-result-verified') {
      const receiptText = await textOfTestId('quiz-result-verified');
      const percentMatch = /(\d{1,3})\s*\/\s*100|%\s*(\d{1,3})|(\d{1,3})\s*%/.exec(receiptText);
      record(
        `A-QUIZ-SCORE-${quizId}`,
        percentMatch ? 'PASS' : 'INFO',
        `Verified receipt rendered${percentMatch ? ` with score signal "${percentMatch[0]}"` : ' (score text not machine-parsed)'}.`,
        await shot(`quiz-${quizId}-result-390`),
      );
      if (!firstQuizVerified) {
        if (posts === 1) {
          pass('A-QUIZ-DOUBLE-SUBMIT', 'Two rapid submit clicks produced exactly one attempt POST and one verified receipt.', await shot('quiz-result-390'));
        } else {
          fail('A-QUIZ-DOUBLE-SUBMIT', `Double submit produced ${posts} attempt POSTs (expected 1).`, await shot('quiz-result-390'));
        }
        firstQuizVerified = true;
        await scanForbiddenUi(`QuizResult-${quizId}`);
      }
      pass(`A-QUIZ-${quizId}`, 'Quiz submitted and received a verified local receipt.', await shot(`quiz-${quizId}-result-390`));
    } else if (resultMarker === 'quiz-result-pending') {
      blocked(`A-QUIZ-${quizId}`, 'Quiz result stayed pending (sync/receipt path not verified).', await shot(`quiz-${quizId}-pending-390`));
    } else {
      const text = await bodyText();
      fail(`A-QUIZ-${quizId}`, `Quiz result not verified: ${resultMarker || 'none'}; page="${text.slice(0, 300)}"`, await shot(`quiz-${quizId}-failed-390`));
    }

    if (firstQuizVerified && quizId === QUIZ_IDS[0]) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page, 1600);
      const reloadMarker = await waitAnyTestId(['quiz-result-verified', 'quiz-result-error', 'quiz-screen'], 25000);
      if (reloadMarker === 'quiz-result-verified') {
        pass('A-QUIZ-RELOAD', 'Verified quiz receipt survived a page reload.', await shot('quiz-reload-result-390'));
      } else {
        // Package A's reload gate is lesson progress; receipt restore is observed, not a hard gate.
        info('A-QUIZ-RELOAD', `Quiz result after reload was ${reloadMarker || 'unknown'} (observed only).`, await shot('quiz-reload-result-390'));
      }

      // quiz_pass rule: the quiz lesson must be 100% completed by the verified receipt.
      await goto(`/lesson/${LESSON_WITH_VIDEO}?courseId=${COURSE_ID}`);
      await waitAnyTestId(['local-lesson-quiz-card', 'lesson-error-state'], 25000);
      const quizCard = await textOfTestId('local-lesson-quiz-card');
      if (/Tamamlandı/.test(quizCard)) {
        pass('A-QUIZ-LESSON-COMPLETE', 'Quiz-pass lesson shows the completed badge after a verified receipt.', await shot('quiz-lesson-completed-390'));
      } else {
        fail('A-QUIZ-LESSON-COMPLETE', `Quiz lesson was not marked completed after a verified receipt (card="${quizCard.slice(0, 160)}").`, await shot('quiz-lesson-not-completed-390'));
      }
    }
  }

  const required = ['single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image'];
  const missing = required.filter((type) => !seenTypes.has(type));
  if (missing.length === 0) {
    pass('A-QUIZ-TYPES', 'All seven question types rendered across the seeded quizzes.', '');
  } else {
    fail('A-QUIZ-TYPES', `Question types not observed: ${missing.join(', ')}. Seen: ${Array.from(seenTypes).join(', ') || 'none'}.`, await shot('quiz-types-missing-390'));
  }
}

async function afterRestartPhase() {
  console.log('\n=== AFTER RESTART: fresh browser sign-in + persisted learning ===');
  if (!EMAIL || !PASSWORD) {
    const error = new Error('QA_EMAIL and QA_PASSWORD are required for the after-restart phase.');
    error.blocked = true;
    throw error;
  }
  await goto('/login');
  await uiLogin();
  await goto('/my-learning');
  if (await page.locator(`[data-testid="local-my-learning-course-${COURSE_ID}"]`).first().isVisible().catch(() => false)) {
    pass('A-RESTART-AUTH', 'Account session can be re-established after authority restart; enrollment persisted.', await shot('restart-my-learning-390'));
  } else {
    fail('A-RESTART-AUTH', 'Enrollment not visible after restart + fresh sign-in.', await shot('restart-my-learning-390'));
  }

  await goto(`/lesson/${LESSON_READING}?courseId=${COURSE_ID}`);
  await waitAnyTestId(['local-lesson-complete', 'lesson-error-state'], 30000);
  const completion = await textOfTestId('local-lesson-complete');
  if (/tamamlandı/i.test(completion)) {
    pass('A-RESTART-PROGRESS', 'Reading lesson completion persisted across authority restart.', await shot('restart-lesson-completed-390'));
  } else {
    fail('A-RESTART-PROGRESS', `Reading lesson completion missing after restart (button="${completion}").`, await shot('restart-lesson-completed-390'));
  }

  await goto(`/lesson/${LESSON_WITH_VIDEO}?courseId=${COURSE_ID}`);
  await waitAnyTestId(['local-lesson-quiz-card', 'lesson-error-state'], 30000);
  const quizCard = await textOfTestId('local-lesson-quiz-card');
  if (/Tamamlandı/.test(quizCard)) {
    pass('A-RESTART-QUIZ-PROGRESS', 'Quiz-pass lesson completion persisted across authority restart.', await shot('restart-quiz-lesson-completed-390'));
  } else {
    fail('A-RESTART-QUIZ-PROGRESS', `Quiz lesson completion missing after restart (card="${quizCard.slice(0, 160)}").`, await shot('restart-quiz-lesson-completed-390'));
  }
}

function writeArtifacts() {
  const summary = {
    phase: PHASE,
    startedAt: STARTED_AT.toISOString(),
    finishedAt: new Date().toISOString(),
    webOrigin: WEB_ORIGIN,
    playwright: playwrightInfo,
    counts: {
      pass: results.filter((r) => r.status === 'PASS').length,
      fail: results.filter((r) => r.status === 'FAIL').length,
      blocked: results.filter((r) => r.status === 'BLOCKED').length,
      info: results.filter((r) => r.status === 'INFO').length,
    },
    results,
  };
  fs.writeFileSync(path.join(SCREENS_DIR, `summary-${PHASE}-${STAMP}.json`), JSON.stringify(summary, null, 2));
  fs.writeFileSync(
    path.join(SCREENS_DIR, `console-${PHASE}-${STAMP}.jsonl`),
    consoleLines.map((line) => JSON.stringify(line)).join('\n') + (consoleLines.length ? '\n' : ''),
  );
  fs.writeFileSync(
    path.join(SCREENS_DIR, `http-${PHASE}-${STAMP}.jsonl`),
    httpLines.map((line) => JSON.stringify(line)).join('\n') + (httpLines.length ? '\n' : ''),
  );
  console.log(`\nArtifacts: ${path.join(SCREENS_DIR, `summary-${PHASE}-${STAMP}.json`)}`);
  console.log(`Results: PASS=${summary.counts.pass} FAIL=${summary.counts.fail} BLOCKED=${summary.counts.blocked} INFO=${summary.counts.info}`);
}

async function main() {
  ensureDirs();
  if (!['guest', 'learning', 'quiz', 'after-restart', 'all'].includes(PHASE)) {
    console.error(`Unknown --phase "${PHASE}". Use guest|learning|quiz|after-restart|all.`);
    process.exitCode = 3;
    return;
  }

  playwrightInfo = resolvePlaywright();
  console.log(`Playwright ${playwrightInfo.version} from ${playwrightInfo.source}`);

  const probe = await fetch(WEB_ORIGIN + '/', { redirect: 'manual' }).catch((error) => ({ error: String(error) }));
  if (!probe || probe.error || probe.status >= 500) {
    blocked('ENV-WEB', `Expo Web origin ${WEB_ORIGIN} is not reachable (${probe?.error || probe?.status}). Start the runbook servers first.`);
    writeArtifacts();
    process.exitCode = 3;
    return;
  }

  browser = await playwrightInfo.module.chromium.launch({ headless: !HEADED });
  context = await browser.newContext({
    baseURL: WEB_ORIGIN,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
  });
  page = await context.newPage();
  page.setDefaultTimeout(25000);
  wireObservers(page);

  try {
    if (PHASE === 'guest' || PHASE === 'all') await guestPhase();
    if (PHASE === 'learning' || PHASE === 'all') await learningPhase();
    if (PHASE === 'quiz' || PHASE === 'all') await quizPhase();
    if (PHASE === 'after-restart') await afterRestartPhase();
  } catch (error) {
    if (!error.handled) {
      if (error.blocked) blocked('RUNNER', error.message);
      else fail('RUNNER', error.message || String(error));
    }
    await shot(`runner-error-${PHASE}`);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    writeArtifacts();
  }

  const failed = results.some((r) => r.status === 'FAIL');
  const blockedOnly = !failed && results.some((r) => r.status === 'BLOCKED');
  process.exitCode = failed ? 2 : blockedOnly ? 3 : 0;
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  ensureDirs();
  record('RUNNER-FATAL', 'BLOCKED', String(error && error.message ? error.message : error));
  writeArtifacts();
  process.exitCode = 3;
});