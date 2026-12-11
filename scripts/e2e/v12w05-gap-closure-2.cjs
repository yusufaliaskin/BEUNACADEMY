#!/usr/bin/env node
'use strict';
/** V12W05 gap closure 2: real theme-token surface probe + course-preview rerun with a real id. */
const path = require('node:path');
const fs = require('node:fs');
const { chromium, firefox } = require(process.env.PW_PATH || 'playwright');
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

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

/** Collect computed backgrounds of the deepest opaque containers (Screen roots, cards, rows). */
function themeSnapshot(page) {
  return page.evaluate(() => {
    const out = { pref: localStorage.getItem('beun.theme.preference.v1'), surfaces: [] };
    const candidates = [...document.querySelectorAll('[data-testid]')]
      .filter((el) => /screen|card|row|list|sheet|banner|surface|bar|shell|slot/i.test(el.getAttribute('data-testid') || ''));
    const seen = new Set();
    for (const el of candidates) {
      const bg = getComputedStyle(el).backgroundColor;
      if (!bg || bg === 'rgba(0, 0, 0, 0)') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120) continue;
      const key = bg;
      if (seen.has(key)) continue;
      seen.add(key);
      out.surfaces.push({ testid: el.getAttribute('data-testid'), bg, width: Math.round(r.width) });
      if (out.surfaces.length >= 6) break;
    }
    return out;
  });
}

async function selectTheme(page, label) {
  return page.evaluate((want) => {
    const all = [...document.querySelectorAll('*')];
    const leaf = all.find((e) => e.textContent.trim() === want && e.children.length === 0);
    if (!leaf) return 'no-leaf';
    let t = leaf;
    for (let k = 0; k < 5 && t.parentElement; k++) {
      t = t.parentElement;
      if (t.getAttribute('role') === 'button' || t.hasAttribute('tabindex')) break;
    }
    t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'clicked';
  }, label);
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

  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(1800);

  const evidence = { prefBefore: null, before: null, light: null, dark: null, reload: null, prefAfter: null };
  const before = await themeSnapshot(page);
  evidence.before = before;

  // 1. Switch to light (proves surfaces consume tokens at all)
  const l1 = await selectTheme(page, 'Açık');
  await page.waitForTimeout(2000);
  evidence.light = await themeSnapshot(page);
  evidence.lightSwitch = l1;

  // 2. Switch to Koyu (dark) — the wave-required state
  const l2 = await selectTheme(page, 'Koyu');
  await page.waitForTimeout(2000);
  evidence.dark = await themeSnapshot(page);
  evidence.darkSwitch = l2;

  // 3. Reload persistence
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  await page.waitForTimeout(2200);
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 120000 }).catch(() => undefined);
  await bootGate(page);
  await page.waitForTimeout(1800);
  evidence.reload = await themeSnapshot(page);

  evidence.lightChanges = JSON.stringify(evidence.before.surfaces) !== JSON.stringify(evidence.light.surfaces);
  evidence.darkChangesFromLight = JSON.stringify(evidence.light.surfaces) !== JSON.stringify(evidence.dark.surfaces);
  evidence.persistedSameAsDark = JSON.stringify(evidence.reload.surfaces) === JSON.stringify(evidence.dark.surfaces);
  evidence.darkCanvasMatchesToken = (evidence.dark.surfaces || []).some((s) => s.bg === 'rgb(11, 15, 23)');
  evidence.lightCanvasMatchesToken = (evidence.light.surfaces || []).some((s) => s.bg === 'rgb(246, 248, 251)');
  fs.writeFileSync(path.join(OUT, 'v12w05-darkmode-proof.json'), JSON.stringify(evidence, null, 2));
  console.log('DARKMODE-PROOF', JSON.stringify({
    prefBefore: before.pref, prefAfter: evidence.reload.pref,
    lightSwitch: l1, darkSwitch: l2,
    lightChanges: evidence.lightChanges, darkChangesFromLight: evidence.darkChangesFromLight,
    persistedSameAsDark: evidence.persistedSameAsDark,
    darkCanvasMatchesToken: evidence.darkCanvasMatchesToken, lightCanvasMatchesToken: evidence.lightCanvasMatchesToken,
    beforeSurfaces: evidence.before.surfaces.slice(0, 3),
    lightSurfaces: evidence.light.surfaces.slice(0, 3),
    darkSurfaces: evidence.dark.surfaces.slice(0, 3),
    reloadSurfaces: evidence.reload.surfaces.slice(0, 3),
  }));
  await ctx.close();
  await browser.close();
  return evidence;
}

async function coursePreviewRerun() {
  // Get a real published course id from the authenticated home (read-only)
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
  await page.waitForTimeout(1500);
  const courseId = await page.evaluate(() => {
    const el = document.querySelector('[data-testid^="home-course-"]:not([data-testid*="cover"]):not([data-testid*="like"])');
    return el ? el.getAttribute('data-testid').replace('home-course-', '') : null;
  });
  console.log('REAL-COURSE-ID:', courseId);
  await ctx.close();
  await browser.close();
  if (!courseId) return { courseId: null, results: [] };

  const results = [];
  for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1112 }]) {
    const fx = await firefox.launch({ headless: true });
    const fctx = await fx.newContext({ viewport });
    const fpage = await fctx.newPage();
    fpage.setDefaultNavigationTimeout(120000);
    const errors = [];
    fpage.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    fpage.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));
    await fpage.goto(`${WEB}/course-preview/${courseId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await bootGate(fpage);
    await fpage.waitForTimeout(2200);
    const overflow = await fpage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const textLen = await fpage.evaluate(() => document.body.innerText.trim().length);
    await fpage.keyboard.press('Tab');
    await fpage.waitForTimeout(250);
    const tabFocus = await fpage.evaluate(() => document.activeElement ? document.activeElement.tagName : null);
    const pass = errors.length === 0 && overflow === 0 && textLen >= 80;
    results.push({ viewport: viewport.width, textLen, overflow, tabFocus, consoleErrors: errors.slice(0, 2), pass });
    console.log(`${pass ? 'PASS' : 'FAIL'} firefox:course-preview/${courseId}@${viewport.width} textLen=${textLen} ov=${overflow} tab=${tabFocus} errs=${errors.length}`);
    await fctx.close();
    await fx.close();
  }
  return { courseId, results };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dark = await darkModeProof();
  const preview = await coursePreviewRerun();
  fs.writeFileSync(path.join(OUT, 'v12w05-gap-closure-2.json'), JSON.stringify({ dark, preview }, null, 2));
  console.log('SUMMARY darkChanged=' + (dark.lightChanges && dark.darkChangesFromLight) + ' persisted=' + dark.persistedSameAsDark + ' preview=' + JSON.stringify(preview.results.map((r) => r.pass)));
}
main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
