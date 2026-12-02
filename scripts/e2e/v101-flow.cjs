#!/usr/bin/env node
'use strict';
/**
 * V10.1 acceptance flow (Expo Web + real local authority).
 * Drives the real UI for student and admin journeys, then verifies state through
 * the same-origin API (not toast text). No timeouts are raised to hide defects.
 *
 * Run: PW_PATH=<path to playwright> QA_WEB_ORIGIN=http://localhost:18081 node scripts/e2e/v101-flow.cjs
 * Screenshots land in QA_OUT (default: artifacts/v10.1/v101-run).
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'v10.1', 'v101-run');
const STAMP = Date.now();
const STUDENT = { email: `v101.student.${STAMP}@example.test`, password: 'V101Local!2026', name: 'V101 Ogrenci' };
const ADMIN = { email: process.env.BEUN_LOCAL_ADMIN_EMAIL || 'admin@beun.test', password: process.env.BEUN_LOCAL_ADMIN_PASSWORD || 'AdminLocal!2026' };
const COURSE = 'course-beun-python-101';
const RESULTS = [];

function log(line) { console.log(line); }

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

  const step = async (name, fn) => {
    try {
      await fn();
      RESULTS.push([name, 'PASS', '']);
      log(`PASS ${name}`);
    } catch (error) {
      const message = String(error && error.message ? error.message : error).split('\n')[0];
      RESULTS.push([name, 'FAIL', message]);
      log(`FAIL ${name}: ${message}`);
      await page.screenshot({ path: path.join(OUT, `fail-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
    }
  };

  const waitForBoot = async () => {
    await page.waitForFunction(() => !document.querySelector('[data-testid="brand-intro"]'), null, { timeout: 20000 });
  };
  const goto = async (route) => {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
    await waitForBoot();
  };
  const bodyText = () => page.evaluate(() => document.body.innerText);

  const api = async (method, route, data) => {
    const headers = { Origin: WEB, 'Sec-Fetch-Site': 'same-origin' };
    const options = { method, headers };
    if (data !== undefined) { headers['Content-Type'] = 'application/json'; options.data = data; }
    const response = await context.request.fetch(`${WEB}${route}`, options);
    let json = null;
    try { json = await response.json(); } catch { json = null; }
    return { status: response.status(), json };
  };
  const assertStatus = (response, expected, label) => {
    if (response.status !== expected) throw new Error(`${label}: expected ${expected}, got ${response.status} ${JSON.stringify(response.json)}`);
  };

  const login = async (credentials) => {
    await goto('/login');
    await page.getByLabel('E-posta', { exact: true }).first().fill(credentials.email);
    await page.getByLabel('Parola', { exact: true }).first().fill(credentials.password);
    await page.getByText('Giriş Yap', { exact: true }).click();
    await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
  };

  /** Answers the current dynamic question with a plausible/known value. */
  const answerGeneric = async (pageRef) => {
    const first = async (selector, action) => {
      const locator = pageRef.locator(selector).first();
      if (await locator.count()) { await action(locator); return true; }
      return false;
    };
    if (await first('[data-testid^="single-option-"]', (l) => l.click({ force: true }))) return 'single';
    if (await first('[data-testid^="boolean-option-"]', (l) => l.click({ force: true }))) return 'boolean';
    if (await first('[data-testid^="multi-option-"]', (l) => l.click({ force: true }))) return 'multiple';
    if (await first('[data-testid="fill-blank-input"]', (l) => l.fill('cevap'))) return 'fill';
    if (await first('[data-testid^="image-a11y-region-"]', (l) => l.click({ force: true }))) return 'image';
    if (await first('[data-testid^="ordering-confirm-"]', (l) => l.click({ force: true }))) return 'ordering-confirm';
    if (await first('[data-testid^="ordering-move-down-"]', (l) => l.click({ force: true }))) return 'ordering-move';
    if (await first('[data-testid^="matching-prompt-"]', (l) => l.click({ force: true }))) {
      await pageRef.locator('[data-testid^="matching-target-"]').first().click({ force: true });
      return 'matching';
    }
    throw new Error('unknown question type');
  };

  const takeQuiz = async (quizId, spec, options = {}) => {
    await goto(`/quiz/${quizId}?courseId=${COURSE}`);
    // The quiz screen restores the draft asynchronously: wait for a real entry surface
    // (intro, retake, or an already verified receipt) before deciding what to press.
    await page.waitForFunction(
      () => document.querySelector('[data-testid="quiz-start-btn"]') ||
        document.querySelector('[data-testid="quiz-retake-btn"]') ||
        document.querySelector('[data-testid="quiz-result-verified"]') ||
        document.querySelector('[data-testid="quiz-intro"]'),
      null, { timeout: 30000 },
    );
    if (await page.getByTestId('quiz-retake-btn').count()) {
      await page.getByTestId('quiz-retake-btn').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="quiz-screen"]'), null, { timeout: 20000 });
    } else {
      const start = page.getByTestId('quiz-start-btn');
      await start.waitFor({ timeout: 20000 });
      await start.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="quiz-screen"]'), null, { timeout: 20000 });
    }
    for (let index = 0; index < spec.length; index += 1) {
      const entry = spec[index];
      if (entry.type === 'single') await page.getByTestId(entry.pick).click({ force: true });
      else if (entry.type === 'boolean') await page.getByTestId(entry.pick).click({ force: true });
      else if (entry.type === 'multiple') { for (const pick of entry.picks) await page.getByTestId(pick).click({ force: true }); }
      else if (entry.type === 'fill') await page.getByTestId('fill-blank-input').fill(entry.text);
      else if (entry.type === 'image') await page.getByTestId(entry.pick).click({ force: true });
      else if (entry.type === 'ordering') {
        const confirm = page.locator('[data-testid^="ordering-confirm-"]').first();
        if (await confirm.count()) await confirm.click({ force: true });
        else await page.locator('[data-testid^="ordering-move-down-"]').first().click({ force: true });
      } else if (entry.type === 'matching') {
        for (const pair of entry.pairs) {
          await page.getByTestId(`matching-prompt-${pair.prompt}`).click({ force: true });
          await page.getByTestId(`matching-target-${pair.target}`).click({ force: true });
        }
      }
      if (index < spec.length - 1) await page.getByTestId('quiz-next-btn').click();
    }
    await page.getByTestId('quiz-submit-btn').waitFor({ state: 'visible' });
    await page.getByTestId('quiz-submit-btn').click();
    await page.getByTestId('quiz-result-verified').waitFor({ timeout: 30000 });
    const text = await bodyText();
    if (options.expectPercent) {
      const pattern = new RegExp(`%${options.expectPercent}`);
      if (!pattern.test(text)) throw new Error(`expected ${options.expectPercent}% result`);
    }
  };

  // ---------- student journey ----------
  await step('student-register', async () => {
    await goto('/register');
    await page.getByLabel('E-posta', { exact: true }).first().fill(STUDENT.email);
    await page.getByLabel('Ad Soyad', { exact: true }).first().fill(STUDENT.name);
    await page.getByLabel('Parola', { exact: true }).first().fill(STUDENT.password);
    await page.getByLabel('Parola tekrarı', { exact: true }).first().fill(STUDENT.password);
    await page.getByText('Kullanım koşullarını ve gizlilik politikasını kabul ediyorum').click();
    await page.getByText('Kayıt Ol', { exact: true }).click();
    await page.waitForFunction(
      () => document.body.innerText.includes('Devam Et') || document.body.innerText.includes('Kategoriler') || document.body.innerText.includes('Merhaba'),
      null, { timeout: 30000 },
    );
    if (await page.getByText('Devam Et', { exact: true }).count()) {
      await page.getByText('Devam Et', { exact: true }).first().click();
      await page.waitForTimeout(800);
    }
    const session = await api('GET', '/api/auth/session');
    assertStatus(session, 200, 'session');
    if (!session.json || session.json.data?.session?.user?.email !== STUDENT.email) throw new Error('registered session mismatch');
  });

  await step('student-logout', async () => {
    await goto('/profile');
    await page.getByText('Çıkış Yap', { exact: true }).click();
    await page.waitForFunction(() => window.location.pathname.startsWith('/login'), null, { timeout: 20000 });
    const session = await api('GET', '/api/auth/session');
    assertStatus(session, 200, 'session after logout');
    if (session.json?.data !== null) throw new Error('session still present after logout');
  });

  await step('student-login-persistence', async () => {
    await login(STUDENT);
    const session = await api('GET', '/api/auth/session');
    assertStatus(session, 200, 'session after login');
    if (session.json?.data?.session?.user?.email !== STUDENT.email) throw new Error('login session mismatch');
  });

  await step('student-enroll', async () => {
    await goto(`/course/${COURSE}`);
    await page.getByTestId('course-primary-cta').click();
    await page.waitForFunction(
      () => /Devam|Kaldığın|Müfredat|Ders/i.test(document.body.innerText),
      null, { timeout: 30000 },
    );
    const enrollments = await api('GET', '/api/me/enrollments');
    assertStatus(enrollments, 200, 'enrollments');
    if (!(enrollments.json?.data?.items ?? []).some((item) => (item.enrollment?.courseId ?? item.course?.id) === COURSE)) throw new Error('enrollment not persisted');
  });

  const completeLesson = async (lessonId) => {
    await goto(`/lesson/${lessonId}?courseId=${COURSE}`);
    const button = page.getByTestId('local-lesson-complete');
    await button.waitFor({ timeout: 30000 });
    if (await button.isDisabled()) throw new Error(`completion button disabled for ${lessonId}`);
    await button.click();
    await page.waitForFunction(() => document.body.innerText.includes('Ders tamamlandı'), null, { timeout: 20000 });
    const progress = await api('GET', `/api/courses/${COURSE}/progress`);
    assertStatus(progress, 200, 'progress');
    const item = (progress.json?.data?.items ?? []).find((entry) => entry.lessonId === lessonId);
    if (!item || item.completed !== true) throw new Error(`progress not persisted for ${lessonId}`);
  };

  await step('lesson-complete-written-1', () => completeLesson('lesson-beun-python-m1-l1'));
  await step('lesson-complete-written-2', () => completeLesson('lesson-beun-python-m2-l1'));
  await step('lesson-complete-written-3', () => completeLesson('lesson-beun-python-m3-l1'));

  const M1_SPEC_WRONG = [
    { type: 'single', pick: 'single-option-ao-beun-python-m1-q1-2' },
    { type: 'boolean', pick: 'boolean-option-ao-beun-python-m1-q2-1' },
    { type: 'ordering' },
    { type: 'image', pick: 'image-a11y-region-reg-interpreter' },
  ];
  const M1_SPEC_CORRECT = [
    { type: 'single', pick: 'single-option-ao-beun-python-m1-q1-1' },
    { type: 'boolean', pick: 'boolean-option-ao-beun-python-m1-q2-1' },
    { type: 'ordering' },
    { type: 'image', pick: 'image-a11y-region-reg-interpreter' },
  ];
  const M2_SPEC = [
    { type: 'single', pick: 'single-option-ao-beun-python-m2-q1-1' },
    { type: 'multiple', picks: ['multi-option-ao-beun-python-m2-q2-1', 'multi-option-ao-beun-python-m2-q2-2'] },
    { type: 'fill', text: 'elif' },
    { type: 'boolean', pick: 'boolean-option-ao-beun-python-m2-q4-1' },
  ];
  const M3_SPEC = [
    { type: 'single', pick: 'single-option-ao-beun-python-m3-q1-1' },
    { type: 'multiple', picks: ['multi-option-ao-beun-python-m3-q2-1', 'multi-option-ao-beun-python-m3-q2-2'] },
    {
      type: 'matching',
      pairs: [
        { prompt: 'ao-beun-python-m3-q3-1', target: 'Anahtar-değer eşleştirmesi' },
        { prompt: 'ao-beun-python-m3-q3-2', target: 'Sıralı ve değiştirilebilir liste' },
        { prompt: 'ao-beun-python-m3-q3-3', target: 'Benzersiz öğeler kümesi' },
      ],
    },
    { type: 'fill', text: 'return' },
  ];

  await step('quiz-m1-attempt1-wrong', async () => {
    await takeQuiz('quiz-beun-python-m1', M1_SPEC_WRONG);
    const text = await bodyText();
    if (!/Yanlış|Doğru/.test(text)) throw new Error('result outcomes missing');
  });

  await step('practice-wrong-answers', async () => {
    const practiceButton = page.getByTestId('quiz-practice-wrong-btn');
    if (!(await practiceButton.count())) throw new Error('practice entry missing after wrong answers');
    await practiceButton.click();
    await page.getByTestId('quiz-practice-screen').waitFor({ timeout: 20000 });
    const submit = page.getByTestId('quiz-practice-submit');
    for (let guard = 0; guard < 8; guard += 1) {
      if (!(await submit.count())) break;
      if (await submit.isEnabled()) break;
      await answerGeneric(page);
      const next = page.getByText('Sonraki', { exact: true }).first();
      if (await next.count()) await next.click(); else break;
      await page.waitForTimeout(150);
    }
    if (!(await submit.isEnabled())) throw new Error('practice submit still disabled after answering all questions');
    await submit.click();
    await page.getByTestId('quiz-practice-result').waitFor({ timeout: 20000 });
    const text = await bodyText();
    if (!/%/.test(text)) throw new Error('practice result percent missing');
  });

  await step('quiz-m1-attempt2-correct', async () => {
    await takeQuiz('quiz-beun-python-m1', M1_SPEC_CORRECT);
    const text = await bodyText();
    if (!/%\d+/.test(text)) throw new Error('retake result percent missing');
  });

  await step('quiz-m2-pass', async () => {
    await takeQuiz('quiz-beun-python-m2', M2_SPEC, { expectPercent: 100 });
  });

  await step('quiz-m3-pass', async () => {
    await takeQuiz('quiz-beun-python-m3', M3_SPEC, { expectPercent: 100 });
  });

  await step('quiz-history', async () => {
    await goto('/quiz-history');
    await page.locator('[data-testid^="quiz-history-item-"]').first().waitFor({ timeout: 20000 });
    const history = await api('GET', '/api/me/quiz-attempts');
    assertStatus(history, 200, 'quiz history');
    const count = (history.json?.data?.items ?? []).length;
    if (count < 3) throw new Error(`expected >=3 graded attempts, got ${count}`);
  });

  await step('mini-project-complete', async () => {
    await goto(`/course/${COURSE}/projects`);
    await page.locator('[data-testid^="project-card-"]').first().click();
    await page.getByTestId('project-detail-screen').waitFor({ timeout: 20000 });
    const checks = page.locator('[data-testid^="project-check-"]');
    const count = await checks.count();
    if (count === 0) throw new Error('no checklist items');
    for (let index = 0; index < count; index += 1) await checks.nth(index).click();
    await page.getByTestId('project-complete').click();
    await page.waitForFunction(() => /Tamamlandı|%100/.test(document.body.innerText), null, { timeout: 20000 });
  });

  // ---------- admin final setup + smoke ----------
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const adminPage = await adminContext.newPage();
  adminPage.setDefaultTimeout(30000);
  const adminApi = async (method, route, data) => {
    const headers = { Origin: WEB, 'Sec-Fetch-Site': 'same-origin' };
    const options = { method, headers };
    if (data !== undefined) { headers['Content-Type'] = 'application/json'; options.data = data; }
    const response = await adminContext.request.fetch(`${WEB}${route}`, options);
    let json = null;
    try { json = await response.json(); } catch { json = null; }
    return { status: response.status(), json };
  };

  await step('admin-login-studio-smoke', async () => {
    await adminPage.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
    await adminPage.waitForFunction(() => !document.querySelector('[data-testid="brand-intro"]'), null, { timeout: 20000 });
    await adminPage.getByLabel('E-posta', { exact: true }).first().fill(ADMIN.email);
    await adminPage.getByLabel('Parola', { exact: true }).first().fill(ADMIN.password);
    await adminPage.getByText('Giriş Yap', { exact: true }).click();
    await adminPage.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await adminPage.waitForFunction(() => !document.querySelector('[data-testid="brand-intro"]'), null, { timeout: 20000 });
    await adminPage.getByTestId('studio-screen').waitFor({ timeout: 30000 });
    await adminPage.screenshot({ path: path.join(OUT, 'admin-studio.png') });
  });

  await step('admin-publish-final-policy', async () => {
    const saved = await adminApi('POST', '/api/admin/studio', {
      action: 'saveFinal',
      courseId: COURSE,
      title: 'Python Final Değerlendirmesi',
      description: 'Kurs genelinde temel Python bilgisini ölçer.',
      passPercent: 70,
      questions: [
        { type: 'single', prompt: 'Bir Python fonksiyonunda return yoksa çağrı ne döndürür?', options: ['None', '0', 'False', 'Hata'], correctIndexes: [0], explanation: 'Return yoksa None döner.' },
        { type: 'boolean', prompt: 'Python girintileme (indentation) sözdiziminin parçasıdır.', correctIndexes: [0], explanation: 'Girinti blok yapısını belirler.' },
      ],
    });
    assertStatus(saved, 200, 'saveFinal');
    const finalId = saved.json.data.finalId;
    const published = await adminApi('POST', '/api/admin/studio', { action: 'setFinalPublished', finalId, published: true });
    assertStatus(published, 200, 'publish final');
    const policy = await adminApi('POST', '/api/admin/studio', { action: 'updateCoursePolicy', courseId: COURSE, requiresFinal: true, requiresProjects: false, minQuizPercent: 70 });
    assertStatus(policy, 200, 'course policy');
  });

  await step('student-denied-on-admin-api-and-ui', async () => {
    const denied = await api('POST', '/api/admin/studio', { action: 'listCourseFinals' });
    if (denied.status !== 403) throw new Error(`expected 403 for student admin call, got ${denied.status}`);
    await goto('/studio');
    await page.getByTestId('studio-forbidden-screen').waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(OUT, 'student-studio-denied.png') });
  });

  await step('student-final-pass', async () => {
    await goto(`/final/${COURSE}`);
    await page.getByTestId('final-start-card').waitFor({ timeout: 20000 });
    await page.getByTestId('final-start-btn').click();
    for (let guard = 0; guard < 8; guard += 1) {
      const submit = page.getByTestId('final-submit-btn');
      if (await submit.count()) {
        if (await submit.isEnabled()) break;
        await answerGeneric(page);
        break;
      }
      await answerGeneric(page);
      await page.getByTestId('final-next-btn').click();
      await page.waitForTimeout(150);
    }
    // answer remaining questions until submit is enabled
    for (let guard = 0; guard < 8; guard += 1) {
      const submit = page.getByTestId('final-submit-btn');
      if (!(await submit.count())) break;
      if (await submit.isEnabled()) break;
      await answerGeneric(page);
      const next = page.getByTestId('final-next-btn');
      if (await next.count()) await next.click(); else break;
      await page.waitForTimeout(150);
    }
    await page.getByTestId('final-submit-btn').click();
    await page.getByText('Gönder', { exact: true }).last().click();
    await page.getByTestId('final-result-card').waitFor({ timeout: 30000 });
    const text = await bodyText();
    if (!text.includes('Geçtiniz')) throw new Error('final not passed');
    await page.screenshot({ path: path.join(OUT, 'final-passed.png') });
  });

  await step('course-completion', async () => {
    await goto(`/course/${COURSE}/completed`);
    await page.getByTestId('course-completion-hero').waitFor({ timeout: 30000 });
    const text = await bodyText();
    if (!text.includes('Kurs Tamamlandı') || !text.includes('Tamamlandı')) throw new Error('completion hero is not completed');
    const completion = await api('GET', `/api/courses/${COURSE}/completion`);
    assertStatus(completion, 200, 'completion');
    if (completion.json?.data?.completed !== true) throw new Error('completion not persisted');
    await page.screenshot({ path: path.join(OUT, 'course-completed.png') });
  });

  await step('logout-login-keeps-progress', async () => {
    await goto('/profile');
    await page.getByText('Çıkış Yap', { exact: true }).click();
    await page.waitForFunction(() => window.location.pathname.startsWith('/login'), null, { timeout: 20000 });
    await login(STUDENT);
    const completion = await api('GET', `/api/courses/${COURSE}/completion`);
    assertStatus(completion, 200, 'completion after relogin');
    if (completion.json?.data?.completed !== true) throw new Error('completion lost after relogin');
    await goto(`/course/${COURSE}/completed`);
    await page.getByTestId('course-completion-hero').waitFor({ timeout: 20000 });
    const text = await bodyText();
    if (!text.includes('Kurs Tamamlandı')) throw new Error('completion UI lost after relogin');
  });

  await adminContext.close();
  await page.screenshot({ path: path.join(OUT, 'final-state.png') });
  log(`EMAIL=${STUDENT.email}`);
  log(`CONSOLE_ERRORS=${consoleErrors.length}`);
  for (const line of consoleErrors.slice(0, 10)) log(`  console.error: ${line}`);
  for (const [name, status, message] of RESULTS) log(`${status} ${name}${message ? ` — ${message}` : ''}`);
  const failed = RESULTS.filter(([, status]) => status === 'FAIL');
  log(`SUMMARY ${RESULTS.length - failed.length}/${RESULTS.length} PASS`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('v101 flow failed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
