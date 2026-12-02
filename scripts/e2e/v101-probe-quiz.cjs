#!/usr/bin/env node
'use strict';
/**
 * Quiz first-attempt diagnostics for V10.1.
 * Registers a fresh student, enrolls, then replays the M1 wrong-answer spec with
 * per-action logging so the exact selector that never becomes actionable is known.
 * Diagnostic only: product assertions are not weakened and real timeouts stay in the flow.
 *
 * Run: PW_PATH=<playwright> node scripts/e2e/v101-probe-quiz.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'v10.1', 'probe-quiz');
const STAMP = Date.now();
const STUDENT = { email: `probe.${STAMP}@example.test`, password: 'ProbeLocal!2026', name: 'Probe Ogrenci' };
const COURSE = 'course-beun-python-101';
const ACTION_TIMEOUT = 8000;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT);
  page.setDefaultNavigationTimeout(120000);
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

  const waitBoot = () => page.waitForFunction(
    () => !document.querySelector('[data-testid="brand-intro"]'), null, { timeout: 20000 },
  );
  const goto = async (route) => {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
    await waitBoot();
  };

  const register = async () => {
    await goto('/register');
    await page.getByLabel('E-posta', { exact: true }).first().fill(STUDENT.email);
    await page.getByLabel('Ad Soyad', { exact: true }).first().fill(STUDENT.name);
    await page.getByLabel('Parola', { exact: true }).first().fill(STUDENT.password);
    await page.getByLabel('Parola tekrarı', { exact: true }).first().fill(STUDENT.password);
    await page.getByText('Kullanım koşullarını ve gizlilik politikasını kabul ediyorum').click();
    await page.getByText('Kayıt Ol', { exact: true }).click();
    await page.waitForFunction(
      () => document.body.innerText.includes('Devam Et') || document.body.innerText.includes('Kategoriler'),
      null, { timeout: 30000 },
    );
    if (await page.getByText('Devam Et', { exact: true }).count()) {
      await page.getByText('Devam Et', { exact: true }).first().click();
      await page.waitForTimeout(800);
    }
  };

  const enroll = async () => {
    await goto(`/course/${COURSE}`);
    await page.getByTestId('course-primary-cta').click();
    await page.waitForFunction(
      () => /Devam|Kaldığın|Müfredat|Ders/i.test(document.body.innerText), null, { timeout: 30000 },
    );
  };

  const logState = async (label) => {
    const info = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[data-testid]'))
        .map((el) => el.getAttribute('data-testid'))
        .filter((id) => /single-option|boolean-option|multi-option|fill-blank|image-a11y|ordering|matching|quiz-/.test(id));
      const covered = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return {
        path: location.pathname + location.search,
        body: document.body.innerText.slice(0, 200).replace(/\n/g, ' | '),
        ids,
        centerTag: covered ? `${covered.tagName}[${covered.getAttribute('data-testid') || ''}]` : null,
      };
    });
    console.log(`STATE ${label}: ${JSON.stringify(info)}`);
  };

  const click = async (label, locator) => {
    const count = await locator.count();
    console.log(`TRY ${label} count=${count}`);
    if (!count) { await logState(label); throw new Error(`${label}: element missing`); }
    await locator.first().click({ force: true });
    console.log(`OK ${label}`);
  };

  try {
    await register();
    await enroll();

    await goto('/quiz/quiz-beun-python-m1?courseId=' + COURSE);
    await page.waitForFunction(
      () => document.querySelector('[data-testid="quiz-start-btn"]') ||
        document.querySelector('[data-testid="quiz-retake-btn"]') ||
        document.querySelector('[data-testid="quiz-intro"]'),
      null, { timeout: 30000 },
    );
    await logState('intro');
    await click('start', page.getByTestId('quiz-start-btn'));
    await page.waitForFunction(() => document.querySelector('[data-testid="quiz-screen"]'), null, { timeout: 20000 });
    await page.waitForTimeout(600);
    await logState('after-start');

    await click('q1-single', page.getByTestId('single-option-ao-beun-python-m1-q1-2'));
    await logState('after-q1');

    await click('next->q2', page.getByTestId('quiz-next-btn'));
    await page.waitForTimeout(300);
    await logState('at-q2');

    await click('q2-boolean', page.getByTestId('boolean-option-ao-beun-python-m1-q2-1'));
    await click('next->q3', page.getByTestId('quiz-next-btn'));
    await page.waitForTimeout(300);
    await logState('at-q3');

    const confirm = page.locator('[data-testid^="ordering-confirm-"]');
    if (await confirm.count()) await click('q3-ordering-confirm', confirm);
    else await click('q3-ordering-move', page.locator('[data-testid^="ordering-move-down-"]'));
    await logState('after-q3');

    await click('next->q4', page.getByTestId('quiz-next-btn'));
    await page.waitForTimeout(300);
    await logState('at-q4');

    await click('q4-image', page.getByTestId('image-a11y-region-reg-interpreter'));
    await click('submit', page.getByTestId('quiz-submit-btn'));
    await page.getByTestId('quiz-result-verified').waitFor({ timeout: 30000 });
    console.log('RESULT reached');
    await page.screenshot({ path: path.join(OUT, 'result.png'), fullPage: false });
  } catch (error) {
    console.log(`PROBE_FAIL ${error.message}`);
    await page.screenshot({ path: path.join(OUT, `fail-${Date.now()}.png`), fullPage: false }).catch(() => {});
  } finally {
    console.log(`CONSOLE_ERRORS=${consoleErrors.length}`);
    for (const line of consoleErrors.slice(0, 5)) console.log(`  console.error: ${line.slice(0, 300)}`);
    await browser.close();
  }
})();
