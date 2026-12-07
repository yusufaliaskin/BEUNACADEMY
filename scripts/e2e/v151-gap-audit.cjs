#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { fillLogin, loadEnv, navigate, resolvePlaywright } = require('./v15-hosted-smoke.cjs');

const ROOT = path.resolve(__dirname, '../..');
const WEB = new URL(process.env.QA_WEB_ORIGIN || 'http://localhost:18082').origin;
const OUTPUT_DIR = path.resolve(ROOT, 'artifacts/v15/audit');
const SCREENSHOT_DIR = path.resolve(ROOT, 'artifacts/v15/v151-gap');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const CASES = [
  { theme: 'light', width: 320, height: 740 },
  { theme: 'light', width: 390, height: 844 },
  { theme: 'dark', width: 390, height: 844 },
  { theme: 'light', width: 768, height: 1024 },
  { theme: 'light', width: 1024, height: 900 },
];

const GAP_ROUTES = {
  guest: [
    { id: 'auth-onboarding', template: '/onboarding', route: '/onboarding', category: 'Auth' },
    { id: 'auth-register', template: '/register', route: '/register', category: 'Auth' },
    { id: 'auth-callback', template: '/callback', route: '/callback', category: 'Auth' },
    { id: 'system-session-expired', template: '/session-expired', route: '/session-expired', category: 'System' },
    { id: 'system-not-found', template: '[special] +not-found', route: '/v151-non-existent-route', category: 'System' },
  ],
  student: [
    // Discovery (6)
    { id: 'discovery-categories', template: '/categories', route: '/categories', category: 'Discovery' },
    { id: 'discovery-category-detail', template: '/category/[id]', route: '/category/siber-guvenlik', category: 'Discovery' },
    { id: 'discovery-course-preview', template: '/course-preview/[id]', route: '/course-preview/course-beun-linux-101', category: 'Discovery' },
    { id: 'discovery-learning-paths', template: '/learning-paths', route: '/learning-paths', category: 'Discovery' },
    {
      id: 'discovery-learning-path-detail',
      template: '/learning-paths/[id]',
      route: '/learning-paths/siber-guvenlik-temelleri',
      resolveFrom: { listRoute: '/learning-paths', prefix: 'learning-path-card-', basePath: '/learning-paths/' },
      category: 'Discovery',
    },
    { id: 'discovery-announcements', template: '/announcements', route: '/announcements', category: 'Discovery' },

    // Learning (12)
    { id: 'learning-my-learning', template: '/my-learning', route: '/my-learning', category: 'Learning' },
    { id: 'learning-saved', template: '/saved', route: '/saved', category: 'Learning' },
    { id: 'learning-curriculum', template: '/course/[id]/curriculum', route: '/course/course-beun-linux-101/curriculum', category: 'Learning' },
    { id: 'learning-course-projects', template: '/course/[id]/projects', route: '/course/course-beun-linux-101/projects', category: 'Learning' },
    { id: 'learning-course-completed', template: '/course/[id]/completed', route: '/course/course-beun-linux-101/completed', category: 'Learning' },
    { id: 'learning-projects', template: '/projects', route: '/projects', category: 'Learning' },
    {
      id: 'learning-project-detail',
      template: '/projects/[id]',
      route: '/projects/v151-no-fixture-fallback',
      resolveFrom: { listRoute: '/projects', prefix: 'project-card-', basePath: '/projects/' },
      category: 'Learning',
    },
    { id: 'learning-calendar', template: '/settings/calendar', route: '/settings/calendar', category: 'Learning' },
    { id: 'learning-study-plan', template: '/settings/study-plan', route: '/settings/study-plan', category: 'Learning' },
    { id: 'learning-saved-lessons', template: '/settings/saved-lessons', route: '/settings/saved-lessons', category: 'Learning' },
    { id: 'learning-history', template: '/settings/history', route: '/settings/history', category: 'Learning' },
    { id: 'learning-stats', template: '/settings/stats', route: '/settings/stats', category: 'Learning' },

    // Assessment (4)
    { id: 'assessment-quiz-practice', template: '/quiz/[id]/practice', route: '/quiz/quiz-beun-linux-m1/practice', category: 'Assessment' },
    { id: 'assessment-quiz-result', template: '/quiz/[id]/result', route: '/quiz/quiz-beun-linux-m1/result', category: 'Assessment' },
    { id: 'assessment-quiz-history', template: '/quiz-history', route: '/quiz-history', category: 'Assessment' },
    {
      id: 'assessment-quiz-history-detail',
      template: '/quiz-history/[attemptId]',
      route: '/quiz-history/qa-pass-quiz-beun-network-m5-1796430156162',
      resolveFrom: { listRoute: '/quiz-history', prefix: 'quiz-history-item-', basePath: '/quiz-history/' },
      category: 'Assessment',
    },

    // Account, Profile, Notifications & Settings (25)
    { id: 'account-profile-edit', template: '/profile/edit', route: '/profile/edit', category: 'Account' },
    { id: 'account-profile-notes', template: '/profile/notes', route: '/profile/notes', category: 'Account' },
    { id: 'account-profile-highlights', template: '/profile/highlights', route: '/profile/highlights', category: 'Account' },
    { id: 'account-profile-liked', template: '/profile/liked-courses', route: '/profile/liked-courses', category: 'Account' },
    { id: 'account-notifications', template: '/notifications', route: '/notifications', category: 'Account' },
    { id: 'account-legal-public', template: '/legal/[id]', route: '/legal/privacy', category: 'Account' },
    { id: 'settings-appearance', template: '/settings/appearance', route: '/settings/appearance', category: 'Account' },
    { id: 'settings-accessibility', template: '/settings/accessibility', route: '/settings/accessibility', category: 'Account' },
    { id: 'settings-notifications', template: '/settings/notifications', route: '/settings/notifications', category: 'Account' },
    { id: 'settings-learning', template: '/settings/learning', route: '/settings/learning', category: 'Account' },
    { id: 'settings-security', template: '/settings/security', route: '/settings/security', category: 'Account' },
    { id: 'settings-language', template: '/settings/language', route: '/settings/language', category: 'Account' },
    { id: 'settings-password', template: '/settings/password', route: '/settings/password', category: 'Account' },
    { id: 'settings-email', template: '/settings/email', route: '/settings/email', category: 'Account' },
    { id: 'settings-mfa', template: '/settings/mfa', route: '/settings/mfa', category: 'Account' },
    { id: 'settings-app-lock', template: '/settings/app-lock', route: '/settings/app-lock', category: 'Account' },
    { id: 'settings-reminders', template: '/settings/reminders', route: '/settings/reminders', category: 'Account' },
    { id: 'settings-privacy', template: '/settings/privacy', route: '/settings/privacy', category: 'Account' },
    { id: 'settings-consents', template: '/settings/consents', route: '/settings/consents', category: 'Account' },
    { id: 'settings-legal', template: '/settings/legal', route: '/settings/legal', category: 'Account' },
    { id: 'settings-legal-doc', template: '/settings/legal-document/[id]', route: '/settings/legal-document/privacy', category: 'Account' },
    { id: 'settings-help', template: '/settings/help', route: '/settings/help', category: 'Account' },
    { id: 'settings-support', template: '/settings/support', route: '/settings/support', category: 'Account' },
    { id: 'settings-about', template: '/settings/about', route: '/settings/about', category: 'Account' },
    { id: 'settings-update', template: '/settings/update', route: '/settings/update', category: 'Account' },
  ],
  admin: [
    { id: 'admin-studio-course', template: '/studio/[courseId]', route: '/studio/course-beun-linux-101', category: 'Admin' },
    { id: 'admin-studio-manage', template: '/studio/manage', route: '/studio/manage', category: 'Admin' },
    { id: 'admin-studio-support', template: '/studio/support', route: '/studio/support', category: 'Admin' },
  ],
};

function findAxe() {
  const lookup = process.env.PW_PATH ? { paths: [__dirname, path.resolve(process.env.PW_PATH)] } : undefined;
  let modulePath;
  try {
    modulePath = require.resolve('@axe-core/playwright', lookup);
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
  const mod = require(modulePath);
  return mod.AxeBuilder || mod.default || mod;
}

async function applySystemTheme(context) {
  await context.addInitScript(() => {
    localStorage.setItem('beun.theme.preference.v1', 'system');
  });
  await context.route((url) => url.pathname === '/rest/v1/user_settings' &&
    url.searchParams.get('select')?.split(',').includes('theme_preference'), async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const settings = await response.json();
    if (!settings || !Object.hasOwn(settings, 'theme_preference')) return route.fulfill({ response });
    const headers = response.headers();
    delete headers['content-encoding'];
    delete headers['content-length'];
    delete headers.etag;
    return route.fulfill({ response, headers, json: { ...settings, theme_preference: 'system' } });
  });
}

async function startSession(page, role) {
  const credentials = {
    guest: [],
    student: [process.env.BEUN_QA_STUDENT_EMAIL, process.env.BEUN_QA_STUDENT_PASSWORD],
    admin: [process.env.BEUN_QA_ADMIN_EMAIL, process.env.BEUN_QA_ADMIN_PASSWORD],
  };
  const [email, password] = credentials[role] ?? [];
  if (role !== 'guest' && (!email || !password)) return 'MISSING_QA_CREDENTIALS';
  try {
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => undefined);
    if (role === 'guest') await page.getByTestId('login-guest-continue').click();
    else await fillLogin(page, email, password);
    await page.waitForURL((url) => url.pathname === '/home', { timeout: 30000 });
    const roleMarker = role === 'guest' ? 'home-guest-discovery' : 'home-notifications-button';
    await page.getByTestId(roleMarker).waitFor({ timeout: 20000 });
    return null;
  } catch {
    return 'SESSION_SETUP_FAILED';
  }
}

async function waitSettled(page) {
  await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
  await page.waitForFunction(() => {
    const skeletons = document.querySelectorAll(
      '[data-testid$="loading-skeleton"], [data-testid="home-loading-skeleton"], [data-testid="profile-loading-skeleton"]'
    );
    return skeletons.length === 0;
  }, { timeout: 10000 }).catch(() => undefined);
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 1500))]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForTimeout(350);
}

async function openRoute(page, route) {
  await navigate(page, route);
  const expectedPath = new URL(route, WEB).pathname;
  await page.waitForURL((url) => url.pathname === expectedPath, { timeout: 8000 }).catch(async () => {
    await page.goto(new URL(route, WEB).href, { waitUntil: 'domcontentloaded', timeout: 30000 });
  });
  await waitSettled(page);
  return new URL(page.url()).pathname === expectedPath;
}

async function resolveDynamicRoute(page, spec) {
  if (!spec.resolveFrom) return { route: spec.route, resolvedFromList: false };
  const { listRoute, prefix, basePath } = spec.resolveFrom;
  await openRoute(page, listRoute);
  const id = await page.evaluate((p) => {
    const el = document.querySelector(`[data-testid^="${p}"]`);
    if (!el) return null;
    const raw = el.getAttribute('data-testid') || '';
    return raw.slice(p.length) || null;
  }, prefix);
  if (id) return { route: `${basePath}${id}`, resolvedFromList: true };
  return { route: spec.route, resolvedFromList: false };
}

async function measureDom(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const interactive = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="slider"], [tabindex]:not([tabindex="-1"])';
    const clipModes = /^(hidden|clip)$/;
    const report = () => ({ count: 0, examples: [] });
    const add = (bucket, example) => {
      bucket.count++;
      if (bucket.examples.length < 10) bucket.examples.push(example);
    };
    const clippedText = report();
    const overlap = report();
    const boxes = [];
    const styles = new Map();
    const styleOf = (element) => {
      if (!styles.has(element)) styles.set(element, getComputedStyle(element));
      return styles.get(element);
    };
    const visible = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const coordinates = (rect) => ({
      x: Math.round(rect.left), y: Math.round(rect.top),
      width: Math.round(rect.width * 100) / 100, height: Math.round(rect.height * 100) / 100,
    });
    const viewportBox = { left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight };
    const intersect = (a, b) => {
      const left = Math.max(a.left, b.left);
      const right = Math.min(a.right, b.right);
      const top = Math.max(a.top, b.top);
      const bottom = Math.min(a.bottom, b.bottom);
      return { left, right, top, bottom, width: right - left, height: bottom - top };
    };
    function displayBox(element, rect) {
      let box = intersect(viewportBox, rect);
      for (let node = element.parentElement; node && box.width > 1 && box.height > 1; node = node.parentElement) {
        const { overflowX, overflowY } = styleOf(node);
        if (overflowX === 'visible' && overflowY === 'visible') continue;
        const bounds = node.getBoundingClientRect();
        box = intersect(box, {
          left: overflowX === 'visible' ? box.left : bounds.left,
          right: overflowX === 'visible' ? box.right : bounds.right,
          top: overflowY === 'visible' ? box.top : bounds.top,
          bottom: overflowY === 'visible' ? box.bottom : bounds.bottom,
        });
      }
      return box;
    }
    function addBox(element, kind, rect) {
      const box = displayBox(element, rect);
      if (box.width > 1 && box.height > 1) boxes.push({ element, kind, box });
      return box;
    }

    for (const element of document.querySelectorAll(interactive)) {
      if (!visible(element)) continue;
      const rect = element.getBoundingClientRect();
      addBox(element, 'control', rect);
    }

    const range = document.createRange();
    const textNodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (textNodes.nextNode()) {
      const text = textNodes.currentNode;
      const element = text.parentElement;
      if (!text.data.trim() || !element || !visible(element) || element.closest('svg,script,style,textarea')) continue;
      range.selectNodeContents(text);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1 && rect.height > 1);
      if (!rects.some((rect) => rect.bottom > 0 && rect.top < root.clientHeight && rect.right > 0 && rect.left < root.clientWidth)) continue;
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        const parentStyle = styleOf(node);
        if (!clipModes.test(parentStyle.overflowX) && !clipModes.test(parentStyle.overflowY)) continue;
        const elementBox = node.getBoundingClientRect();
        const clipped = rects.some((rect) => (
          (clipModes.test(parentStyle.overflowX) && (rect.left < elementBox.left - 1 || rect.right > elementBox.right + 1)) ||
          (clipModes.test(parentStyle.overflowY) && (rect.top < elementBox.top - 1 || rect.bottom > elementBox.bottom + 1))
        ));
        if (clipped) {
          add(clippedText, {
            ...coordinates(elementBox),
            intentionalEllipsis: parentStyle.textOverflow === 'ellipsis' || Number(parentStyle.webkitLineClamp) > 0,
          });
          break;
        }
      }
      if (!element.closest(interactive)) {
        for (const rect of rects) addBox(element, 'text', rect);
      }
    }

    boxes.sort((left, right) => left.box.left - right.box.left);
    for (const [index, left] of boxes.entries()) {
      for (let i = index + 1; i < boxes.length && boxes[i].box.left < left.box.right - 2; i++) {
        const right = boxes[i];
        if (left.element.contains(right.element) || right.element.contains(left.element)) continue;
        const region = intersect(left.box, right.box);
        if (region.width > 2 && region.height > 2) {
          add(overlap, { kinds: [left.kind, right.kind], ...coordinates(region) });
        }
      }
    }

    const scrollWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
    const bodyTextLength = (document.body.innerText || '').trim().length;
    return {
      clientWidth: root.clientWidth,
      scrollWidth,
      horizontalOverflow: scrollWidth > root.clientWidth,
      clippedText,
      unintentionalClippedCount: clippedText.examples.filter((e) => !e.intentionalEllipsis).length,
      overlap,
      controlOverlapCount: overlap.examples.filter((e) => e.kinds[0] === 'control' && e.kinds[1] === 'control').length,
      bodyTextLength,
    };
  });
}

async function auditAxe(AxeBuilder, page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const violations = result.violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    affectedNodes: nodes.length,
    targets: nodes.slice(0, 5).map((n) => n.target),
  }));
  return {
    version: result.testEngine.version,
    violationCount: violations.length,
    violations,
    incompleteCount: result.incomplete.length,
    passedRules: result.passes.length,
  };
}

async function captureMaskedScreenshot(page, filePath) {
  await page.evaluate(() => {
    const existing = document.getElementById('v151-pii-mask');
    if (existing) return;
    const style = document.createElement('style');
    style.id = 'v151-pii-mask';
    style.textContent = '[data-testid*="email"],[data-testid*="student-name"],[data-testid="profile-display-name"],[data-testid="profile-username"],[data-testid="profile-avatar"],[data-testid="edit-profile-avatar"],[data-testid="edit-profile-screen"] input,[data-testid="edit-profile-screen"] textarea,[data-testid^="admin-support-request-"],input[type=email]{filter:blur(8px)!important}';
    document.head.appendChild(style);
  });
  await page.screenshot({ path: filePath, fullPage: false, animations: 'disabled' });
  await page.evaluate(() => {
    document.getElementById('v151-pii-mask')?.remove();
  });
}

async function main() {
  loadEnv('.env.qa.local');
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const AxeBuilder = findAxe();
  if (!AxeBuilder) throw new Error('@axe-core/playwright is required');

  const { chromium } = resolvePlaywright();
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });

  const records = [];
  const resolvedRoutes = {};
  let consoleErrorCount = 0;

  try {
    for (const [role, routeSpecs] of Object.entries(GAP_ROUTES)) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
      try {
        await applySystemTheme(context);
        const page = await context.newPage();
        page.setDefaultTimeout(20000);

        const activeConsoleErrors = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') activeConsoleErrors.push(msg.text().slice(0, 200));
        });
        page.on('pageerror', (err) => {
          activeConsoleErrors.push(String(err).slice(0, 200));
        });

        const blocked = await startSession(page, role);
        const concreteSpecs = [];
        for (const spec of routeSpecs) {
          if (blocked) {
            concreteSpecs.push({ ...spec, concreteRoute: spec.route, resolvedFromList: false });
          } else {
            const resolved = await resolveDynamicRoute(page, spec);
            resolvedRoutes[spec.template] = resolved;
            concreteSpecs.push({ ...spec, concreteRoute: resolved.route, resolvedFromList: resolved.resolvedFromList });
          }
        }

        for (const { theme, width, height } of CASES) {
          if (!blocked) {
            await page.emulateMedia({ colorScheme: theme });
            await page.setViewportSize({ width, height });
          }
          for (const spec of concreteSpecs) {
            activeConsoleErrors.length = 0;
            const entry = {
              id: spec.id,
              template: spec.template,
              route: spec.concreteRoute,
              category: spec.category,
              role,
              theme,
              width,
              height,
              resolvedFromList: spec.resolvedFromList,
              status: blocked || 'UNVERIFIED',
              horizontalOverflow: null,
              unintentionalClippedCount: 0,
              controlOverlapCount: 0,
              axeViolationCount: 0,
              axeViolations: [],
              consoleErrorCount: 0,
              screenshot: null,
            };
            records.push(entry);
            if (blocked) continue;

            try {
              const matched = await openRoute(page, spec.concreteRoute);
              const dom = await measureDom(page);
              const axe = await auditAxe(AxeBuilder, page);
              entry.status = matched ? 'MEASURED' : 'REDIRECTED';
              entry.finalPath = new URL(page.url()).pathname;
              entry.horizontalOverflow = dom.horizontalOverflow;
              entry.clientWidth = dom.clientWidth;
              entry.scrollWidth = dom.scrollWidth;
              entry.clippedTextCount = dom.clippedText.count;
              entry.unintentionalClippedCount = dom.unintentionalClippedCount;
              entry.overlapCount = dom.overlap.count;
              entry.controlOverlapCount = dom.controlOverlapCount;
              entry.bodyTextLength = dom.bodyTextLength;
              entry.axeViolationCount = axe.violationCount;
              entry.axeViolations = axe.violations;
              entry.passedRules = axe.passedRules;
              entry.consoleErrorCount = activeConsoleErrors.length;
              entry.consoleErrors = [...activeConsoleErrors];
              consoleErrorCount += activeConsoleErrors.length;

              const isFlagged = dom.horizontalOverflow || dom.unintentionalClippedCount > 0 ||
                dom.controlOverlapCount > 0 || axe.violationCount > 0 || activeConsoleErrors.length > 0;
              const isSample768 = width === 768 && theme === 'light' &&
                (spec.id === 'discovery-category-detail' || spec.id === 'account-profile-liked');
              if ((width === 390 && theme === 'light') || isFlagged || isSample768) {
                const fileName = `${spec.id}-${width}-${theme}.png`;
                const filePath = path.join(SCREENSHOT_DIR, fileName);
                await captureMaskedScreenshot(page, filePath);
                entry.screenshot = `artifacts/v15/v151-gap/${fileName}`;
              }
            } catch (err) {
              entry.status = 'AUDIT_FAILED';
              entry.error = String(err).slice(0, 200);
            }
          }
          console.log(`[v151-gap] ${role} ${theme} ${width}dp done`);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const uniqueScreens = new Set(records.map((r) => r.template)).size;
  const measuredCount = records.filter((r) => r.status === 'MEASURED').length;
  const redirectedCount = records.filter((r) => r.status === 'REDIRECTED').length;
  const failedCount = records.filter((r) => r.status === 'AUDIT_FAILED' || r.status === 'SESSION_SETUP_FAILED').length;
  const overflowCases = records.filter((r) => r.horizontalOverflow === true);
  const axeViolationCases = records.filter((r) => r.axeViolationCount > 0);
  const unintentionalClipCases = records.filter((r) => r.unintentionalClippedCount > 0);
  const controlOverlapCases = records.filter((r) => r.controlOverlapCount > 0);

  const summary = {
    generatedAt: new Date().toISOString(),
    platform: 'Expo Web / Chromium',
    origin: WEB,
    axeEngine: '@axe-core/playwright',
    wcagTags: TAGS,
    casesPerScreen: CASES,
    uniqueGapScreens: uniqueScreens,
    totalCases: records.length,
    measuredCount,
    redirectedCount,
    failedCount,
    overflowCount: overflowCases.length,
    axeViolationCaseCount: axeViolationCases.length,
    unintentionalClipCaseCount: unintentionalClipCases.length,
    controlOverlapCaseCount: controlOverlapCases.length,
    consoleErrorCount,
    resolvedRoutes,
    records,
  };

  fs.writeFileSync(path.join(OUTPUT_DIR, 'v151-gap-metrics.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({
    uniqueGapScreens: uniqueScreens,
    totalCases: records.length,
    measuredCount,
    redirectedCount,
    failedCount,
    overflowCount: overflowCases.length,
    axeViolationCaseCount: axeViolationCases.length,
    unintentionalClipCaseCount: unintentionalClipCases.length,
    controlOverlapCaseCount: controlOverlapCases.length,
    consoleErrorCount,
  }));

  if (failedCount > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('v151-gap-audit failed:', err);
  process.exitCode = 1;
});
