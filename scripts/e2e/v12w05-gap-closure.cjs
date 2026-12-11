#!/usr/bin/env node
'use strict';
/** V12W05 gap closure: Firefox/WebKit critical public flows + dark-mode visual proof (Chromium). */
const path = require('node:path');
const fs = require('node:fs');
const { chromium, firefox, webkit } = require(process.env.PW_PATH || 'playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(ROOT, 'artifacts', 'verification', 'v12w04');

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
const evidence = { generatedAt: new Date().toISOString(), head: require('node:child_process').execSync('git rev-parse --short HEAD').toString().trim(), firefox: [], webkit: [], darkMode: null };

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

const PUBLIC_ROUTES = [
  { id: 'login', route: '/login', mustHave: 'input', minText: 60 },
  { id: 'register', route: '/register', mustHave: 'input', minText: 60 },
  { id: 'legal', route: '/legal/privacy-policy', minText: 80 },
  { id: 'not-found', route: '/this-route-does-not-exist-xyz', minText: 20 },
];

async function runBrowserFlows(browserType, label, bucket) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1112 }]) {
    const browser = await browserType.launch({ headless: true });
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.setDefaultNavigationTimeout(120000);
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 200)); });
    page.on('pageerror', (err) => errors.push(String(err.message || err).slice(0, 200)));

    for (const item of PUBLIC_ROUTES) {
      errors.length = 0;
      const t0 = Date.now();
      await page.goto(`${WEB}${item.route}`, { waitUntil: 'domcontentloaded', timeout: 120000 }).catch((e) => errors.push('goto:' + String(e).slice(0, 120)));
      await bootGate(page);
      if (item.id === 'course-preview') {
        await page.locator('[data-testid="course-preview-loading"]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
        await page.waitForTimeout(800);
      } else {
        await page.waitForTimeout(item.route === '/login' ? 2500 : 1800);
      }
      const overflow = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      const textLen = await page.evaluate(() => document.body.innerText.trim().length);
      const hasControl = item.mustHave ? (await page.locator(item.mustHave).count()) > 0 : null;
      // keyboard: Tab reaches a focusable primary control
      let tabFocus = null;
      await page.keyboard.press('Tab').catch(() => undefined);
      await page.waitForTimeout(250);
      tabFocus = await page.evaluate(() => {
        const el = document.activeElement;
        return el && el !== document.body ? el.tagName : null;
      });
      // back behavior on legal
      let backOk = null;
      if (item.id === 'legal') {
        await page.goBack().catch(() => undefined);
        await page.waitForTimeout(1500);
        backOk = page.url().includes('/legal') ? 'stayed' : 'navigated';
        await page.goto(`${WEB}${item.route}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
        await bootGate(page);
        await page.waitForTimeout(1200);
      }
      const pass = errors.length === 0 && overflow.doc === 0 && textLen >= item.minText && (hasControl === null || hasControl);
      bucket.push({
        id: `${label}:${item.id}@${viewport.width}`,
        pass,
        textLen, overflow: overflow.doc, hasControl, tabFocus, backOk,
        consoleErrors: errors.slice(0, 2),
        ms: Date.now() - t0,
      });
      console.log(`${pass ? 'PASS' : 'FAIL'} ${bucket[bucket.length - 1].id} textLen=${textLen} ov=${overflow.doc} tab=${tabFocus} errs=${errors.length}${backOk ? ' back=' + backOk : ''}`);
    }
    await ctx.close();
    await browser.close();
  }
}

async function darkModeProof() {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(1000);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(env.BEUN_QA_STUDENT_EMAIL);
  await inputs.nth(1).fill(env.BEUN_QA_STUDENT_PASSWORD);
  await page.getByRole('button', { name: /giriş yap|sign in/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1200);

  // Find elements with theme-dependent backgrounds by scanning for non-fixed backgrounds
  const findThemedElements = () => page.evaluate(() => {
    const fixedBgs = new Set(['rgb(11, 21, 48)', 'rgb(11, 21, 30)', 'rgba(0, 0, 0, 0)']);
    const candidates = [...document.querySelectorAll('div, section')]
      .map((el) => {
        const bg = getComputedStyle(el).backgroundColor;
        const rect = el.getBoundingClientRect();
        return { el, bg, width: rect.width, height: rect.height, testid: el.getAttribute('data-testid') };
      })
      .filter((item) => item.width > 100 && item.height > 50 && !fixedBgs.has(item.bg));
    // Pick up to 5 unique backgrounds
    const seen = new Set();
    return candidates
      .filter((item) => {
        if (seen.has(item.bg)) return false;
        seen.add(item.bg);
        return true;
      })
      .slice(0, 5)
      .map((item) => ({ background: item.bg, testid: item.testid, width: item.width, height: item.height }));
  });

  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(1800);
  const before = await findThemedElements();

  // First switch to Açık (light) to prove theme changes
  const clickedLight = await page.evaluate(() => {
    const all = [...document.querySelectorAll('*')];
    const leaf = all.find((e) => e.textContent.trim() === 'Açık' && e.children.length === 0);
    if (!leaf) return 'no-leaf-light';
    let t = leaf;
    for (let k = 0; k < 5 && t.parentElement; k++) {
      t = t.parentElement;
      if (t.getAttribute('role') === 'button' || t.hasAttribute('tabindex')) break;
    }
    t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'clicked-light';
  });
  await page.waitForTimeout(2000);
  const afterLight = await findThemedElements();

  // Then switch to Koyu (dark)
  const clickedDark = await page.evaluate(() => {
    const all = [...document.querySelectorAll('*')];
    const leaf = all.find((e) => e.textContent.trim() === 'Koyu' && e.children.length === 0);
    if (!leaf) return 'no-leaf-dark';
    let t = leaf;
    for (let k = 0; k < 5 && t.parentElement; k++) {
      t = t.parentElement;
      if (t.getAttribute('role') === 'button' || t.hasAttribute('tabindex')) break;
    }
    t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'clicked-dark';
  });
  await page.waitForTimeout(2000);
  const afterDark = await findThemedElements();

  // Persist across reload
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(2200);
  const persisted = await findThemedElements();

  // Check if backgrounds changed between light and dark
  const lightBgs = new Set(afterLight.map((b) => b.background));
  const darkBgs = new Set(afterDark.map((b) => b.background));
  const changedLightToDark = lightBgs.size !== darkBgs.size || ![...lightBgs].every((bg) => darkBgs.has(bg));
  const persistedBgs = new Set(persisted.map((b) => b.background));
  const persistedSameAsDark = darkBgs.size === persistedBgs.size && [...darkBgs].every((bg) => persistedBgs.has(bg));

  evidence.darkMode = { clickedLight, clickedDark, before, afterLight, afterDark, persisted, changedLightToDark, persistedSameAsDark };
  console.log('DARKMODE', JSON.stringify({ changedLightToDark, persistedSameAsDark, lightCount: afterLight.length, darkCount: afterDark.length }));
  await ctx.close();
  await browser.close();
}

async function authenticatedCoursePreview(bucket) {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(120000);
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 200)); });
  page.on('pageerror', (err) => errors.push(String(err.message || err).slice(0, 200)));

  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(1000);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(env.BEUN_QA_STUDENT_EMAIL);
  await inputs.nth(1).fill(env.BEUN_QA_STUDENT_PASSWORD);
  await page.getByRole('button', { name: /giriş yap|sign in/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1200);

  errors.length = 0;
  const t0 = Date.now();
  await page.goto(`${WEB}/course-preview/siber-guvenlige-giris`, { waitUntil: 'domcontentloaded', timeout: 120000 }).catch((e) => errors.push('goto:' + String(e).slice(0, 120)));
  await bootGate(page);
  await page.locator('[data-testid="course-preview-loading"]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  const textLen = await page.evaluate(() => document.body.innerText.trim().length);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const hasCta = (await page.locator('[data-testid="course-preview-cta"]').count()) > 0;
  const pass = errors.length === 0 && overflow === 0 && textLen >= 80 && hasCta;
  bucket.push({
    id: 'chromium:course-preview-auth@390',
    pass,
    textLen, overflow, hasControl: hasCta,
    consoleErrors: errors.slice(0, 2),
    ms: Date.now() - t0,
  });
  console.log(`${pass ? 'PASS' : 'FAIL'} chromium:course-preview-auth@390 textLen=${textLen} ov=${overflow} cta=${hasCta} errs=${errors.length}`);
  await ctx.close();
  await browser.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await runBrowserFlows(firefox, 'firefox', evidence.firefox);
  await runBrowserFlows(webkit, 'webkit', evidence.webkit);
  evidence.authenticated = [];
  await authenticatedCoursePreview(evidence.authenticated);
  await darkModeProof();
  const fx = evidence.firefox.filter((r) => !r.pass);
  const wk = evidence.webkit.filter((r) => !r.pass);
  const auth = evidence.authenticated.filter((r) => !r.pass);
  fs.writeFileSync(path.join(OUT, 'v12w05-gap-closure.json'), JSON.stringify(evidence, null, 2));
  console.log(`SUMMARY firefox=${evidence.firefox.length - fx.length}/${evidence.firefox.length} webkit=${evidence.webkit.length - wk.length}/${evidence.webkit.length} auth=${evidence.authenticated.length - auth.length}/${evidence.authenticated.length} darkChanged=${evidence.darkMode.changedLightToDark} darkPersisted=${evidence.darkMode.persistedSameAsDark}`);
  process.exitCode = (fx.length || wk.length || auth.length || !evidence.darkMode.changedLightToDark || !evidence.darkMode.persistedSameAsDark) ? 1 : 0;
}
main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
