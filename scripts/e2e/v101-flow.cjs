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
const M1_QUIZ = 'quiz-beun-python-m1';
const RESULTS = [];

function log(line) { console.log(line); }

async function main() {
  const origin = new URL(WEB);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || origin.origin !== WEB) {
    throw new Error('V10.1 acceptance requires the origin of an isolated loopback preview.');
  }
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
      const raw = String(error && error.message ? error.message : error);
      const message = raw.split('\n')[0];
      // Keep the Playwright call log's locator line: a timeout without the target
      // selector is not diagnosable evidence.
      const target = raw.split('\n').find((line) => /waiting for|locator\(/i.test(line)) ?? '';
      RESULTS.push([name, 'FAIL', message]);
      log(`FAIL ${name}: ${message}${target ? ` | ${target.trim()}` : ''}`);
      await page.screenshot({ path: path.join(OUT, `fail-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
    }
  };

  const bootGate = async (target) => {
    // The cinematic intro mounts after first paint, so an absence check alone can
    // pass before it appears and the next tap would be swallowed by the overlay.
    // Wait for the intro to appear (bounded), then require it to stay gone ~400 ms.
    await target.waitForSelector('[data-testid="brand-intro"]', { timeout: 5000 }).catch(() => {});
    await target.waitForFunction(
      () => {
        if (document.querySelector('[data-testid="brand-intro"]')) {
          window.__beunBootMiss = 0;
          return false;
        }
        window.__beunBootMiss = (window.__beunBootMiss || 0) + 1;
        return window.__beunBootMiss >= 4;
      },
      null,
      { timeout: 20000, polling: 100 },
    );
  };
  const waitForBoot = () => bootGate(page);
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

  const orderItems = async (orderedIds) => {
    const prefix = 'ordering-row-';
    const rows = page.locator(`[data-testid^="${prefix}"]`);
    await rows.first().waitFor();
    const readOrder = () => rows.evaluateAll((elements, marker) =>
      elements.map((element) => element.dataset.testid.slice(marker.length)), prefix);
    for (const [expectedIndex, id] of orderedIds.entries()) {
      const currentIndex = (await readOrder()).indexOf(id);
      if (currentIndex < expectedIndex) throw new Error(`Unexpected position for ordering item ${id}`);
      for (let index = currentIndex; index > expectedIndex; index -= 1) {
        await page.getByTestId(`ordering-move-up-${id}`).click();
      }
    }
    if (JSON.stringify(await readOrder()) !== JSON.stringify(orderedIds)) {
      throw new Error('Ordering controls did not produce the expected order');
    }
    const confirm = page.locator('[data-testid^="ordering-confirm-"]');
    if (await confirm.count()) await confirm.click();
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
      if (entry.type === 'single') await page.getByTestId(entry.pick).click();
      else if (entry.type === 'boolean') await page.getByTestId(entry.pick).click();
      else if (entry.type === 'multiple') { for (const pick of entry.picks) await page.getByTestId(pick).click(); }
      else if (entry.type === 'fill') await page.getByTestId('fill-blank-input').fill(entry.text);
      else if (entry.type === 'image') await page.getByTestId(entry.pick).click();
      else if (entry.type === 'ordering') await orderItems(entry.orderedIds);
      else if (entry.type === 'matching') {
        for (const pair of entry.pairs) {
          const prompt = page.getByTestId(`matching-prompt-${pair.prompt}`);
          const target = page.getByTestId(`matching-target-${pair.target}`);
          const clear = page.getByTestId(`matching-clear-${pair.prompt}`);
          await prompt.click();
          await target.click();
          await clear.click();
          await clear.waitFor({ state: 'detached' });
          await prompt.click();
          await target.click();
        }
      }
      if (index < spec.length - 1) await page.getByTestId('quiz-next-btn').click();
    }
    await page.getByTestId('quiz-submit-btn').waitFor({ state: 'visible' });
    await page.getByTestId('quiz-submit-btn').click();
    await page.getByTestId('quiz-result-verified').waitFor({ timeout: 30000 });
    if (options.expectPercent !== undefined) {
      await page.getByTestId('quiz-result-verified').getByText(`%${options.expectPercent}`, { exact: true }).waitFor();
    }
  };

  const quizHistory = async () => {
    const response = await api('GET', '/api/me/quiz-attempts');
    assertStatus(response, 200, 'quiz history');
    return response.json.data.items;
  };

  // Publish the final policy before any student can complete the fixture course.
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
    await bootGate(adminPage);
    await adminPage.getByLabel('E-posta', { exact: true }).first().fill(ADMIN.email);
    await adminPage.getByLabel('Parola', { exact: true }).first().fill(ADMIN.password);
    await adminPage.getByText('Giriş Yap', { exact: true }).click();
    await adminPage.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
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

  const ordering = {
    type: 'ordering',
    orderedIds: ['ao-beun-python-m1-q3-1', 'ao-beun-python-m1-q3-2', 'ao-beun-python-m1-q3-3'],
  };
  const M1_SPEC_WRONG = [
    { type: 'single', pick: 'single-option-ao-beun-python-m1-q1-2' },
    { type: 'boolean', pick: 'boolean-option-ao-beun-python-m1-q2-1' },
    ordering,
    { type: 'image', pick: 'image-a11y-region-reg-interpreter' },
  ];
  const M1_SPEC_CORRECT = [
    { type: 'single', pick: 'single-option-ao-beun-python-m1-q1-1' },
    { type: 'boolean', pick: 'boolean-option-ao-beun-python-m1-q2-1' },
    ordering,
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

  let firstAttempt;
  await step('quiz-m1-attempt1-wrong', async () => {
    await takeQuiz(M1_QUIZ, M1_SPEC_WRONG);
    const history = await quizHistory();
    firstAttempt = history[0];
    if (history.length !== 1 || firstAttempt.quizId !== M1_QUIZ || firstAttempt.percent >= 100) {
      throw new Error('Expected one graded M1 attempt with an incorrect answer');
    }
  });

  await step('practice-wrong-answers', async () => {
    const practiceButton = page.getByTestId('quiz-practice-wrong-btn');
    if (!(await practiceButton.count())) throw new Error('practice entry missing after wrong answers');
    await practiceButton.click();
    await page.getByTestId('quiz-practice-screen').waitFor({ timeout: 20000 });
    const submit = page.getByTestId('quiz-practice-submit');
    await page.getByTestId('single-option-ao-beun-python-m1-q1-1').click();
    await submit.click();
    await page.getByTestId('quiz-practice-result').getByText('%100', { exact: true }).waitFor({ timeout: 20000 });
    const history = await quizHistory();
    if (history.length !== 1 || history[0].attemptId !== firstAttempt?.attemptId ||
        history[0].percent !== firstAttempt.percent) throw new Error('Practice altered the graded attempt history');
  });

  await step('quiz-m1-attempt2-correct', async () => {
    await takeQuiz(M1_QUIZ, M1_SPEC_CORRECT, { expectPercent: 100 });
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
    const history = await quizHistory();
    if (history.length !== 4 || new Set(history.map(({ attemptId }) => attemptId)).size !== 4 ||
        !history.some(({ attemptId }) => attemptId === firstAttempt?.attemptId) ||
        history.filter(({ percent }) => percent === 100).length !== 3) {
      throw new Error('Expected four distinct graded attempts, including the original M1 score');
    }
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

  await step('student-denied-on-admin-api-and-ui', async () => {
    const denied = await api('POST', '/api/admin/studio', { action: 'listCourseFinals' });
    if (denied.status !== 403) throw new Error(`expected 403 for student admin call, got ${denied.status}`);
    await goto('/studio');
    await page.getByTestId('studio-forbidden-screen').waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(OUT, 'student-studio-denied.png') });
  });

  const takeFinal = async ({ single, boolean, passed, percent }) => {
    await page.getByTestId('final-start-btn').click();
    await page.getByRole('radio', { name: single, exact: true }).click();
    await page.getByTestId('final-next-btn').click();
    await page.getByRole('radio', { name: boolean, exact: true }).click();
    await page.getByTestId('final-submit-btn').click();
    await page.getByText('Gönder', { exact: true }).last().click();
    const result = page.getByTestId('final-result-card');
    await result.getByText(passed ? 'Geçtiniz' : 'Geçme notunun altında', { exact: true }).waitFor();
    await result.getByText(`%${percent}`, { exact: true }).waitFor();
    const history = await api('GET', '/api/me/final-attempts');
    assertStatus(history, 200, 'final history');
    return history.json.data.filter(({ courseId }) => courseId === COURSE);
  };

  let failedFinalId;
  await step('student-final-fail', async () => {
    await goto(`/final/${COURSE}`);
    const attempts = await takeFinal({ single: '0', boolean: 'Yanlış', passed: false, percent: 0 });
    if (attempts.length !== 1 || attempts[0].passed !== false || attempts[0].percent !== 0) {
      throw new Error('Expected a persisted failed final');
    }
    failedFinalId = attempts[0].attemptId;
    const completion = await api('GET', `/api/courses/${COURSE}/completion`);
    assertStatus(completion, 200, 'completion after failed final');
    const status = completion.json?.data;
    if (status?.finalRequired !== true || status.final?.passed !== false || status.completed !== false) {
      throw new Error('A required failed final did not keep course completion pending');
    }
  });

  await step('student-final-pass', async () => {
    await page.getByTestId('final-retake-btn').click();
    const attempts = await takeFinal({ single: 'None', boolean: 'Doğru', passed: true, percent: 100 });
    if (attempts.length !== 2 || !attempts.some(({ passed, percent }) => passed && percent === 100) ||
        !attempts.some(({ attemptId, passed }) => attemptId === failedFinalId && passed === false)) {
      throw new Error('Expected distinct persisted failed and passed finals');
    }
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
  process.exit(failed.length || consoleErrors.length ? 1 : 0);
}

main().catch((error) => {
  console.error('v101 flow failed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
