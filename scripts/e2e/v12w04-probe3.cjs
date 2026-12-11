#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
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
const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local'), ...process.env };

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 2500 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}
async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(800);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /giriş yap|sign in/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await bootGate(page);
  await page.waitForTimeout(1000);
}

async function main() {
  // Read-only hosted catalog lookup for a real published quiz id
  const url = env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/, '');
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const res = await fetch(`${url}/rest/v1/quizzes?select=id,lesson_id,is_published&order=id&limit=20`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  const quizzes = await res.json();
  const published = (Array.isArray(quizzes) ? quizzes : []).filter((q) => q.is_published);
  console.log('QUIZZES-PUBLISHED:', JSON.stringify(published.slice(0, 6)));
  if (!published.length) { console.log('NO-PUBLISHED-QUIZ'); return; }
  const quizId = published[0].id;
  const practicePath = `/quiz/${quizId}/practice`;

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  await login(page, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD);

  // Quiz flow: start, answer, submit
  await page.goto(`${WEB}/quiz/${quizId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1800);
  const st0 = await page.evaluate(() => ({
    start: !!document.querySelector('[data-testid="quiz-start-btn"]'),
    options: document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').length,
  }));
  console.log('QUIZ initial:', JSON.stringify(st0));
  let submitted = false;
  if (st0.start) {
    await page.evaluate(() => document.querySelector('[data-testid="quiz-start-btn"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.waitForTimeout(1800);
    for (let step = 0; step < 10; step++) {
      const state = await page.evaluate(() => {
        const opts = [...document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]')];
        if (opts.length) opts[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return {
          answered: opts.length > 0,
          next: (() => { const b = document.querySelector('[data-testid="quiz-next-btn"]'); return b ? !b.disabled : false; })(),
          submit: (() => { const b = document.querySelector('[data-testid="quiz-submit-btn"]'); return b ? !b.disabled : false; })(),
        };
      });
      await page.waitForTimeout(400);
      if (state.submit) {
        await page.evaluate(() => document.querySelector('[data-testid="quiz-submit-btn"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
        await page.waitForTimeout(2500);
        const resultText = await page.evaluate(() => document.body.innerText.slice(0, 180).replace(/\n+/g, ' | '));
        console.log('QUIZ SUBMITTED result:', JSON.stringify(resultText));
        submitted = true;
        break;
      }
      if (!state.next) break;
      await page.evaluate(() => document.querySelector('[data-testid="quiz-next-btn"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await page.waitForTimeout(600);
    }
  }
  console.log('QUIZ-FLOW:', JSON.stringify({ submitted }));

  // Wrong-answer practice on the same quiz
  await page.goto(`${WEB}${practicePath}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1800);
  const practice = await page.evaluate(() => {
    const opts = [...document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]')];
    if (opts.length) opts[opts.length - 1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return {
      screen: !!document.querySelector('[data-testid="quiz-practice-screen"]'),
      options: opts.length,
      submit: !!document.querySelector('[data-testid="quiz-practice-submit"]'),
    };
  });
  await page.waitForTimeout(600);
  const practiceAfter = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="quiz-practice-submit"]');
    if (b && !b.disabled) { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); return 'clicked'; }
    return b ? 'disabled' : 'missing';
  });
  await page.waitForTimeout(1500);
  const practiceText = await page.evaluate(() => document.body.innerText.slice(0, 160).replace(/\n+/g, ' | '));
  console.log('PRACTICE:', JSON.stringify({ ...practice, submitAction: practiceAfter, practiceText }));

  // Dark mode via appearance segmented control
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkClick = await page.evaluate(() => {
    const els = [...document.querySelectorAll('div[role], div, span, p')];
    const target = els.find((e) => e.textContent.trim() === 'Koyu' && e.children.length === 0);
    if (!target) return false;
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  });
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  console.log('DARK-MODE:', JSON.stringify({ darkClick, before, after }));
  // restore light
  await page.evaluate(() => {
    const els = [...document.querySelectorAll('div[role], div, span, p')];
    const target = els.find((e) => e.textContent.trim() === 'Açık' && e.children.length === 0);
    if (target) target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(800);

  await ctx.close();
  await browser.close();
}
main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
