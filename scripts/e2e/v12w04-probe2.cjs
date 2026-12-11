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
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  await login(page, env.BEUN_QA_STUDENT_EMAIL, env.BEUN_QA_STUDENT_PASSWORD);

  // Search tab
  await page.goto(`${WEB}/search`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1500);
  const hasInput = await page.locator('input').count();
  if (hasInput) {
    await page.locator('input').first().fill('siber');
    await page.waitForTimeout(1500);
  }
  const searchState = await page.evaluate(() => ({
    textLen: document.body.innerText.length,
    snippet: document.body.innerText.slice(0, 150).replace(/\n+/g, ' | '),
    courseRows: document.querySelectorAll('[data-testid^="search-result"], [data-testid^="home-course"]').length,
  }));
  console.log('SEARCH:', JSON.stringify(searchState));

  // Explore filter button interaction
  await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1500);
  const filterClicked = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="explore-filter-button"]');
    if (!b) return false;
    b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  });
  await page.waitForTimeout(900);
  const filterSheet = await page.evaluate(() => document.body.innerText.slice(0, 250).replace(/\n+/g, ' | '));
  console.log('EXPLORE-FILTER:', JSON.stringify({ filterClicked, filterSheet }));

  // Quiz cybersec m1 state
  await page.goto(`${WEB}/quiz/quiz-beun-cybersec-101-m1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1800);
  const quizState = await page.evaluate(() => {
    const q = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getAttribute('data-testid')).slice(0, 6);
    return {
      startBtn: !!document.querySelector('[data-testid="quiz-start-btn"]'),
      questionTids: q('[data-testid^="mc-question-"], [data-testid^="boolean-question-"], [data-testid^="fill-question-"]'),
      optionCount: document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]').length,
      introText: (document.querySelector('[data-testid="quiz-intro"]') || {}).innerText?.slice(0, 120) || null,
      body: document.body.innerText.slice(0, 200).replace(/\n+/g, ' | '),
    };
  });
  console.log('QUIZ-M1:', JSON.stringify(quizState));
  if (quizState.startBtn) {
    await page.evaluate(() => document.querySelector('[data-testid="quiz-start-btn"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => {
      const opts = [...document.querySelectorAll('[data-testid^="mc-option-"], [data-testid^="boolean-option-"]')];
      if (opts.length) opts[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return { options: opts.length, submit: !!document.querySelector('[data-testid="quiz-submit-btn"]') };
    });
    console.log('QUIZ-M1 after start:', JSON.stringify(after));
  }

  // Final + project detail correct testIDs
  for (const [id, route, tid] of [
    ['final', '/course/course-beun-cybersec-101', 'course-detail-screen'],
    ['final-screen', '/final/course-beun-cybersec-101', 'final-screen'],
    ['project-detail', '/projects/siber-guvenlige-giris-cihaz-guvenlik-kontrol-listesi', 'project-detail-screen'],
  ]) {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await bootGate(page);
    await page.waitForTimeout(1600);
    const found = (await page.locator(`[data-testid="${tid}"]`).count()) > 0;
    const textLen = await page.evaluate(() => document.body.innerText.trim().length);
    console.log(`VISIT ${id}: found=${found} textLen=${textLen}`);
  }

  // Learning path detail body check
  await page.goto(`${WEB}/learning-paths/siber-guvenlik-temelleri`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1600);
  const lp = await page.evaluate(() => ({ textLen: document.body.innerText.trim().length, snippet: document.body.innerText.slice(0, 120).replace(/\n+/g, ' | ') }));
  console.log('LEARNING-PATH-DETAIL:', JSON.stringify(lp));

  // Appearance theme control dump
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bootGate(page);
  await page.waitForTimeout(1500);
  const appearance = await page.evaluate(() => ({
    buttons: [...document.querySelectorAll('[role="button"], button')].map((b) => b.textContent.trim()).filter(Boolean).slice(0, 12),
    text: document.body.innerText.slice(0, 250).replace(/\n+/g, ' | '),
  }));
  console.log('APPEARANCE:', JSON.stringify(appearance));

  await ctx.close();
  await browser.close();
}
main().catch((err) => { console.error('FATAL', err); process.exitCode = 2; });
