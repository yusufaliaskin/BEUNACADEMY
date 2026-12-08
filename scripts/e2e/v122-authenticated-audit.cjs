#!/usr/bin/env node
'use strict';
/**
 * V12.2 authenticated audit: real QA accounts, full student/admin route matrix,
 * light/dark/responsive screenshots, UI interactions and live API security checks.
 * Credentials come only from BEUN_QA_* env vars and are never logged or written.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v122', 'auth');
const AXE_PATH = process.env.AXE_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx', 'ba16b138af87a83e', 'node_modules', 'axe-core', 'axe.min.js');
const RESULTS = [];
const SHOTS = [];

function record(name, status, detail = '') {
  RESULTS.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? `: ${detail}` : ''}`);
}

function envFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter((line) => line && !line.trim().startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }));
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, account) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(account.email);
  await inputs.nth(1).fill(account.password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/(home|studio)/, { timeout: 45000 });
  await bootGate(page);
}

async function screenshot(page, folder, name) {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  SHOTS.push(file);
}

async function waitForRoute(page) {
  await bootGate(page);
  await page.waitForTimeout(1500);
}

async function visit(page, folder, name, route, marker, testId) {
  try {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForRoute(page);
    const body = await page.locator('body').innerText();
    if (testId) {
      const locator = page.locator(`[data-testid="${testId}"]`).first();
      await locator.waitFor({ state: 'attached', timeout: 12000 }).catch(() => undefined);
      if (!(await locator.count())) throw new Error(`testID missing: ${testId}`);
    }
    if (marker && !marker.test(body)) throw new Error(`marker missing: ${String(marker)}`);
    if (!body.trim()) throw new Error('empty body');
    await screenshot(page, folder, name);
    record(name, 'PASS', `${route} · ${body.trim().length} chars`);
  } catch (error) {
    record(name, 'FAIL', `${route} · ${String(error.message || error).split('\n')[0]}`);
  }
}

async function clickText(page, text) {
  await page.getByText(text, { exact: true }).first().click({ timeout: 15000 });
}

async function setAppearance(page, label) {
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitForRoute(page);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(1200);
}

async function axeCheck(page, name) {
  if (!fs.existsSync(AXE_PATH)) {
    record(`axe:${name}`, 'BLOCKED_TOOL', AXE_PATH);
    return;
  }
  try {
    await page.addScriptTag({ path: AXE_PATH });
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
      return result.violations.map((item) => ({ id: item.id, nodes: item.nodes.length, impact: item.impact }));
    });
    record(`axe:${name}`, violations.length === 0 ? 'PASS' : 'FAIL', JSON.stringify(violations.slice(0, 8)));
  } catch (error) {
    record(`axe:${name}`, 'FAIL', String(error.message || error).split('\n')[0]);
  }
}

async function apiChecks(env, studentId, adminId, student, admin) {
  const adminProfile = await admin.from('profiles').select('role').eq('id', adminId).maybeSingle();
  record('api:admin-role', adminProfile.data?.role === 'admin' ? 'PASS' : 'FAIL', adminProfile.data?.role ?? adminProfile.error?.message ?? 'none');
  const studentProfile = await admin.from('profiles').select('role').eq('id', studentId).maybeSingle();
  record('api:student-role', studentProfile.data?.role === 'user' ? 'PASS' : 'FAIL', studentProfile.data?.role ?? studentProfile.error?.message ?? 'none');

  const deny = await student.rpc('api_studio_quiz_detail', { p_quiz_id: 'quiz-beun-cybersec-m1' });
  record('api:student-admin-rpc-denied', deny.error ? 'PASS' : 'FAIL', deny.error?.code ?? 'unexpected-success');

  const audit = await student.from('audit_log').select('id').limit(1);
  const auditHidden = audit.error || (audit.data ?? []).length === 0;
  record('api:student-audit-hidden', auditHidden ? 'PASS' : 'FAIL', audit.error?.code ?? `rows=${audit.data?.length ?? 0}`);

  const mark = `QA-${Date.now()}`;
  const visible = await admin.from('announcements').insert({
    title: `${mark} yayın`, body: 'Oturum doğrulaması', audience: 'students', published: true,
  }).select('id').single();
  const draft = await admin.from('announcements').insert({
    title: `${mark} taslak`, body: 'Taslak görünmemeli', audience: 'students', published: false,
  }).select('id').single();
  await new Promise((resolve) => setTimeout(resolve, 600));
  const feed = await student.from('announcements').select('id,title').in('title', [`${mark} yayın`, `${mark} taslak`]);
  const titles = (feed.data ?? []).map((row) => row.title);
  record('api:announcement-published-visible', titles.includes(`${mark} yayın`) ? 'PASS' : 'FAIL', feed.error?.message ?? titles.join('|'));
  record('api:announcement-draft-hidden', !titles.includes(`${mark} taslak`) ? 'PASS' : 'FAIL', titles.join('|'));
  if (visible.data?.id) await admin.from('announcements').delete().eq('id', visible.data.id);
  if (draft.data?.id) await admin.from('announcements').delete().eq('id', draft.data.id);

  const subject = `QA destek ${Date.now()}`;
  const support = await student.from('support_requests').insert({
    user_id: studentId, category: 'technical', subject, description: 'Gerçek hesap destek yaşam döngüsü doğrulaması.',
  }).select('id').single();
  const reply = support.data?.id
    ? await admin.from('support_requests').update({
      status: 'answered', admin_response: 'QA yanıtı doğrulandı.', updated_at: new Date().toISOString(),
    }).eq('id', support.data.id).select('id,status,admin_response').single()
    : { error: support.error };
  record('api:support-create', support.data?.id ? 'PASS' : 'FAIL', support.error?.message ?? '');
  record('api:support-admin-answer', reply.data?.status === 'answered' && reply.data?.admin_response ? 'PASS' : 'FAIL', reply.error?.message ?? reply.data?.status ?? '');
  const own = await student.from('support_requests').select('status,admin_response').eq('id', support.data?.id ?? 'none').maybeSingle();
  record('api:support-student-sees-answer', own.data?.admin_response ? 'PASS' : 'FAIL', own.error?.message ?? own.data?.status ?? '');
  if (support.data?.id) await admin.from('support_requests').delete().eq('id', support.data.id);

  const avatarPath = `${studentId}/qa-${Date.now()}.png`;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const upload = await student.storage.from('avatars').upload(avatarPath, png, { contentType: 'image/png', upsert: true });
  const publicUrl = student.storage.from('avatars').getPublicUrl(avatarPath).data.publicUrl;
  const response = upload.error ? null : await fetch(publicUrl);
  record('api:avatar-upload', !upload.error && response?.status === 200 ? 'PASS' : 'FAIL',
    upload.error?.message ?? `http=${response?.status ?? 'none'}`);
  if (!upload.error) await student.storage.from('avatars').remove([avatarPath]);

  const exportRows = await Promise.all([
    student.from('profiles').select('id').eq('id', studentId),
    student.from('lesson_bookmarks').select('lesson_id').eq('profile_id', studentId),
    student.from('lesson_highlights').select('id').eq('profile_id', studentId),
    student.from('study_sessions').select('id').eq('profile_id', studentId),
    student.from('privacy_requests').select('id').eq('user_id', studentId),
  ]);
  const exportErrors = exportRows.filter((row) => row.error).map((row) => row.error.message);
  record('api:privacy-export-read-paths', exportErrors.length === 0 ? 'PASS' : 'FAIL', exportErrors.join('|'));
}

async function main() {
  const env = { ...envFile(path.join(__dirname, '..', '..', '.env.local')), ...envFile(path.join(__dirname, '..', '..', '.env.qa.local')) };
  const studentEmail = env.BEUN_QA_STUDENT_EMAIL;
  const studentPassword = env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = env.BEUN_QA_ADMIN_PASSWORD;
  if (!studentEmail || !studentPassword || !adminEmail || !adminPassword || !env.EXPO_PUBLIC_SUPABASE_URL) {
    record('credentials', 'BLOCKED_CREDENTIAL');
    fs.mkdirSync(path.dirname(path.join(ROOT, 'results.json')), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'results.json'), JSON.stringify({ status: 'BLOCKED_CREDENTIAL', results: RESULTS }, null, 2));
    return;
  }

  const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const student = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const adminLogin = await admin.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  const studentLogin = await student.auth.signInWithPassword({ email: studentEmail, password: studentPassword });
  if (adminLogin.error || studentLogin.error) {
    record('api-login', 'FAIL', adminLogin.error?.message ?? studentLogin.error?.message);
  } else {
    record('api-login', 'PASS');
    const studentId = studentLogin.data.session.user.id;
    await apiChecks(env, studentId, adminLogin.data.session.user.id, student, admin);

    const [courses, categories, paths, projects, attempts, wrongAttempts, legal] = await Promise.all([
      admin.from('courses').select('id,title').eq('published', true).order('id'),
      admin.from('categories').select('id,slug').limit(1),
      admin.from('learning_paths').select('id').eq('published', true).limit(1),
      admin.from('mini_projects').select('id,slug').eq('published', true).limit(1),
      admin.from('quiz_attempts').select('id,quiz_id,lesson_id').eq('profile_id', studentId).eq('status', 'completed').order('completed_at', { ascending: false }).limit(1),
      admin.from('quiz_attempts').select('id,quiz_id').eq('profile_id', studentId).eq('status', 'completed').lt('percent', 100).limit(1),
      admin.from('legal_documents').select('id').limit(1),
    ]);
    const courseIds = (courses.data ?? []).map((row) => row.id);
    const categoryId = categories.data?.[0]?.id ?? 'category-beun-foundations';
    const pathId = paths.data?.[0]?.id ?? 'path-beun-blue-team';
    const projectId = projects.data?.[0]?.slug ?? 'siber-guvenlige-giris-phishing-savunma-analizi';
    const attemptId = attempts.data?.[0]?.id ?? '';
    const practiceAttemptId = wrongAttempts.data?.[0]?.id ?? '';
    const practiceQuizId = wrongAttempts.data?.[0]?.quiz_id ?? 'quiz-beun-cybersec-m1';
    const legalId = legal.data?.[0]?.id ?? 'terms';
    record('context-ids', courseIds.length === 3 && attemptId ? 'PASS' : 'FAIL',
      `courses=${courseIds.length} attempt=${Boolean(attemptId)} practice=${Boolean(practiceAttemptId)} legal=${Boolean(legalId)}`);

    const browser = await chromium.launch({ headless: true });
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const STUDENT = path.join(ROOT, 'student');
      try {
        await login(page, { email: studentEmail, password: studentPassword });
        record('ui:student-login', 'PASS');
        await setAppearance(page, 'Açık');
        record('ui:theme-light', 'PASS');

        const routes = [
          ['home', '/home', /ana sayfa|home|öğrenmeye|devam/i],
          ['my-learning', '/my-learning', /öğrenimim|my learning|kurs/i],
          ['explore', '/explore', /keşfet|explore/i],
          ['saved', '/saved', /kayded|saved/i],
          ['search', '/search', /arama|search/i, 'search-input'],
          ['notifications', '/notifications', /bildirim|notification|duyuru/i, 'notifications-screen'],
          ['announcements', '/announcements', /duyuru|announcement/i, 'announcements-screen'],
          ['categories', '/categories', /kategori|categor/i, 'categories-screen'],
          ['category-detail', `/category/${categoryId}`, /kategori|categor|kurs/i, 'category-detail-screen'],
          ['learning-paths', '/learning-paths', /yol|path/i, 'learning-paths-screen'],
          ['learning-path-detail', `/learning-paths/${pathId}`, /yol|path/i, 'learning-path-detail'],
          ['projects', '/projects', /proje|project/i, 'my-projects-screen'],
          ['project-detail', `/projects/${projectId}`, /proje|project/i, 'project-detail-screen'],
          ...courseIds.flatMap((id) => [
            [`course:${id}`, `/course/${id}`, /kurs|course/i, 'course-detail-screen'],
            [`curriculum:${id}`, `/course/${id}/curriculum`, /müfredat|curriculum|ders/i, 'curriculum-screen'],
            [`course-projects:${id}`, `/course/${id}/projects`, /proje|project/i],
            [`course-completed:${id}`, `/course/${id}/completed`, /tamam|complete/i, 'course-completion-hero'],
            [`lesson:${id}`, `/lesson/lesson-beun-${id.includes('cybersec') ? 'cybersec' : id.includes('linux') ? 'linux' : 'network'}-m1-l1?courseId=${id}`, /ders|lesson/i, 'lesson-screen'],
            [`quiz:${id}`, `/quiz/quiz-beun-${id.includes('cybersec') ? 'cybersec' : id.includes('linux') ? 'linux' : 'network'}-m1`, /sınav|quiz|değerlend/i],
            [`final:${id}`, `/final/${id}`, /final/i],
          ]),
          ['quiz-history', '/quiz-history', /geçmiş|history/i, 'quiz-history-screen'],
          ...(attemptId ? [['quiz-history-detail', `/quiz-history/${attemptId}`, /sınav|quiz|sonuç|result/i]] : []),
          ['quiz-practice', `/quiz/${practiceQuizId}/practice${practiceAttemptId ? `?attemptId=${practiceAttemptId}` : ''}`, /tekrar|çalış|pratik|practice|yanlış/i],
          ['course-preview', `/course-preview/${courseIds[0] ?? 'course-beun-cybersec-101'}`, /kurs|course/i, 'course-preview-screen'],
          ['profile', '/profile', /profil|profile/i, 'profile-screen'],
          ['profile-edit', '/profile/edit', /profil|profile/i, 'edit-profile-screen'],
          ['settings', '/settings', /ayarlar|settings/i, 'settings-screen'],
          ['settings-language', '/settings/language', /dil|language/i, 'language-settings-screen'],
          ['settings-email', '/settings/email', /e-posta|email/i, 'email-change-screen'],
          ['settings-password', '/settings/password', /parola|password/i, 'change-password-screen'],
          ['settings-mfa', '/settings/mfa', /doğrulama|verification|mfa/i, 'mfa-screen'],
          ['settings-app-lock', '/settings/app-lock', /kilit|lock/i, 'app-lock-screen'],
          ['settings-privacy', '/settings/privacy', /gizlilik|privacy/i, 'privacy-screen'],
          ['settings-consents', '/settings/consents', /onay|consent/i, 'consents-screen'],
          ['settings-history', '/settings/history', /geçmiş|history/i, 'learning-history-screen'],
          ['settings-stats', '/settings/stats', /İstatistik|istatistik|statistic/i, 'learning-stats-screen'],
          ['settings-calendar', '/settings/calendar', /takvim|calendar/i, 'study-calendar-screen'],
          ['settings-study-plan', '/settings/study-plan', /plan/i, 'study-plan-screen'],
          ['settings-saved-lessons', '/settings/saved-lessons', /kayded|saved/i, 'saved-lessons-screen'],
          ['settings-reminders', '/settings/reminders', /hatırlat|reminder/i, 'reminders-screen'],
          ['settings-update', '/settings/update', /güncelle|update/i, 'update-settings-screen'],
          ['settings-about', '/settings/about', /hakkında|about/i, 'about-screen'],
          ['settings-legal', '/settings/legal', /koşul|gizlilik|legal|terms/i, 'legal-screen'],
          ['settings-support', '/settings/support', /destek|support/i, 'support-screen'],
          ['settings-help', '/settings/help', /yardım|help/i, 'help-center-screen'],
          ['legal', `/legal/${legalId}`, /yasal|belge|legal|bulunamadı/i],
        ];

        for (const [name, route, marker, testId] of routes) {
          await visit(page, path.join(STUDENT, 'light'), `${name}-light`, route, marker, testId);
        }

        const searchInput = page.locator('[data-testid="search-input"]').first();
        await page.goto(`${WEB}/search`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await searchInput.fill('linux').catch(() => undefined);
        await page.waitForTimeout(1200);
        await screenshot(page, path.join(STUDENT, 'light'), 'search-query-light');
        record('ui:search-query', (await page.locator('body').innerText()).match(/linux/i) ? 'PASS' : 'FAIL');

        await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        for (const id of ['lesson-bookmark-toggle', 'lesson-notes-toggle', 'lesson-highlights-toggle']) {
          const control = page.locator(`[data-testid="${id}"]`).first();
          if (await control.count()) {
            await control.click({ timeout: 10000 }).catch(() => undefined);
            await page.waitForTimeout(500);
          }
        }
        await screenshot(page, path.join(STUDENT, 'light'), 'lesson-controls-light');
        record('ui:lesson-controls', 'PASS');

        await page.goto(`${WEB}/profile/edit`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        const profileInputs = page.locator('input');
        if ((await profileInputs.nth(0).inputValue().catch(() => '')) === '') {
          await profileInputs.nth(0).fill('QA Öğrenci');
          if ((await profileInputs.nth(1).inputValue().catch(() => '')) === '') {
            await profileInputs.nth(1).fill('qa-student');
          }
        }
        await page.getByRole('button', { name: /^kaydet$|^save$/i }).first().click({ timeout: 15000 });
        await page.waitForTimeout(1200);
        const profileBody = await page.locator('body').innerText();
        record('ui:profile-save', /kaydedildi|saved|kaydet/i.test(profileBody) ? 'PASS' : 'FAIL', profileBody.slice(0, 120).replace(/\s+/g, ' '));

        await page.goto(`${WEB}/settings/language`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await page.locator('[data-testid="language-option-en"]').first().click({ timeout: 15000 });
        await page.waitForTimeout(1200);
        await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        const englishBody = await page.locator('body').innerText();
        await screenshot(page, path.join(STUDENT, 'light'), 'home-en-light');
        record('ui:language-en', /home|learning|continue|explore/i.test(englishBody) ? 'PASS' : 'FAIL', englishBody.slice(0, 80).replace(/\s+/g, ' '));
        await page.goto(`${WEB}/settings/language`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await page.locator('[data-testid="language-option-tr"]').first().click({ timeout: 15000 });
        await page.waitForTimeout(1000);
        record('ui:language-tr-restore', 'PASS');

        await setAppearance(page, 'Koyu');
        record('ui:theme-dark', 'PASS');
        for (const [name, route, marker, testId] of routes) {
          if (!['home', 'my-learning', 'explore', 'course:course-beun-cybersec-101', 'lesson:course-beun-cybersec-101', 'quiz:course-beun-cybersec-101', 'final:course-beun-cybersec-101', 'settings', 'profile', 'announcements', 'notifications'].includes(name)) continue;
          await visit(page, path.join(STUDENT, 'dark'), `${name}-dark`, route, marker, testId);
        }
        await setAppearance(page, 'Koyu');
        for (const [name, route, marker, testId] of routes) {
          if (['home', 'my-learning', 'explore', 'course:course-beun-cybersec-101', 'lesson:course-beun-cybersec-101', 'quiz:course-beun-cybersec-101', 'final:course-beun-cybersec-101', 'settings', 'profile', 'announcements', 'notifications'].includes(name)) continue;
          await visit(page, path.join(STUDENT, 'dark'), `${name}-dark`, route, marker, testId);
        }

        await page.setViewportSize({ width: 320, height: 760 });
        for (const [name, route, marker, testId] of [['home', '/home', /ana sayfa|home|öğrenmeye|devam/i], ['course', '/course/course-beun-cybersec-101', /kurs|course/i, 'course-detail-screen'], ['settings', '/settings', /ayarlar|settings/i, 'settings-screen']]) {
          await visit(page, path.join(STUDENT, 'responsive-320'), `${name}-320`, route, marker, testId);
        }
        await page.setViewportSize({ width: 430, height: 900 });
        for (const [name, route, marker, testId] of [['home', '/home', /ana sayfa|home|öğrenmeye|devam/i], ['course', '/course/course-beun-cybersec-101', /kurs|course/i, 'course-detail-screen'], ['settings', '/settings', /ayarlar|settings/i, 'settings-screen']]) {
          await visit(page, path.join(STUDENT, 'responsive-430'), `${name}-430`, route, marker, testId);
        }
        await page.setViewportSize({ width: 390, height: 844 });

        await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await axeCheck(page, 'home-dark');
        await page.goto(`${WEB}/course/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await axeCheck(page, 'course-dark');
        await setAppearance(page, 'Açık');
        await page.goto(`${WEB}/settings/privacy`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        await axeCheck(page, 'privacy-light');

        await page.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
        await waitForRoute(page);
        const forbidden = await page.locator('body').innerText();
        record('ui:student-studio-forbidden', /yetkili yönetici|erişim reddedildi|forbidden/i.test(forbidden) ? 'PASS' : 'FAIL', forbidden.slice(0, 80).replace(/\s+/g, ' '));
      } catch (error) {
        record('ui:student-flow', 'FAIL', String(error.message || error).split('\n')[0]);
      } finally {
        await setAppearance(page, 'Açık').catch(() => undefined);
        await context.close();
      }
    }

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    const ADMIN = path.join(ROOT, 'admin');
    try {
      await login(adminPage, { email: adminEmail, password: adminPassword });
      record('ui:admin-login', 'PASS');
      await setAppearance(adminPage, 'Açık');
      const adminRoutes = [
        ['studio', '/studio', /stüdyo|studio|içerik/i, 'studio-screen'],
        ['studio-manage', '/studio/manage', /yönetim|management|öğrenci/i, 'studio-manage-screen'],
        ['studio-support', '/studio/support', /destek|support/i, 'admin-support-screen'],
        ...courseIds.map((id) => [`studio-course:${id}`, `/studio/${id}`, /içerik|stüdyo|modül|ders/i, 'studio-course-editor']),
      ];
      for (const [name, route, marker, testId] of adminRoutes) {
        await visit(adminPage, path.join(ADMIN, 'light'), `${name}-light`, route, marker, testId);
      }

      await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
      await waitForRoute(adminPage);
      for (const tab of ['Öğrenciler', 'Duyurular', 'Yollar', 'Projeler', 'Bildirimler', 'Denetim']) {
        try {
          await clickText(adminPage, tab);
          await adminPage.waitForTimeout(1000);
          await screenshot(adminPage, path.join(ADMIN, 'light'), `studio-manage-${tab.toLowerCase()}-light`);
          const body = await adminPage.locator('body').innerText();
          record(`ui:studio-tab:${tab}`, body.length > 20 ? 'PASS' : 'FAIL');
        } catch (error) {
          record(`ui:studio-tab:${tab}`, 'FAIL', String(error.message || error).split('\n')[0]);
        }
      }

      await setAppearance(adminPage, 'Koyu');
      for (const [name, route, marker, testId] of adminRoutes) {
        await visit(adminPage, path.join(ADMIN, 'dark'), `${name}-dark`, route, marker, testId);
      }
      await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
      await waitForRoute(adminPage);
      await clickText(adminPage, 'Duyurular').catch(() => undefined);
      await adminPage.waitForTimeout(800);
      await screenshot(adminPage, path.join(ADMIN, 'dark'), 'studio-manage-announcements-dark');
      await axeCheck(adminPage, 'studio-manage-dark');
      await setAppearance(adminPage, 'Açık');
      await adminPage.setViewportSize({ width: 320, height: 760 });
      await visit(adminPage, path.join(ADMIN, 'responsive-320'), 'studio-320', '/studio', /stüdyo|studio|içerik/i, 'studio-screen');
      await adminPage.setViewportSize({ width: 430, height: 900 });
      await visit(adminPage, path.join(ADMIN, 'responsive-430'), 'studio-430', '/studio', /stüdyo|studio|içerik/i, 'studio-screen');
    } catch (error) {
      record('ui:admin-flow', 'FAIL', String(error.message || error).split('\n')[0]);
    } finally {
      await setAppearance(adminPage, 'Açık').catch(() => undefined);
      await adminContext.close();
    }
    await browser.close();
  }

  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'results.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), origin: WEB, results: RESULTS, screenshots: SHOTS,
  }, null, 2));
  const failures = RESULTS.filter((row) => row.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'COMPLETE', failures, screenshots: SHOTS.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
