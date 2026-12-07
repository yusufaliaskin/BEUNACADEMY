#!/usr/bin/env node
'use strict';

// Supplemental pass for real routes omitted by the main V15 visual matrix.
// Structural routes and data-dependent dynamic routes without a known safe fixture
// are recorded as classified exclusions rather than fabricated.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { fillLogin } = require('./v15-hosted-smoke.cjs');

function resolvePlaywright() {
  if (process.env.PW_PATH) return require(process.env.PW_PATH);
  try { return require('playwright'); } catch (_) {
    const root = path.join(os.homedir(), 'AppData', 'Local', 'npm-cache', '_npx');
    for (const dir of fs.readdirSync(root)) {
      const candidate = path.join(root, dir, 'node_modules', 'playwright');
      if (fs.existsSync(candidate)) return require(candidate);
    }
    throw new Error('Playwright unavailable; set PW_PATH');
  }
}

const ROOT = path.resolve(__dirname, '..', '..');
const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18085').replace(/\/$/, '');
const OUT = path.join(ROOT, 'artifacts', 'v15', 'route-supplement');
const MASK = `(() => {
  const mask = () => {
    const style = document.createElement('style');
    style.textContent = '[data-testid*="email"],[data-testid*="student-name"],[data-testid="profile-display-name"],[data-testid="profile-username"],[data-testid="profile-avatar"],[data-testid="edit-profile-avatar"],[data-testid="edit-profile-screen"] input,[data-testid="edit-profile-screen"] textarea,[data-testid^="admin-support-request-"],input[type=email]{filter:blur(8px)!important}';
    document.head.appendChild(style);
  };
  if (document.head) mask();
  else document.addEventListener('DOMContentLoaded', mask, { once: true });
})()`;

function loadQaEnv() {
  const p = path.join(ROOT, '.env.qa.local');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}

const FIXTURES = {
  '/category/[id]': '/category/siber-guvenlik',
  '/course-preview/[id]': '/course-preview/course-beun-linux-101',
  '/course/[id]/completed': '/course/course-beun-linux-101/completed',
  '/final/[courseId]': '/final/course-beun-linux-101',
  '/quiz/[id]/result': '/quiz/quiz-beun-linux-m1/result',
};

function sanitizeErrorMessage(raw) {
  let firstLine = String(raw || '').split(/\r?\n/)[0].trim();
  for (const value of [process.env.BEUN_QA_STUDENT_PASSWORD, process.env.BEUN_QA_ADMIN_PASSWORD]) {
    if (value) firstLine = firstLine.split(value).join('[REDACTED]');
  }
  return firstLine
    .replace(/eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/g, '[REDACTED_JWT]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED_TOKEN]')
    .replace(/((?:token|access_token|refresh_token|apikey|password|secret)=)[^&\s"']+/gi, '$1[REDACTED]')
    .slice(0, 240);
}

async function waitBoot(page) {
  await page.waitForFunction(() => {
    const root = document.getElementById('root') || document.body;
    return Boolean(root && root.children.length > 0);
  }, { timeout: 15000 }).catch(() => undefined);
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
}

async function waitSettled(page, extraMs = 650) {
  await waitBoot(page);
  await page.waitForFunction(() => {
    const skeletons = document.querySelectorAll(
      '[data-testid$="loading-skeleton"], [data-testid="home-loading-skeleton"], [data-testid="profile-loading-skeleton"]'
    );
    return skeletons.length === 0;
  }, { timeout: 12000 }).catch(() => undefined);
  await page.waitForTimeout(extraMs);
}

async function spaNav(page, route, extraMs = 700) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, route);
  const pathOnly = route.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page.waitForURL(new RegExp(pathOnly), { timeout: 10000 }).catch(async () => {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  });
  await waitSettled(page, extraMs);
}

const LINK_FIXTURES = {
  '/learning-paths/[id]': ['/learning-paths', 'learning-path-card-'],
  '/projects/[id]': ['/projects', 'project-card-'],
  '/quiz-history/[attemptId]': ['/quiz-history', 'quiz-history-item-'],
};

function routeFor(entry) {
  if (entry.kind === 'layout' || entry.kind === 'special') return null;
  if (entry.kind === 'dev-screen') return null;
  const url = entry.url;
  if (!url.includes('[')) return url === '/' ? '/' : url;
  if (FIXTURES[url]) return FIXTURES[url];
  // Reuse only fixtures already exercised by the authoritative V15 visual harness.
  const known = {
    '/course/[id]': '/course/course-beun-linux-101',
    '/course/[id]/curriculum': '/course/course-beun-linux-101/curriculum',
    '/course/[id]/projects': '/course/course-beun-linux-101/projects',
    '/lesson/[id]': '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101',
    '/quiz/[id]': '/quiz/quiz-beun-linux-m1',
    '/quiz/[id]/practice': '/quiz/quiz-beun-linux-m1/practice',
    '/studio/[courseId]': '/studio/course-beun-linux-101',
  };
  return known[url] || null;
}

async function main() {
  loadQaEnv();
  fs.mkdirSync(OUT, { recursive: true });
  const routesPath = path.join(ROOT, 'artifacts', 'v15', 'graphify', 'route-tree.json');
  const baselinePath = path.join(ROOT, 'artifacts', 'v15', 'audit', 'after-metrics.json');
  const entries = JSON.parse(fs.readFileSync(routesPath, 'utf8'));
  const prior = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : { records: [] };
  const priorPaths = new Set(prior.records.map((r) => r.route.split('?')[0]));
  const todo = entries.map((entry) => {
    const route = routeFor(entry);
    let disposition = 'capture';
    let reason = null;
    if (entry.kind === 'layout') { disposition = 'structural'; reason = 'Expo Router layout wrapper; no standalone screen'; }
    else if (entry.kind === 'special') { disposition = 'special'; reason = 'Expo Router special handler; not a normal screen'; }
    else if (entry.kind === 'dev-screen') { disposition = 'dev-only'; reason = 'Internal showcase route excluded from user-facing route matrix'; }
    else if (!route && !LINK_FIXTURES[entry.url]) { disposition = 'no-safe-fixture'; reason = 'Dynamic parameter requires an existing record/receipt; no verified fixture is present'; }
    else if (route && priorPaths.has(route.split('?')[0])) { disposition = 'already-covered'; reason = 'V15 AFTER visual matrix contains this route'; }
    const needsStudent = entry.url.startsWith('/settings') || LINK_FIXTURES[entry.url] || entry.signals?.usesGuestCheck;
    const role = entry.category === 'Admin' ? 'admin' : needsStudent ? 'student' : 'guest';
    return { sourceFile: entry.file, routeTemplate: entry.url, kind: entry.kind, category: entry.category, route, role, disposition, reason };
  });

  const playwright = resolvePlaywright();
  const browser = await playwright.chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
  const captures = [];
  const consoleFailures = [];
  const contexts = new Map();
  try {
    for (const role of ['guest', 'student', 'admin']) {
      if (process.env.ROUTE_SUPPLEMENT_GUEST_ONLY === '1' && role !== 'guest') continue;
      const email = role === 'student' ? process.env.BEUN_QA_STUDENT_EMAIL : role === 'admin' ? process.env.BEUN_QA_ADMIN_EMAIL : null;
      const password = role === 'student' ? process.env.BEUN_QA_STUDENT_PASSWORD : role === 'admin' ? process.env.BEUN_QA_ADMIN_PASSWORD : null;
      if (role !== 'guest' && (!email || !password)) continue;
      console.log(`Preparing ${role} session`);
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
      await context.addInitScript(MASK);
      const page = await context.newPage();
      const sessionState = { routeTemplate: '(boot)', booted: false };
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (!/favicon\.ico/i.test(txt)) {
            consoleFailures.push({
              role,
              routeTemplate: sessionState.routeTemplate,
              type: 'console-error',
              message: sanitizeErrorMessage(txt),
            });
          }
        }
      });
      page.on('pageerror', (err) => {
        consoleFailures.push({
          role,
          routeTemplate: sessionState.routeTemplate,
          type: 'page-error',
          message: sanitizeErrorMessage(err && err.message ? err.message : err),
        });
      });
      if (email) {
        try {
          sessionState.routeTemplate = '/login';
          await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await waitSettled(page, 400);
          await fillLogin(page, email, password, { timeout: 10000 });
          await page.waitForURL(/\/home/, { timeout: 30000 });
          await waitSettled(page, 700);
          sessionState.booted = true;
        } catch (_) {
          await context.close();
          continue;
        }
      }
      contexts.set(role, { context, page, state: sessionState });
    }

    const pending = todo.filter((x) => x.disposition === 'capture');
    for (const [index, item] of pending.entries()) {
      console.log(`Route ${index + 1}/${pending.length}: ${item.routeTemplate}`);
      const intended = contexts.get(item.role);
      const session = intended || contexts.get('guest');
      if (!session) { item.disposition = 'role-unavailable'; item.reason = 'QA role credentials were not available'; continue; }
      const { page, state: sessionState } = session;
      sessionState.routeTemplate = item.routeTemplate;
      const discovery = LINK_FIXTURES[item.routeTemplate];
      try {
        if (!item.route && discovery) {
          const [listing, prefix] = discovery;
          if (sessionState.booted) {
            await spaNav(page, listing, 700);
          } else {
            await page.goto(`${WEB}${listing}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
            await waitSettled(page, 700);
            sessionState.booted = true;
          }
          const row = page.locator(`[data-testid^="${prefix}"]`).first();
          const found = await row.waitFor({ timeout: 6000 }).then(() => true, () => false);
          const testId = found ? await row.getAttribute('data-testid', { timeout: 3000 }) : null;
          const id = testId?.startsWith(prefix) ? testId.slice(prefix.length) : '';
          if (id) item.route = `${listing}/${encodeURIComponent(id)}`;
        }
        if (!item.route) {
          item.disposition = 'no-safe-fixture';
          item.reason = 'No usable route could be resolved from the listing';
          continue;
        }
        if (priorPaths.has(item.route.split('?')[0])) {
          item.disposition = 'already-covered';
          item.reason = 'V15 AFTER visual matrix contains the resolved route';
          continue;
        }
        if (sessionState.booted) {
          await spaNav(page, item.route, 700);
        } else {
          await page.goto(`${WEB}${item.route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
          await waitSettled(page, 700);
          sessionState.booted = true;
        }
      } catch (_) {
        item.disposition = 'navigation-failed';
        item.reason = 'Page did not finish navigation and app boot';
        continue;
      }
      const actualPath = await page.evaluate(() => location.pathname);
      const file = `${String(captures.length + 1).padStart(3, '0')}-${item.sourceFile.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.png`;
      const screenshot = path.join(OUT, file);
      await page.screenshot({ path: screenshot, fullPage: true });
      const probe = await page.evaluate(() => ({
        title: document.title,
        bodyTextLength: (document.body.innerText || '').length,
        horizontalOverflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > innerWidth + 1,
        unmatched: /Unmatched Route|Application error|Something went wrong/i.test(document.body.innerText || ''),
      }));
      const capturedRole = intended ? item.role : 'guest';
      const record = { sourceFile: item.sourceFile, routeTemplate: item.routeTemplate, requestedRoute: item.route, finalPath: actualPath, expectedRole: item.role, capturedRole, screenshot: `artifacts/v15/route-supplement/${file}`, ...probe };
      item.disposition = !intended && item.role !== 'guest' ? 'guest-fallback' : actualPath === new URL(item.route, WEB).pathname ? 'captured' : 'redirected';
      item.capture = record;
      captures.push(record);
    }
  } finally {
    for (const { context } of contexts.values()) await context.close();
    await browser.close();
  }

  const report = {
    generatedAt: new Date().toISOString(), platform: 'Expo Web / Chromium; not native-device evidence', origin: WEB,
    sourceRouteFiles: entries.length, categories: { captured: 0, guestFallback: 0, redirected: 0, alreadyCovered: 0, structural: 0, special: 0, devOnly: 0, noSafeFixture: 0, roleUnavailable: 0, navigationFailed: 0 },
    captureCount: captures.length, consoleFailureCount: consoleFailures.length,
    consoleFailures, entries: todo,
  };
  for (const item of todo) {
    const key = ({ 'guest-fallback':'guestFallback', 'already-covered':'alreadyCovered', 'no-safe-fixture':'noSafeFixture', 'role-unavailable':'roleUnavailable', 'dev-only':'devOnly', 'navigation-failed':'navigationFailed' })[item.disposition] || item.disposition;
    if (Object.hasOwn(report.categories, key)) report.categories[key]++;
  }
  fs.writeFileSync(path.join(OUT, 'route-coverage.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ sourceRouteFiles: report.sourceRouteFiles, categories: report.categories, captureCount: report.captureCount, consoleFailureCount: report.consoleFailureCount, output: path.join(OUT, 'route-coverage.json') }, null, 2));
}

main().catch((err) => { console.error(`FATAL: ${sanitizeErrorMessage(err && err.message || err)}`); process.exit(1); });
