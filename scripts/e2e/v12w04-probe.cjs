#!/usr/bin/env node
'use strict';
/** V12W04 follow-up probe: reading-width, revision-queue 404 URLs, axe targets, quiz flow, dark mode. */
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const ROOT = path.resolve(__dirname, '..', '..');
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
const fs = require('node:fs');
const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local'), ...process.env };
const axeSource = fs.readFileSync('C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/axe-core/axe.min.js', 'utf8');

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}
async function login(page, email, password, expectRe) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(800);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /giriş yap|sign in/i }).first().click();
  await page.waitForURL(expectRe, { timeout: 60000 });
  await bootGate(page);
  await page.waitForTimeout(1000);
}

async function main() {
  const browser = await chromium.launch({ headless: true });

  // A. reading-width measurement (tablet 900x1200, admin)
  let ctx = await browser.newContext({ viewport: { width: 900, height: 1200 } });
  let page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  const notFound = [];
  page.on('response', (res) => { if (res.status() >= 400) notFound.push(`${res.status()} ${res.url().slice(0, 160)}`); });
  await login(page, env.BEUN_QA_ADMIN_EMAIL, env.BEUN_QA_ADMIN_PASSWORD, /\/(studio|home)/);

  for (const [id, route, screenId] of [
    ['instructors', '/studio/instructors', 'instructor-directory-screen'],
    ['manage', '/studio/manage', 'studio-manage-screen'],
  ]) {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await bootGate(page);
    await page.waitForTimeout(1600);
    const measured = await page.evaluate((sid) => {
      const root = document.querySelector(`[data-testid="${sid}"]`);
      if (!root) return { found: false };
      const capped = [];
      for (const el of [root, ...root.querySelectorAll('*')]) {
        const mw = getComputedStyle(el).maxWidth;
        if (mw === '720px') {
          const r = el.getBoundingClientRect();
          capped.push({ tag: el.tagName, width: Math.round(r.width), left: Math.round(r.left), right: Math.round(window.innerWidth - r.right) });
        }
      }
      return { found: true, capped: capped.slice(0, 2), vw: window.innerWidth };
    }, screenId);
    console.log(`READING-WIDTH ${id}:`, JSON.stringify(measured));
  }

  // B. revision queue 404s + queue content
  await page.goto(`${WEB}/studio/revision-reviews`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(2500);
  notFound.length = 0;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.waitForTimeout(2500);
  const queueText = await page.evaluate(() => {
    const s = document.querySelector('[data-testid="studio-revision-review-queue"]');
    return s ? s.innerText.slice(0, 300) : '(screen missing)';
  });
  console.log('REVISION-QUEUE text:', JSON.stringify(queueText));
  console.log('REVISION-QUEUE >=400 responses:', JSON.stringify(notFound.slice(0, 8)));

  // C. axe targets on quiz-history (student)
  const sCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const sPage = await sCtx.newPage();
  sPage.setDefaultNavigationTimeout(90000);
  await login(sPage, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD, /\/home/);
  await sPage.goto(`${WEB}/quiz-history`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(sPage);
  await sPage.waitForTimeout(2000);
  const axeResult = await sPage.evaluate(async (src) => {
    eval(src);
    const r = await window.axe.run(window.document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return r.violations.map((v) => ({
      id: v.id, impact: v.impact,
      nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target, html: (n.html || '').slice(0, 220) })),
    }));
  }, axeSource);
  console.log('AXE quiz-history:', JSON.stringify(axeResult, null, 1));

  // D. quiz flow on a fresh quiz (linux m5)
  await sPage.goto(`${WEB}/quiz/quiz-beun-linux-101-m5`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(sPage);
  await sPage.waitForTimeout(1800);
  const introState = await sPage.evaluate(() => {
    const t = (id) => { const el = document.querySelector(`[data-testid="${id}"]`); return el ? el.innerText.slice(0, 80) : null; };
    return {
      intro: t('quiz-intro'), start: t('quiz-start-btn'),
      bodySnippet: document.body.innerText.slice(0, 200),
      questionPresent: !!document.querySelector('[data-testid^="mc-question-"], [data-testid^="boolean-question-"], [data-testid^="fill-question-"]'),
      options: document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').length,
    };
  });
  console.log('QUIZ intro state:', JSON.stringify(introState));
  if (introState.start) {
    const clicked = await sPage.evaluate(() => {
      const b = document.querySelector('[data-testid="quiz-start-btn"]');
      if (!b) return false;
      b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    });
    await sPage.waitForTimeout(1800);
    const q2 = await sPage.evaluate(() => ({
      options: document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').length,
      question: !!document.querySelector('[data-testid^="mc-question-"], [data-testid^="boolean-question-"], [data-testid^="fill-question-"]'),
    }));
    console.log('QUIZ after start:', JSON.stringify({ clicked, ...q2 }));
  }

  // E. home testIDs + explore inputs
  await sPage.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(sPage);
  await sPage.waitForTimeout(1500);
  const homeIds = await sPage.evaluate(() => [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).slice(0, 25));
  console.log('HOME testids:', JSON.stringify(homeIds));
  await sPage.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(sPage);
  await sPage.waitForTimeout(1500);
  const exploreInputs = await sPage.evaluate(() => ({
    inputs: [...document.querySelectorAll('input')].map((i) => ({ type: i.type, placeholder: i.placeholder })),
    testids: [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).filter((t) => /search|filter/.test(t)),
  }));
  console.log('EXPLORE inputs:', JSON.stringify(exploreInputs));

  // F. dark mode via settings/appearance
  await sPage.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(sPage);
  await sPage.waitForTimeout(1500);
  const themeControls = await sPage.evaluate(() => [...document.querySelectorAll('[role="button"], button')].map((b) => b.textContent.trim()).filter((t) => /koyu|açık|dark|light|sistem/i.test(t)).slice(0, 6));
  console.log('THEME controls:', JSON.stringify(themeControls));
  const before = await sPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkClicked = await sPage.evaluate(() => {
    const btn = [...document.querySelectorAll('[role="button"], button')].find((b) => /koyu/i.test(b.textContent));
    if (!btn) return false;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  });
  await sPage.waitForTimeout(1500);
  const after = await sPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
  console.log('DARK-MODE:', JSON.stringify({ darkClicked, before, after }));

  await sCtx.close();
  await ctx.close();
  await browser.close();
}

main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
