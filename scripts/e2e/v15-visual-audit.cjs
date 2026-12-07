#!/usr/bin/env node
'use strict';
/**
 * V15 Visual & Responsive Audit Script (BEFORE / AFTER).
 * Captures real rendered Expo Web screenshots + layout/geometry/symmetry/overflow/touch-target probes
 * across Guest, Student, and Admin roles in Light/Dark themes and 320 / 390 / 768 / 1024 widths.
 *
 * Usage:
 *   V15_PHASE=before node scripts/e2e/v15-visual-audit.cjs
 *   V15_PHASE=after  node scripts/e2e/v15-visual-audit.cjs
 *
 * QA credentials are read from .env.qa.local and NEVER printed or written to artifacts.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execSync } = require('node:child_process');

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

const { chromium } = resolvePlaywright();

const ROOT = path.join(__dirname, '..', '..');
const PHASE = (process.env.V15_PHASE || 'before').toLowerCase();
const FINAL_RECHECK = PHASE === 'final-recheck';
const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT_DIR = path.join(ROOT, 'artifacts', 'v15', PHASE);
const AUDIT_DIR = path.join(ROOT, 'artifacts', 'v15', 'audit');
const THEME_KEY = 'beun.theme.preference.v1';

const MASK_INIT_SCRIPT = `(() => {
  const apply = () => {
    if (document.getElementById('v15-privacy-mask')) return;
    const style = document.createElement('style');
    style.id = 'v15-privacy-mask';
    style.textContent = [
      '[data-testid="profile-email"]',
      '[data-testid="settings-account-email"]',
      '[data-testid="settings-current-email"]',
      '[data-testid="profile-display-name"]',
      '[data-testid="profile-username"]',
      '[data-testid="settings-account-name"]',
      '[data-testid="edit-profile-avatar"]',
      '[data-testid="edit-profile-screen"] input',
      '[data-testid="edit-profile-screen"] textarea',
      '[data-testid^="studio-student-name-"]',
      '[data-testid^="studio-student-email-"]',
      '[data-testid^="admin-support-request-"]',
      'input[type="email"]',
      '[data-testid="login-email"]',
      '[data-testid="register-email"]'
    ].map((s) => s + '{filter:blur(7px)!important}').join('');
    (document.head || document.documentElement).appendChild(style);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply, { once: true });
  } else {
    apply();
  }
})();`;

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

async function waitBoot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'detached', timeout: 14000 }).catch(() => undefined);
}

async function waitSettled(page, extraMs = 550) {
  await waitBoot(page);
  await page.waitForFunction(() => {
    const skeletons = document.querySelectorAll(
      '[data-testid$="loading-skeleton"], [data-testid="home-loading-skeleton"], [data-testid="profile-loading-skeleton"]'
    );
    return skeletons.length === 0;
  }, { timeout: 12000 }).catch(() => undefined);
  await Promise.race([
    page.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => {
        img.addEventListener('load', r, { once: true });
        img.addEventListener('error', r, { once: true });
      }))));
    }).catch(() => undefined),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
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

async function login(page, email, password) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitBoot(page);
  await page.waitForTimeout(400);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await waitSettled(page, 800);
}

async function setAppTheme(page, theme) {
  const label = theme === 'light' ? 'Açık' : theme === 'dark' ? 'Koyu' : 'Sistem';
  await spaNav(page, '/settings/appearance', 700);
  const tab = page.getByRole('tab', { name: label, exact: true }).first();
  if (await tab.count()) {
    await tab.click({ timeout: 15000 });
    await page.waitForTimeout(700);
  }
}

async function probeLayout(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docScrollW = document.documentElement.scrollWidth;
    const bodyScrollW = document.body.scrollWidth;
    const overflowX = Math.max(docScrollW, bodyScrollW) > vw + 1;

    // Effective screen background
    const rootCandidate =
      document.querySelector('[data-testid$="-screen"]') ||
      document.querySelector('[data-testid^="tab-slot-"]') ||
      document.querySelector('[data-testid="studio-course-editor"]') ||
      document.body;
    let bgNode = rootCandidate;
    while (bgNode && getComputedStyle(bgNode).backgroundColor === 'rgba(0, 0, 0, 0)') {
      bgNode = bgNode.parentElement;
    }
    const resolvedBg = bgNode ? getComputedStyle(bgNode).backgroundColor : getComputedStyle(document.body).backgroundColor;

    // Unmatched/error text check
    const bodyText = (document.body.innerText || '').slice(0, 4000);
    const errorPattern = /Bu sayfa bulunamadı|Unmatched Route|Application error|Unexpected error|Something went wrong/i;
    const hasErrorText = errorPattern.test(bodyText);

    // Interactive elements probe: touch targets, clipping, overlaps, top header symmetry
    const interactiveSelectors = 'button, [role="button"], [role="tab"], a, input, [tabindex="0"]';
    const rawInteractives = Array.from(document.querySelectorAll(interactiveSelectors));
    const visibleInteractives = [];

    for (const el of rawInteractives) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      let cx1 = r.left;
      let cy1 = r.top;
      let cx2 = r.right;
      let cy2 = r.bottom;
      let anc = el.parentElement;
      const clipValues = new Set(['hidden', 'clip', 'scroll', 'auto']);
      while (anc && anc !== document.documentElement) {
        const ancStyle = getComputedStyle(anc);
        const clipX = clipValues.has(ancStyle.overflow) || clipValues.has(ancStyle.overflowX);
        const clipY = clipValues.has(ancStyle.overflow) || clipValues.has(ancStyle.overflowY);
        if (clipX || clipY) {
          const ar = anc.getBoundingClientRect();
          if (clipX) {
            cx1 = Math.max(cx1, ar.left);
            cx2 = Math.min(cx2, ar.right);
          }
          if (clipY) {
            cy1 = Math.max(cy1, ar.top);
            cy2 = Math.min(cy2, ar.bottom);
          }
        }
        anc = anc.parentElement;
      }
      const cw = cx2 - cx1;
      const ch = cy2 - cy1;
      if (cw < 2 || ch < 2) continue;
      if (cy2 < 0 || cy1 > vh || cx2 < 0 || cx1 > vw) continue;
      const testId = el.getAttribute('data-testid') || '';
      const explicitRole = el.getAttribute('role') || '';
      const isNonControlScroll =
        el.tagName === 'DIV' &&
        el.getAttribute('tabindex') === '0' &&
        !['button', 'tab', 'link'].includes(explicitRole);
      const isBackdropOverlay =
        (testId.toLowerCase().includes('backdrop') || cw * ch > 0.8 * vw * vh) &&
        cw * ch > 0.8 * vw * vh;
      visibleInteractives.push({
        el,
        testId,
        role: explicitRole || el.tagName.toLowerCase(),
        excludeFromOverlap: isNonControlScroll || isBackdropOverlay,
        x: Math.round(cx1),
        y: Math.round(cy1),
        w: Math.round(cw),
        h: Math.round(ch),
        right: Math.round(cx2),
        bottom: Math.round(cy2),
      });
    }

    const smallTouchTargets = visibleInteractives
      .filter((i) => (i.w < 36 || i.h < 36) && i.role !== 'a')
      .slice(0, 12)
      .map(({ el, excludeFromOverlap, ...rest }) => rest);

    const sub44TouchTargets = visibleInteractives
      .filter((i) => (i.w < 44 || i.h < 44) && i.role !== 'a')
      .length;

    // Pairwise overlap among non-nested interactive controls
    const overlaps = [];
    for (let i = 0; i < visibleInteractives.length; i++) {
      const a = visibleInteractives[i];
      if (a.excludeFromOverlap) continue;
      for (let j = i + 1; j < visibleInteractives.length; j++) {
        const b = visibleInteractives[j];
        if (b.excludeFromOverlap) continue;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (a.testId && b.testId && (b.testId === `${a.testId}-like` || a.testId === `${b.testId}-like`)) continue;
        const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x));
        const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
        if (ix * iy > 24 && ix > 3 && iy > 3) {
          overlaps.push({
            a: { testId: a.testId, x: a.x, y: a.y, w: a.w, h: a.h },
            b: { testId: b.testId, x: b.x, y: b.y, w: b.w, h: b.h },
            area: ix * iy,
          });
          if (overlaps.length >= 8) break;
        }
      }
      if (overlaps.length >= 8) break;
    }

    // Header band controls (y < 96)
    const headerControls = visibleInteractives
      .filter((i) => i.y >= 0 && i.y < 96 && i.h < 72)
      .map(({ el, excludeFromOverlap, ...rest }) => rest);

    // Off-screen right clipping for interactive elements
    const rightOverflowControls = visibleInteractives
      .filter((i) => i.right > vw + 1)
      .slice(0, 8)
      .map(({ el, excludeFromOverlap, ...rest }) => rest);

    // Text clipping detection (horizontal overflow without ellipsis or clipped vertical)
    const clippedTexts = [];
    const textEls = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, button'));
    for (const el of textEls) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length < 3) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 8 || r.bottom < 0 || r.top > vh) continue;
      if (el.scrollWidth > el.clientWidth + 3 && style.overflowX === 'hidden' && style.textOverflow !== 'ellipsis') {
        clippedTexts.push({
          scrollW: Math.round(el.scrollWidth),
          clientW: Math.round(el.clientWidth),
          x: Math.round(r.left),
          y: Math.round(r.top),
        });
        if (clippedTexts.length >= 10) break;
      }
    }

    return {
      vw,
      vh,
      docScrollW,
      bodyScrollW,
      overflowX,
      resolvedBg,
      hasErrorText,
      smallTouchTargets,
      sub44TouchTargets,
      overlaps,
      headerControls,
      rightOverflowControls,
      clippedTexts,
      textLen: bodyText.trim().length,
    };
  });
}

async function captureScreen(page, records, meta, errorsRef, options = {}) {
  const fileName = `${meta.id}.png`;
  const filePath = path.join(OUT_DIR, fileName);
  await page.screenshot({ path: filePath, fullPage: Boolean(options.fullPage) });
  const probe = await probeLayout(page);
  const routeErrors = errorsRef.splice(0);
  const rec = {
    ...meta,
    file: fileName,
    relPath: `artifacts/v15/${PHASE}/${fileName}`,
    bytes: fs.statSync(filePath).size,
    probe,
    consoleErrors: routeErrors,
  };
  records.push(rec);
  const flags = [];
  if (probe.overflowX) flags.push(`OVERFLOW_X(${probe.docScrollW}>${probe.vw})`);
  if (probe.hasErrorText) flags.push('ERROR_TEXT');
  if (probe.overlaps.length) flags.push(`OVERLAPS(${probe.overlaps.length})`);
  if (probe.rightOverflowControls.length) flags.push(`RIGHT_CLIP(${probe.rightOverflowControls.length})`);
  if (probe.smallTouchTargets.length) flags.push(`SMALL_TOUCH(${probe.smallTouchTargets.length})`);
  if (probe.clippedTexts.length) flags.push(`CLIPPED_TEXT(${probe.clippedTexts.length})`);
  if (routeErrors.length) flags.push(`ERRORS(${routeErrors.length})`);
  console.log(`[${PHASE.toUpperCase()}] ${fileName} | bg=${probe.resolvedBg} | ${flags.length ? flags.join(' ') : 'OK'}`);
  return rec;
}

async function newMaskedContext(browser, colorScheme, viewport) {
  const ctx = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  ctx.setDefaultNavigationTimeout(120000);
  await ctx.addInitScript({ content: MASK_INIT_SCRIPT });
  await ctx.addInitScript(({ key, value }) => {
    try { localStorage.setItem(key, value); } catch (_) {}
  }, { key: THEME_KEY, value: colorScheme });
  return ctx;
}

function attachErrorListeners(page, bucket) {
  page.on('pageerror', () => bucket.push('pageerror'));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!/favicon\.ico/i.test(txt)) {
        const networkCode = txt.match(/net::ERR_[A-Z_]+/)?.[0];
        bucket.push(networkCode ? `console.error: ${networkCode}` : 'console.error');
      }
    }
  });
}

async function captureGuestMatrix(browser, records) {
  const routes = [
    ['auth-login', '/login'],
    ['auth-register', '/register'],
    ['auth-reset-password', '/reset-password'],
    ['auth-verify-email', '/verify-email'],
    ['auth-onboarding', '/onboarding'],
  ];
  for (const theme of ['light', 'dark']) {
    const ctx = await newMaskedContext(browser, theme, { width: 390, height: 844 });
    const page = await ctx.newPage();
    const errs = [];
    attachErrorListeners(page, errs);
    try {
      let first = true;
      for (const [slug, route] of routes) {
        if (first) {
          await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
          await waitSettled(page, 650);
          first = false;
        } else {
          await spaNav(page, route, 650);
        }
        await captureScreen(page, records, {
          id: `${slug}-390-${theme}`,
          screen: slug,
          route,
          role: 'guest',
          theme,
          width: 390,
          height: 844,
        }, errs);
      }
    } finally {
      await ctx.close();
    }
  }
}

async function captureStudentMatrix(browser, records, email, password) {
  const routes = [
    // Discovery
    ['home', '/home'],
    ['explore', '/explore'],
    ['search', '/search'],
    ['categories', '/categories'],
    ['learning-paths', '/learning-paths'],
    ['announcements', '/announcements'],
    // Learning & Assessment
    ['my-learning', '/my-learning'],
    ['saved', '/saved'],
    ['course-detail', '/course/course-beun-linux-101'],
    ['course-curriculum', '/course/course-beun-linux-101/curriculum'],
    ['course-projects', '/course/course-beun-linux-101/projects'],
    ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101'],
    ['quiz', '/quiz/quiz-beun-linux-m1'],
    ['final-exam', '/final/course-beun-linux-101'],
    ['quiz-history', '/quiz-history'],
    ['projects', '/projects'],
    // Account & Settings
    ['profile', '/profile'],
    ['profile-edit', '/profile/edit'],
    ['profile-notes', '/profile/notes'],
    ['profile-highlights', '/profile/highlights'],
    ['profile-liked-courses', '/profile/liked-courses'],
    ['notifications', '/notifications'],
    ['settings', '/settings'],
    ['settings-appearance', '/settings/appearance'],
    ['settings-learning', '/settings/learning'],
    ['settings-study-plan', '/settings/study-plan'],
    ['settings-stats', '/settings/stats'],
    ['settings-security', '/settings/security'],
    ['settings-accessibility', '/settings/accessibility'],
    ['settings-support', '/settings/support'],
    ['settings-about', '/settings/about'],
  ];

  const ctx = await newMaskedContext(browser, 'light', { width: 390, height: 844 });
  const page = await ctx.newPage();
  const errs = [];
  attachErrorListeners(page, errs);

  try {
    await login(page, email, password);

    if (FINAL_RECHECK) {
      const route = '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101';
      await setAppTheme(page, 'light');
      for (const width of [320, 360, 375, 390, 393, 412, 430, 480, 768, 1024]) {
        const height = width === 320 ? 740 : width === 768 ? 1024 : width === 1024 ? 900 : 844;
        await page.setViewportSize({ width, height });
        await spaNav(page, route, 650);
        await captureScreen(page, records, {
          id: `lesson-reader-${width}-light`, screen: 'lesson-reader', route,
          role: 'student', theme: 'light', width, height,
        }, errs);
      }
      await setAppTheme(page, 'system');
      return;
    }

    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await setAppTheme(page, theme);

      for (const [slug, route] of routes) {
        await spaNav(page, route, 700);
        await captureScreen(page, records, {
          id: `${slug}-390-${theme}`,
          screen: slug,
          route,
          role: 'student',
          theme,
          width: 390,
          height: 844,
        }, errs);
      }

      // Modals & Bottom Sheets
      await spaNav(page, '/explore', 750);
      const sortBtn = page.locator('[data-testid="explore-sort-button"]');
      if (await sortBtn.count()) {
        await sortBtn.evaluate((el) => el.click());
        await page.locator('[data-testid="explore-sort-sheet"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(550);
        await captureScreen(page, records, {
          id: `sheet-explore-sort-390-${theme}`,
          screen: 'sheet-explore-sort',
          route: '/explore',
          role: 'student',
          theme,
          width: 390,
          height: 844,
        }, errs);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(450);
      }

      const filterBtn = page.locator('[data-testid="explore-filter-button"]');
      if (await filterBtn.count()) {
        await filterBtn.evaluate((el) => el.click());
        await page.locator('[data-testid="explore-filter-sheet"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(550);
        await captureScreen(page, records, {
          id: `sheet-explore-filter-390-${theme}`,
          screen: 'sheet-explore-filter',
          route: '/explore',
          role: 'student',
          theme,
          width: 390,
          height: 844,
        }, errs);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(450);
      }

      await spaNav(page, '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', 800);
      const aaBtn = page.locator('[data-testid="lesson-reading-settings"]');
      if (await aaBtn.count()) {
        await aaBtn.click({ timeout: 10000 }).catch(() => aaBtn.evaluate((el) => el.click()));
        await page.locator('[data-testid="bottom-sheet-scroll"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(550);
        await captureScreen(page, records, {
          id: `sheet-reading-aa-390-${theme}`,
          screen: 'sheet-reading-aa',
          route: '/lesson/lesson-beun-linux-m1-l1',
          role: 'student',
          theme,
          width: 390,
          height: 844,
        }, errs);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(450);
      }

      // Lesson Report dialog/sheet (non-destructive)
      const reportBtn = page.getByText(/Bildir|Report/i).first();
      if (await reportBtn.count()) {
        await reportBtn.click({ timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(550);
        await captureScreen(page, records, {
          id: `dialog-lesson-report-390-${theme}`,
          screen: 'dialog-lesson-report',
          route: '/lesson/lesson-beun-linux-m1-l1',
          role: 'student',
          theme,
          width: 390,
          height: 844,
        }, errs);
        const closeBtn = page.getByRole('button', { name: /Vazgeç|İptal|Kapat|Cancel|Close/i }).first();
        if (await closeBtn.count()) {
          await closeBtn.click().catch(() => page.keyboard.press('Escape'));
        } else {
          await page.keyboard.press('Escape');
        }
        await page.waitForTimeout(450);
      }
    }

    // Responsive Sweep (Light theme) across 320, 768, 1024
    await page.emulateMedia({ colorScheme: 'light' });
    await setAppTheme(page, 'light');

    const responsivePlan = [
      ...[360, 375, 393, 412, 430, 480].map((width) => ({
        width,
        height: 844,
        routes: [
          ['explore', '/explore'],
          ['profile', '/profile'],
          ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101'],
        ],
      })),
      {
        width: 320, height: 740,
        routes: [
          ['home', '/home'],
          ['explore', '/explore'],
          ['search', '/search'],
          ['course-detail', '/course/course-beun-linux-101'],
          ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101'],
          ['quiz', '/quiz/quiz-beun-linux-m1'],
          ['profile', '/profile'],
          ['settings', '/settings'],
        ],
      },
      {
        width: 768, height: 1024,
        routes: [
          ['home', '/home'],
          ['explore', '/explore'],
          ['my-learning', '/my-learning'],
          ['course-detail', '/course/course-beun-linux-101'],
          ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101'],
          ['profile', '/profile'],
          ['settings', '/settings'],
        ],
      },
      {
        width: 1024, height: 900,
        routes: [
          ['home', '/home'],
          ['explore', '/explore'],
          ['course-detail', '/course/course-beun-linux-101'],
          ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101'],
          ['settings', '/settings'],
        ],
      },
    ];

    for (const vp of responsivePlan) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(300);
      for (const [slug, route] of vp.routes) {
        await spaNav(page, route, 650);
        await captureScreen(page, records, {
          id: `${slug}-${vp.width}-light`,
          screen: slug,
          route,
          role: 'student',
          theme: 'light',
          width: vp.width,
          height: vp.height,
        }, errs);
      }
    }

    // Restore student preference to system
    await page.setViewportSize({ width: 390, height: 844 });
    await setAppTheme(page, 'system');
  } finally {
    await ctx.close();
  }

  // Guest 320dp responsive check for auth screens (especially 8-digit OTP verify-email)
  const guest320 = await newMaskedContext(browser, 'light', { width: 320, height: 740 });
  const gPage = await guest320.newPage();
  const gErrs = [];
  attachErrorListeners(gPage, gErrs);
  try {
    let first = true;
    for (const [slug, route] of [
      ['auth-login', '/login'],
      ['auth-register', '/register'],
      ['auth-verify-email', '/verify-email'],
    ]) {
      if (first) {
        await gPage.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await waitSettled(gPage, 600);
        first = false;
      } else {
        await spaNav(gPage, route, 600);
      }
      await captureScreen(gPage, records, {
        id: `${slug}-320-light`,
        screen: slug,
        route,
        role: 'guest',
        theme: 'light',
        width: 320,
        height: 740,
      }, gErrs);
    }
  } finally {
    await guest320.close();
  }
}

async function captureAdminMatrix(browser, records, email, password) {
  const routes = [
    ['admin-studio-home', '/studio'],
    ['admin-studio-manage', '/studio/manage'],
    ['admin-studio-editor', '/studio/course-beun-linux-101'],
    ['admin-studio-support', '/studio/support'],
  ];

  const ctx = await newMaskedContext(browser, 'light', { width: 390, height: 844 });
  const page = await ctx.newPage();
  const errs = [];
  attachErrorListeners(page, errs);

  try {
    await login(page, email, password);

    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await setAppTheme(page, theme);
      for (const [slug, route] of routes) {
        await spaNav(page, route, 900);
        if (slug === 'admin-studio-editor') {
          await page.locator('[data-testid="studio-course-editor"]').waitFor({ state: 'visible', timeout: 15000 });
        }
        await captureScreen(page, records, {
          id: `${slug}-390-${theme}`,
          screen: slug,
          route,
          role: 'admin',
          theme,
          width: 390,
          height: 844,
        }, errs);
      }
    }

    // Admin responsive 320 & 768 & 1024 (Light)
    await page.emulateMedia({ colorScheme: 'light' });
    await setAppTheme(page, 'light');
    for (const [w, h, slug, route] of [
      [320, 740, 'admin-studio-manage', '/studio/manage'],
      [768, 1024, 'admin-studio-home', '/studio'],
      [1024, 900, 'admin-studio-editor', '/studio/course-beun-linux-101'],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await spaNav(page, route, 800);
      if (slug === 'admin-studio-editor') {
        await page.locator('[data-testid="studio-course-editor"]').waitFor({ state: 'visible', timeout: 15000 });
      }
      await captureScreen(page, records, {
        id: `${slug}-${w}-light`,
        screen: slug,
        route,
        role: 'admin',
        theme: 'light',
        width: w,
        height: h,
      }, errs);
    }

    // Restore admin QA saved preference (dark)
    await page.setViewportSize({ width: 390, height: 844 });
    await setAppTheme(page, 'dark');
  } finally {
    await ctx.close();
  }
}

async function main() {
  loadEnv('.env.qa.local');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(AUDIT_DIR, { recursive: true });

  const studentEmail = process.env.BEUN_QA_STUDENT_EMAIL;
  const studentPassword = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;

  const blockedRoles = [];
  const records = [];
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });

  try {
    await captureGuestMatrix(browser, records);

    if (studentEmail && studentPassword) {
      try {
        await captureStudentMatrix(browser, records, studentEmail, studentPassword);
      } catch (error) {
        blockedRoles.push({ role: 'student', reason: error.name });
      }
    } else {
      blockedRoles.push({ role: 'student', reason: 'Missing BEUN_QA_STUDENT_EMAIL / BEUN_QA_STUDENT_PASSWORD' });
    }

    if (FINAL_RECHECK) {
      // The final source recheck covers the guest auth and learner reader edits.
    } else if (adminEmail && adminPassword) {
      try {
        await captureAdminMatrix(browser, records, adminEmail, adminPassword);
      } catch (error) {
        blockedRoles.push({ role: 'admin', reason: error.name });
      }
    } else {
      blockedRoles.push({ role: 'admin', reason: 'Missing BEUN_QA_ADMIN_EMAIL / BEUN_QA_ADMIN_PASSWORD' });
    }
  } finally {
    await browser.close();
  }

  const commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  const gitDirty = execSync('git status --short', { cwd: ROOT }).toString().trim().split(/\r?\n/).filter(Boolean);

  const summary = {
    phase: PHASE,
    generatedAt: new Date().toISOString(),
    commit,
    gitDirtyCount: gitDirty.length,
    platform: 'Expo Web (Chromium headless)',
    origin: WEB,
    blockedRoles,
    totalCaptures: records.length,
    overflowCount: records.filter((r) => r.probe.overflowX).length,
    errorTextCount: records.filter((r) => r.probe.hasErrorText).length,
    overlapCount: records.filter((r) => r.probe.overlaps.length > 0).length,
    rightClipCount: records.filter((r) => r.probe.rightOverflowControls.length > 0).length,
    smallTouchCount: records.filter((r) => r.probe.smallTouchTargets.length > 0).length,
    clippedTextCount: records.filter((r) => r.probe.clippedTexts.length > 0).length,
    consoleErrorRoutes: records.filter((r) => r.consoleErrors.length > 0).length,
    records,
  };

  const outJson = path.join(AUDIT_DIR, `${PHASE}-metrics.json`);
  fs.writeFileSync(outJson, JSON.stringify(summary, null, 2));
  console.log('\n=== V15 VISUAL AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    phase: summary.phase,
    commit: summary.commit,
    totalCaptures: summary.totalCaptures,
    overflowCount: summary.overflowCount,
    errorTextCount: summary.errorTextCount,
    overlapCount: summary.overlapCount,
    rightClipCount: summary.rightClipCount,
    smallTouchCount: summary.smallTouchCount,
    clippedTextCount: summary.clippedTextCount,
    consoleErrorRoutes: summary.consoleErrorRoutes,
    blockedRoles: summary.blockedRoles,
    metricsPath: outJson,
  }, null, 2));
  if (blockedRoles.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`FATAL: ${String(err && err.message ? err.message : err).split('\n')[0]}`);
  process.exit(1);
});
