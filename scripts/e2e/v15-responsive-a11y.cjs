#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { fillLogin, loadEnv, navigate } = require('./v15-hosted-smoke.cjs');
const { resolvePlaywright } = require('./playwright-resolver.cjs');

const WEB = new URL(process.env.QA_WEB_ORIGIN || 'http://localhost:18082').origin;
const SMOKE_ONLY = process.env.QA_SMOKE_ONLY === '1';
const OUTPUT = path.resolve(__dirname, '../../artifacts/v15/audit');
const WIDTHS = SMOKE_ONLY ? [390, 768] : [320, 360, 375, 390, 393, 412, 430, 480, 768, 1024];
const THEMES = SMOKE_ONLY ? ['light'] : ['light', 'dark'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PUBLIC_ROUTES = [
  ['home', '/home', '[data-testid="tab-slot-home"]', '[data-testid^="home-course-"]'],
  ['explore', '/explore', '[data-testid="tab-slot-explore"]', '[data-testid^="explore-course-"]'],
  ['search', '/search', '[data-testid="tab-slot-search"]', '[data-testid="search-input"]'],
  ['course-detail', '/course/course-beun-linux-101', '[data-testid="course-detail-screen"]', '[data-testid="course-primary-cta"]'],
];
const ROUTES = {
  guest: [
    ...PUBLIC_ROUTES,
    ['login', '/login', '[data-testid="login-screen"]', '[data-testid="login-guest-continue"]'],
    ['verify-email', '/verify-email', '[data-testid="verify-email-screen"]', '[data-testid="verify-back-to-login"]'],
    ['reset-password', '/reset-password', '[data-testid="reset-password-screen"]', '[data-testid="reset-password-submit"]'],
  ],
  student: [
    ...PUBLIC_ROUTES,
    ['lesson-reader', '/lesson/lesson-beun-linux-m1-l1?courseId=course-beun-linux-101', '[data-testid="lesson-screen"]', '[data-testid="lesson-reading-settings"]'],
    ['quiz', '/quiz/quiz-beun-linux-m1', '[data-testid="quiz-screen"]', '[data-testid="quiz-start-btn"]'],
    ['final', '/final/course-beun-linux-101', '[data-testid="final-screen"]', '[data-testid="final-start-card"]'],
    ['profile', '/profile', '[data-testid="profile-screen"]', '[data-testid="profile-learning-summary"]'],
    ['settings', '/settings', '[data-testid="settings-screen"]', '[data-testid="settings-sign-out-button"]'],
  ],
  admin: [
    ['admin-studio', '/studio', '[data-testid="studio-screen"]', '[data-testid="studio-courses-card"]'],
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
  const module = require(modulePath);
  return module.AxeBuilder || module.default || module;
}

// The account preference wins over browser media. Change only the GET response
// consumed by this test browser so both themes can run without saving preferences.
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
    await page.getByTestId('brand-intro').waitFor({ state: 'hidden' });
    if (role === 'guest') await page.getByTestId('login-guest-continue').click();
    else await fillLogin(page, email, password);
    await page.waitForURL((url) => url.pathname === '/home');
    const roleMarker = role === 'guest' ? 'home-guest-discovery' : 'home-notifications-button';
    await page.getByTestId(roleMarker).waitFor();
    return null;
  } catch {
    return 'SESSION_SETUP_FAILED';
  }
}

async function openScreen(page, route, selector) {
  await navigate(page, route);
  const ready = page.locator(`${selector}:visible`).first();
  try {
    await ready.waitFor({ timeout: 12000 });
  } catch {
    await page.goto(new URL(route, WEB).href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await ready.waitFor({ timeout: 15000 });
  }
  await page.getByTestId('brand-intro').waitFor({ state: 'hidden' });
  return new URL(page.url()).pathname === new URL(route, WEB).pathname;
}

async function waitForLayout(page) {
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 1500))]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function measureDom(page, selector, useFallback, authFlow) {
  return page.evaluate(({ selector, useFallback, authFlow }) => {
    const root = document.documentElement;
    const interactive = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="slider"], [tabindex]:not([tabindex="-1"])';
    const clipModes = /^(hidden|clip)$/;
    const report = () => ({ count: 0, examples: [] });
    const add = (bucket, example) => {
      bucket.count++;
      if (bucket.examples.length < 20) bucket.examples.push(example);
    };
    const addViolation = (bucket, element, detail) => {
      const target = [];
      for (let node = element; node; node = node.parentElement) {
        const siblings = [...node.parentNode.children].filter((sibling) => sibling.localName === node.localName);
        target.unshift(`${CSS.escape(node.localName)}:nth-of-type(${siblings.indexOf(node) + 1})`);
      }
      const shell = element.cloneNode(false);
      for (const name of shell.getAttributeNames()) {
        if (/^(?:role|type|aria-[\w-]+)$/.test(name)) shell.setAttribute(name, '[redacted]');
        else shell.removeAttribute(name);
      }
      bucket.count++;
      bucket.examples.push({ ...detail, target: [target.join(' > ')], html: shell.outerHTML.slice(0, 240) });
    };
    const clippedText = report();
    const overlap = report();
    const under44 = report();
    const under48 = report();
    const aria = report();
    const labels = report();
    const contrast = report();
    const boxes = [];
    let contrastMeasured = 0;
    let contrastNeedsReview = 0;
    const styles = new Map();
    const styleOf = (element) => {
      if (!styles.has(element)) styles.set(element, getComputedStyle(element));
      return styles.get(element);
    };
    const visible = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const screen = [...document.querySelectorAll(selector)].find(visible);
    if (!screen) throw new Error('Screen disappeared before measurement');
    const coordinates = (rect) => ({
      x: Math.round(rect.left), y: Math.round(rect.top),
      width: Math.round(rect.width * 100) / 100, height: Math.round(rect.height * 100) / 100,
    });
    const rgb = (value) => {
      if (!/^rgba?\(/.test(value)) return null;
      const [r, g, b, alpha = 1] = value.match(/[\d.]+/g).map(Number);
      return [r, g, b, alpha];
    };
    const luminance = ([r, g, b]) => [r, g, b].map((channel) => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const background = (element, requireSolid) => {
      const layers = [];
      for (let node = element; node; node = node.parentElement) {
        const style = styleOf(node);
        if (requireSolid && (style.backgroundImage !== 'none' || style.opacity !== '1' ||
            style.filter !== 'none' || style.backdropFilter !== 'none' || style.mixBlendMode !== 'normal')) return null;
        const color = rgb(style.backgroundColor);
        if (!color) return null;
        if (color[3]) layers.push(color);
        if (color[3] === 1) break;
      }
      if (!layers.length || layers.at(-1)[3] !== 1) return null;
      return layers.reverse().reduce((base, [r, g, b, alpha]) => (
        [r, g, b].map((channel, index) => alpha * channel + (1 - alpha) * base[index])
      ), [0, 0, 0]);
    };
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
      const box = addBox(element, 'control', rect);
      if (box.width <= 1 || box.height <= 1 || element.matches(':disabled,[aria-disabled="true"]')) continue;
      const detail = { tag: element.localName, ...coordinates(rect) };
      if (rect.width < 44 || rect.height < 44) add(under44, detail);
      if (rect.width < 48 || rect.height < 48) add(under48, detail);
      if (!useFallback || element.closest('[aria-hidden="true"]')) continue;
      const referenceLabel = (element.getAttribute('aria-labelledby') || '').split(/\s+/)
        .some((id) => id && document.getElementById(id)?.textContent.trim());
      const directLabel = element.getAttribute('aria-label')?.trim() || [...(element.labels || [])].some((label) => label.textContent.trim());
      const nameFromContent = !element.matches('input:not([type="button"],[type="submit"],[type="reset"],[type="image"]),textarea,select,[role="slider"],[role="combobox"]');
      const content = nameFromContent && (element.textContent.trim() || element.querySelector('img[alt]:not([alt=""])') ||
        element.getAttribute('alt')?.trim() || element.matches('input[type="submit"],input[type="reset"]') ||
        (element.matches('input[type="button"]') && element.value.trim()));
      if (!referenceLabel && !directLabel && !content && !element.getAttribute('title')?.trim()) addViolation(labels, element, detail);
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
      const style = styleOf(element);
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        const parentStyle = styleOf(node);
        if (!clipModes.test(parentStyle.overflowX) && !clipModes.test(parentStyle.overflowY)) continue;
        const elementBox = node.getBoundingClientRect();
        const clipped = rects.some((rect) => (
          (clipModes.test(parentStyle.overflowX) && (rect.left < elementBox.left - 1 || rect.right > elementBox.right + 1)) ||
          (clipModes.test(parentStyle.overflowY) && (rect.top < elementBox.top - 1 || rect.bottom > elementBox.bottom + 1))
        ));
        if (clipped) {
          add(clippedText, { ...coordinates(elementBox), intentionalEllipsis: parentStyle.textOverflow === 'ellipsis' || Number(parentStyle.webkitLineClamp) > 0 });
          break;
        }
      }
      if (!element.closest(interactive)) {
        for (const rect of rects) addBox(element, 'text', rect);
      }
      if (!useFallback || !rects.some((rect) => displayBox(element, rect).width > 1 && displayBox(element, rect).height > 1)) continue;
      const base = background(element, true);
      const foreground = rgb(style.color);
      if (!base || !foreground) {
        contrastNeedsReview++;
        continue;
      }
      const rgba = base.map((channel, index) => channel * (1 - foreground[3]) + foreground[index] * foreground[3]);
      const light = luminance(rgba);
      const dark = luminance(base);
      const ratio = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
      const fontSize = parseFloat(style.fontSize);
      const minimum = fontSize >= 24 || (fontSize >= 18.67 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      contrastMeasured++;
      if (ratio < minimum) addViolation(contrast, element, { ...coordinates(rects[0]), ratio: Number(ratio.toFixed(2)), minimum });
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

    if (useFallback) {
      for (const element of document.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls],[aria-checked],[aria-expanded],[aria-selected],[role="switch"],[role="checkbox"],[role="radio"]')) {
        if (!visible(element) || element.closest('[aria-hidden="true"]')) continue;
        for (const name of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
          const value = element.getAttribute(name)?.trim();
          if (value && value.split(/\s+/).some((id) => !document.getElementById(id))) addViolation(aria, element, { attribute: name, issue: 'missing-reference' });
        }
        for (const name of ['aria-checked', 'aria-expanded', 'aria-selected']) {
          const value = element.getAttribute(name);
          const valid = name === 'aria-checked' ? ['true', 'false', 'mixed', 'undefined'] : ['true', 'false', 'undefined'];
          if (value !== null && !valid.includes(value)) addViolation(aria, element, { attribute: name, issue: 'invalid-value' });
        }
        if (element.matches('[role="switch"],[role="checkbox"],[role="radio"]') &&
            !element.matches('input[type="checkbox"],input[type="radio"]') && !element.hasAttribute('aria-checked')) {
          addViolation(aria, element, { attribute: 'aria-checked', issue: 'missing-required-state' });
        }
      }
    }

    const bg = background(screen, false);
    const renderedTheme = bg ? (luminance(bg) < 0.25 ? 'dark' : 'light') : null;
    const scrollWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
    let otp = null;
    if (authFlow === 'verify-email') {
      const hasLinkInstructions = /verification link|doğrulama bağlantısına/i.test(screen.innerText);
      otp = { status: hasLinkInstructions ? 'LINK_BASED' : 'LINK_FLOW_UNVERIFIED', expectedDigits: 0 };
    }
    if (authFlow === 'reset-password') {
      const control = [...screen.querySelectorAll('[data-testid="reset-password-code-input"]')].find(visible);
      if (control) {
        const cells = [...control.querySelectorAll('input[data-testid^="reset-password-code-input-cell-"]')].filter(visible);
        const rows = [...control.querySelectorAll('[data-testid^="reset-password-code-input-row-"]')].filter(visible);
        const bounds = control.getBoundingClientRect();
        const cellsFit = cells.every((cell) => {
          const rect = cell.getBoundingClientRect();
          return rect.left >= Math.max(0, bounds.left) - 1 && rect.right <= Math.min(root.clientWidth, bounds.right) + 1;
        });
        const eightDigits = cells.length === 8 && cells.every((cell, index) =>
          cell.dataset.testid === `reset-password-code-input-cell-${index}` && cell.maxLength === 8);
        otp = { status: eightDigits && cellsFit ? 'PRESENT' : 'INVALID_LAYOUT', digitCount: cells.length,
          rowSizes: rows.map((row) => cells.filter((cell) => row.contains(cell)).length), cellsFit };
      } else {
        const requestStepVisible = [...screen.querySelectorAll('input[autocomplete="email"], input[type="email"]')].some(visible);
        otp = {
          status: requestStepVisible ? 'REQUEST_STEP_ONLY' : 'OTP_STEP_UNVERIFIED',
          digitCount: 0,
          reason: 'Hosted recovery sends a link. The code step requires a development recovery repository result and has no query parameter.',
        };
      }
    }
    return {
      layout: { clientWidth: root.clientWidth, scrollWidth, horizontalOverflow: scrollWidth > root.clientWidth,
        clippedText, overlap, touchTargets: { under44, under48 }, renderedTheme, otp },
      fallback: useFallback ? { aria, labels, contrast: { ...contrast, measured: contrastMeasured, needsReview: contrastNeedsReview } } : null,
    };
  }, { selector, useFallback, authFlow });
}

async function auditFocus(page) {
  // Capture computed styles before keyboard entry and compare each actual Tab stop.
  const baseline = await page.evaluateHandle(() => {
    document.activeElement?.blur();
    const snapshot = (element) => {
      const style = getComputedStyle(element);
      return [style.outlineStyle, style.outlineWidth, style.outlineColor, style.boxShadow,
        style.backgroundColor, style.borderColor, style.color, style.textDecorationLine].join('|');
    };
    return { snapshot, styles: new Map([...document.querySelectorAll('*')].map((el) => [el, snapshot(el)])) };
  });
  const stops = [];
  try {
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const stop = await baseline.evaluate(({ snapshot, styles }) => {
        const element = document.activeElement;
        if (!element || element === document.body || element === document.documentElement) return null;
        return { tag: element.localName, focusVisible: element.matches(':focus-visible'),
          styleChanged: !styles.has(element) ? null : snapshot(element) !== styles.get(element),
          ariaHidden: Boolean(element.closest('[aria-hidden="true"]')) };
      });
      if (stop) stops.push(stop);
    }
  } finally {
    await baseline.dispose();
  }
  return { tabPresses: 8, stops, needsReview: stops.filter((stop) => !stop.focusVisible || stop.styleChanged !== true || stop.ariaHidden).length };
}

async function auditAxe(AxeBuilder, page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const rules = (items) => items.map(({ id, impact, nodes }) => ({ id, impact, affectedNodes: nodes.length }));
  const violations = await page.evaluate((items) => {
    // Use structural selectors and shallow markup to keep account data out of reports.
    const describe = ({ target, html }) => {
      const pathFor = (element) => {
        const segments = [];
        for (let node = element; node; node = node.parentElement) {
          const siblings = [...(node.parentNode?.children || [])].filter((sibling) => sibling.localName === node.localName);
          segments.unshift(`${CSS.escape(node.localName)}:nth-of-type(${siblings.indexOf(node) + 1})`);
        }
        return segments.join(' > ');
      };
      let root = document;
      const safeTarget = target.map((entry) => {
        const chain = Array.isArray(entry) ? entry : [entry];
        const segments = chain.map((selector, index) => {
          let element;
          try { element = root?.querySelector(selector); } catch { /* axe selector may be unavailable */ }
          root = index < chain.length - 1 ? element?.shadowRoot : element?.contentDocument;
          if (element) return pathFor(element);
          // Preserve locator structure for inaccessible frames without exporting selector values.
          return selector.replace(/\[[^\]]*\]|[.#][^\s>+~:]+|"[^"]*"|'[^']*'/g, '[redacted]');
        });
        return Array.isArray(entry) ? segments : segments[0];
      });
      const opening = html.match(/^<([a-z][\w-]*)([^>]*?)>/i);
      const names = [...(opening?.[2] || '').matchAll(/\s(role|type|aria-[\w-]+)=/g)].map((match) => match[1]);
      const attributes = names.map((name) => ` ${name}="[redacted]"`).join('');
      return { target: safeTarget, html: (opening ? `<${opening[1]}${attributes}>` : '').slice(0, 240) };
    };
    return items.map(({ id, impact, nodes }) => ({
      id, impact, affectedNodes: nodes.length, nodes: nodes.map(describe),
    }));
  }, result.violations.map(({ id, impact, nodes }) => ({
    id, impact, nodes: nodes.map(({ target, html }) => ({ target, html })),
  })));
  return { version: result.testEngine.version, violations,
    incomplete: rules(result.incomplete), passedRules: result.passes.length, inapplicableRules: result.inapplicable.length };
}

async function checkOriginReachable(origin) {
  try {
    const response = await fetch(origin, { method: 'GET', signal: AbortSignal.timeout(3500) });
    if (response.status >= 500) {
      return { ok: false, reason: `HTTP ${response.status}` };
    }
    return { ok: true, status: response.status };
  } catch (error) {
    const code = error?.cause?.code || error?.code || error?.name || 'UNREACHABLE';
    return { ok: false, reason: String(code) };
  }
}

async function runMatrix(browser, AxeBuilder, responsive, accessibility) {
  const activeRoles = SMOKE_ONLY ? [['guest', ROUTES.guest]] : Object.entries(ROUTES);
  for (const [role, routes] of activeRoles) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce',
    });
    try {
      await applySystemTheme(context);
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const blocked = await startSession(page, role);
      for (const theme of THEMES) {
        if (!blocked) await page.emulateMedia({ colorScheme: theme });
        for (const width of WIDTHS) {
          const height = ({ 320: 740, 768: 1024, 1024: 900 })[width] || 844;
          if (!blocked) await page.setViewportSize({ width, height });
          for (const [screen, route, selector, ready] of routes) {
            const key = { screen, route, role, theme, width, height };
            const layout = { ...key, status: blocked || 'SCREEN_UNAVAILABLE' };
            const a11y = { ...layout };
            responsive.push(layout);
            accessibility.push(a11y);
            if (blocked) continue;
            try {
              if (!await openScreen(page, route, ready)) {
                layout.status = a11y.status = 'UNEXPECTED_ROUTE';
                continue;
              }
              await waitForLayout(page);
              const probe = await measureDom(page, selector, !AxeBuilder, screen);
              Object.assign(layout, probe.layout, { status: probe.layout.renderedTheme === theme ? 'MEASURED' : 'THEME_UNVERIFIED' });
              a11y.renderedTheme = layout.renderedTheme;
              a11y.status = 'AUDIT_FAILED';
              Object.assign(a11y, AxeBuilder ? await auditAxe(AxeBuilder, page) : {
                ...probe.fallback, focus: await auditFocus(page),
              }, { status: layout.status });
            } catch {
              // Playwright errors can contain URLs, field values and DOM snippets.
            }
          }
          console.log(`[responsiveness/a11y] ${role} ${theme} ${width}dp ${blocked || 'processed'}`);
        }
      }
    } finally {
      await context.close();
    }
  }
}

async function main() {
  loadEnv('.env.qa.local');
  fs.mkdirSync(OUTPUT, { recursive: true });
  const responsive = [];
  const accessibility = [];
  const activeRoutes = SMOKE_ONLY ? ROUTES.guest : Object.values(ROUTES).flat();
  const meta = {
    generatedAt: new Date().toISOString(),
    platform: 'Expo Web / Chromium (Web Responsive/A11y helper evidence — not native Android proof)',
    evidenceScope: 'WEB_RESPONSIVE_A11Y_HELPER',
    smokeOnly: SMOKE_ONLY,
    origin: WEB,
    widths: WIDTHS,
    themes: THEMES,
    expectedCases: activeRoutes.length * WIDTHS.length * THEMES.length,
    themeControl: 'Chromium color scheme and browser-only user_settings GET theme override',
  };
  let selectedEngine = null;
  let fatal = null;
  const preflight = await checkOriginReachable(WEB);
  if (!preflight.ok) {
    fatal = 'QA_WEB_ORIGIN_UNREACHABLE';
    console.error(
      `[responsiveness/a11y] Preflight failed: ${WEB} is unreachable (${preflight.reason}). ` +
      `Start Expo Web on ${WEB} (e.g. npx expo start --web --port 18082) or set QA_WEB_ORIGIN before running.`,
    );
  } else {
    try {
      const AxeBuilder = findAxe();
      selectedEngine = AxeBuilder ? '@axe-core/playwright' : 'dom-fallback';
      const { chromium } = resolvePlaywright();
      const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
      try {
        await runMatrix(browser, AxeBuilder, responsive, accessibility);
      } finally {
        await browser.close();
      }
    } catch {
      fatal = 'BROWSER_OR_HARNESS_FAILURE';
    }
  }
  const write = (file, data) => {
    fs.writeFileSync(path.join(OUTPUT, file), `${JSON.stringify(data, null, 2)}\n`);
  };
  const measured = (records) => records.filter(({ status }) => status === 'MEASURED').length;
  const authCases = WIDTHS.length * THEMES.length;
  const countOtp = (screen, expected) => responsive.filter(({ screen: name, otp, status }) =>
    name === screen && status === 'MEASURED' && otp?.status === expected).length;
  const verifyEmailLinkBased = countOtp('verify-email', 'LINK_BASED');
  const otpPresent = countOtp('reset-password', 'PRESENT');
  const otpRequestOnly = countOtp('reset-password', 'REQUEST_STEP_ONLY');
  const responsiveMeasured = measured(responsive);
  const a11yMeasured = measured(accessibility);
  const engine = accessibility.some(({ status }) => /^(MEASURED|THEME_UNVERIFIED)$/.test(status)) ? selectedEngine : 'NOT_RUN';
  write('responsive-10width.json', {
    ...meta, fatal, measured: responsiveMeasured,
    measurementScope: 'Document overflow and viewport-visible DOM geometry. Touch flags use control bounding boxes.',
    otp: {
      verifyEmail: { linkBased: verifyEmailLinkBased, expected: authCases },
      resetPassword: { present: otpPresent, requestStepOnly: otpRequestOnly, expected: authCases },
      componentTest: '__tests__/design-system/v15-design-system.test.tsx (320dp render and width resolver cases)',
      recoveryFlowTest: '__tests__/frontend/f5-personal-auth.test.tsx (development repository fixture)',
    },
    records: responsive,
  });
  write('a11y-wcag.json', {
    ...meta, fatal, engine, selectedEngine, measured: a11yMeasured, wcagTags: engine === '@axe-core/playwright' ? TAGS : [],
    nodeEvidence: 'Structural CSS selectors and short HTML snippets with attribute values and text removed.',
    scope: engine === 'dom-fallback' ? 'Partial audit of rendered labels, ARIA references and state, solid-background text contrast and eight keyboard Tab steps per screen. Unresolved contrast and focus observations need manual review.' : engine === '@axe-core/playwright' ? 'Automated WCAG 2.0/2.1 A/AA rules.' : null,
    records: accessibility,
  });
  console.log(JSON.stringify({ engine, fatal, expectedCases: meta.expectedCases, responsiveMeasured, a11yMeasured,
    verifyEmailLinkBased, otpPresent, otpRequestOnly }));
  if (fatal || responsiveMeasured !== meta.expectedCases || a11yMeasured !== meta.expectedCases ||
      verifyEmailLinkBased !== authCases || otpPresent + otpRequestOnly !== authCases) process.exitCode = 1;
}

main().catch(() => {
  console.error('Responsive/a11y audit could not write its reports.');
  process.exitCode = 1;
});
