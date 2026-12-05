#!/usr/bin/env node
'use strict';
/**
 * V12.3 supplemental visual capture. Reuses V12.2 evidence and captures only
 * missing authentication, content, learning, settings, support and admin screens.
 * QA credentials stay in gitignored env and are masked from screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v123', '_new');
const THEME_KEY = 'beun.theme.preference.v1';
const entries = [];

function env() {
  const all = {};
  for (const file of ['.env.local', '.env.qa.local']) {
    const target = path.join(__dirname, '..', '..', file);
    if (!fs.existsSync(target)) continue;
    for (const line of fs.readFileSync(target, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) all[match[1]] = match[2];
    }
  }
  return all;
}

function slug(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

async function bootGate(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function login(page, email, password) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await bootGate(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await bootGate(page);
}

async function maskEmails(page, emails) {
  const values = emails.filter(Boolean);
  if (!values.length) return;
  await page.evaluate((list) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      let text = node.nodeValue ?? '';
      for (const email of list) {
        if (text.includes(email)) text = text.split(email).join('qa-user@masked.invalid');
      }
      if (text !== node.nodeValue) node.nodeValue = text;
      node = walker.nextNode();
    }
  }, values);
}

async function capture(page, meta, emails = []) {
  fs.mkdirSync(OUT, { recursive: true });
  if (emails.length) await maskEmails(page, emails);
  const file = path.join(OUT, `${slug(meta.id)}.png`);
  await page.screenshot({ path: file, fullPage: meta.fullPage === true });
  entries.push({ file, ...meta, generatedAt: new Date().toISOString() });
  console.log('CAPTURE', path.basename(file));
}

async function guestContext(browser, theme, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: THEME_KEY, value: theme });
  return context;
}

async function setAccountTheme(page, label) {
  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.waitForTimeout(1600);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(1200);
}

async function main() {
  const cfg = env();
  if (!cfg.BEUN_QA_STUDENT_EMAIL || !cfg.BEUN_QA_ADMIN_EMAIL || !cfg.EXPO_PUBLIC_SUPABASE_URL) {
    console.error('BLOCKED_CREDENTIAL');
    process.exit(0);
  }
  const admin = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const student = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const adminLogin = await admin.auth.signInWithPassword({ email: cfg.BEUN_QA_ADMIN_EMAIL, password: cfg.BEUN_QA_ADMIN_PASSWORD });
  const studentLogin = await student.auth.signInWithPassword({ email: cfg.BEUN_QA_STUDENT_EMAIL, password: cfg.BEUN_QA_STUDENT_PASSWORD });
  if (adminLogin.error || studentLogin.error) throw new Error(adminLogin.error?.message ?? studentLogin.error?.message);
  const studentId = studentLogin.data.session.user.id;
  const emails = [cfg.BEUN_QA_STUDENT_EMAIL, cfg.BEUN_QA_ADMIN_EMAIL];

  const attempts = await admin.from('quiz_attempts').select('quiz_id,lesson_id,client_attempt_id,percent')
    .eq('profile_id', studentId).eq('status', 'completed').order('percent', { ascending: false }).limit(1);
  const attempt = attempts.data?.[0];
  const supportSubject = `QA destek görünümü ${Date.now()}`;
  const support = await student.from('support_requests').insert({
    user_id: studentId, category: 'technical', subject: supportSubject,
    description: 'Görsel teslim için gerçek destek talebi görünümü.',
  }).select('id').single();
  if (support.data?.id) {
    await admin.from('support_requests').update({
      status: 'answered', admin_response: 'Talebiniz incelendi; görsel doğrulama yanıtı.', updated_at: new Date().toISOString(),
    }).eq('id', support.data.id);
  }

  const browser = await chromium.launch({ headless: true });
  try {
    for (const theme of ['light', 'dark']) {
      const context = await guestContext(browser, theme);
      const page = await context.newPage();
      await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(250);
      await capture(page, { id: `auth-splash-${theme}`, screen: 'Splash', route: '/', theme, viewport: '390x844', role: 'guest', source: 'real' });
      await page.locator('[data-testid="brand-intro"]').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);

      const guestRoutes = [
        ['auth-onboarding', 'Onboarding', '/onboarding'],
        ['auth-login', 'Login', '/login'],
        ['auth-register', 'Register', '/register'],
        ['auth-forgot-password-reset', 'Forgot Password / Password Reset', '/reset-password'],
        ['auth-verify-email', 'Email Verification', '/verify-email'],
        ['main-home-guest', 'Home (guest)', '/home'],
        ['main-explore-guest', 'Explore (guest)', '/explore'],
        ['main-categories-guest', 'Categories (guest)', '/categories'],
        ['main-search-guest', 'Search (guest)', '/search'],
        ['main-course-preview-guest', 'Course preview (guest)', '/course-preview/course-beun-cybersec-101'],
      ];
      for (const [id, screen, route] of guestRoutes) {
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await bootGate(page);
        await page.waitForTimeout(1400);
        await capture(page, { id: `${id}-${theme}`, screen, route, theme, viewport: '390x844', role: 'guest', source: 'real' });
      }
      await context.close();
    }

    for (const width of [320, 360, 412, 430]) {
      const context = await guestContext(browser, 'light', { width, height: 844 });
      const page = await context.newPage();
      for (const [id, screen, route] of [
        ['auth-login', 'Login', '/login'],
        ['auth-register', 'Register', '/register'],
        ['main-home-guest', 'Home (guest)', '/home'],
      ]) {
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await bootGate(page);
        await page.waitForTimeout(1200);
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
        await capture(page, { id: `${id}-${width}`, screen, route, theme: 'light', viewport: `${width}x844`, role: 'guest', source: 'real', overflow });
      }
      await context.close();
    }

    const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const studentPage = await studentContext.newPage();
    await login(studentPage, cfg.BEUN_QA_STUDENT_EMAIL, cfg.BEUN_QA_STUDENT_PASSWORD);

    for (const theme of ['light', 'dark']) {
      await setAccountTheme(studentPage, theme === 'light' ? 'Açık' : 'Koyu');
      const themeLabel = theme === 'light' ? 'Açık' : 'Koyu';
      const extraRoutes = [
        ['personal-saved-lessons', 'Saved lessons', '/settings/saved-lessons'],
        ['personal-study-plan', 'Study plan', '/settings/study-plan'],
        ['personal-calendar', 'Learning calendar', '/settings/calendar'],
        ['personal-stats', 'Learning statistics', '/settings/stats'],
        ['personal-history', 'Learning history', '/settings/history'],
        ['profile-masked', 'Profile', '/profile'],
        ['profile-edit-masked', 'Edit profile / avatar', '/profile/edit'],
        ['settings-masked', 'Settings', '/settings'],
        ['settings-update', 'Software update settings', '/settings/update'],
        ['support-request-details', 'Support request details', '/settings/support'],
      ];
      for (const [id, screen, route] of extraRoutes) {
        await studentPage.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await bootGate(studentPage);
        await studentPage.waitForTimeout(1700);
        const mask = id.includes('masked') || id.includes('support') ? emails : [];
        await capture(studentPage, { id: `${id}-${theme}`, screen, route, theme, viewport: '390x844', role: 'student', source: 'real' }, mask);
      }

      if (attempt?.quiz_id && attempt?.client_attempt_id) {
        const resultCourse = attempt.quiz_id.includes('network') ? 'course-beun-network-101' : attempt.quiz_id.includes('linux') ? 'course-beun-linux-101' : 'course-beun-cybersec-101';
        const resultRoute = `/quiz/${attempt.quiz_id}/result?clientAttemptId=${encodeURIComponent(attempt.client_attempt_id)}&courseId=${resultCourse}&lessonId=${attempt.lesson_id}`;
        await studentPage.goto(`${WEB}${resultRoute}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await bootGate(studentPage);
        await studentPage.waitForTimeout(1800);
        await capture(studentPage, { id: `assessments-quiz-result-${theme}`, screen: 'Quiz result', route: resultRoute, theme, viewport: '390x844', role: 'student', source: 'real' });
      }

      await studentPage.goto(`${WEB}/settings/privacy`, { waitUntil: 'domcontentloaded' });
      await bootGate(studentPage);
      await studentPage.waitForTimeout(1600);
      await studentPage.getByRole('button', { name: /hesap silme talebi/i }).first().click({ timeout: 15000 }).catch(() => undefined);
      await studentPage.waitForTimeout(800);
      await capture(studentPage, { id: `legal-privacy-delete-dialog-${theme}`, screen: 'Privacy / account deletion request', route: '/settings/privacy', theme, viewport: '390x844', role: 'student', source: 'real' }, emails);
      await studentPage.keyboard.press('Escape').catch(() => undefined);

      const lessonId = 'lesson-beun-cybersec-m1-l1';
      await studentPage.goto(`${WEB}/lesson/${lessonId}?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(studentPage);
      await studentPage.waitForTimeout(1800);
      await studentPage.locator('[data-testid="lesson-report-toggle"]').first().click({ timeout: 15000 }).catch(() => undefined);
      await studentPage.waitForTimeout(900);
      await capture(studentPage, { id: `learning-content-report-modal-${theme}`, screen: 'Content error report modal', route: `/lesson/${lessonId}?courseId=course-beun-cybersec-101`, theme, viewport: '390x844', role: 'student', source: 'real' });
      await studentPage.keyboard.press('Escape').catch(() => undefined);
      await studentPage.locator('[data-testid="lesson-notes-toggle"]').first().click({ timeout: 15000 }).catch(() => undefined);
      await studentPage.waitForTimeout(900);
      await capture(studentPage, { id: `learning-notes-sheet-${theme}`, screen: 'Lesson notes bottom sheet', route: `/lesson/${lessonId}?courseId=course-beun-cybersec-101`, theme, viewport: '390x844', role: 'student', source: 'real' });
      await studentPage.keyboard.press('Escape').catch(() => undefined);
      await studentPage.locator('[data-testid="lesson-highlights-toggle"]').first().click({ timeout: 15000 }).catch(() => undefined);
      await studentPage.waitForTimeout(900);
      await capture(studentPage, { id: `learning-highlights-sheet-${theme}`, screen: 'Highlights sheet', route: `/lesson/${lessonId}?courseId=course-beun-cybersec-101`, theme, viewport: '390x844', role: 'student', source: 'real' });

      for (const [id, screen, lesson, course] of [
        ['learning-block-table', 'Content block: table', 'lesson-beun-cybersec-m1-l2', 'course-beun-cybersec-101'],
        ['learning-block-warning', 'Content block: warning', 'lesson-beun-cybersec-m2-l1', 'course-beun-cybersec-101'],
        ['learning-block-code', 'Content block: code', 'lesson-beun-linux-m1-l3', 'course-beun-linux-101'],
      ]) {
        await studentPage.goto(`${WEB}/lesson/${lesson}?courseId=${course}`, { waitUntil: 'domcontentloaded' });
        await bootGate(studentPage);
        await studentPage.waitForTimeout(1800);
        await capture(studentPage, { id: `${id}-${theme}`, screen, route: `/lesson/${lesson}?courseId=${course}`, theme, viewport: '390x844', role: 'student', source: 'real', fullPage: true, note: `theme=${themeLabel}` });
      }
    }

    for (const theme of ['light', 'dark']) {
      await setAccountTheme(studentPage, theme === 'light' ? 'Açık' : 'Koyu');
      for (const width of [360, 412]) {
        await studentPage.setViewportSize({ width, height: 844 });
        for (const [id, screen, route] of [
          ['main-home-student', 'Home', '/home'],
          ['courses-course-detail', 'Course detail', '/course/course-beun-cybersec-101'],
          ['settings-masked', 'Settings', '/settings'],
        ]) {
          await studentPage.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
          await bootGate(studentPage);
          await studentPage.waitForTimeout(1500);
          const overflow = await studentPage.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
          await capture(studentPage, { id: `${id}-${theme}-${width}`, screen, route, theme, viewport: `${width}x844`, role: 'student', source: 'real', overflow }, id === 'settings-masked' ? emails : []);
        }
      }
    }
    await studentPage.setViewportSize({ width: 390, height: 844 });
    await studentContext.close();

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    await login(adminPage, cfg.BEUN_QA_ADMIN_EMAIL, cfg.BEUN_QA_ADMIN_PASSWORD);

    for (const theme of ['light', 'dark']) {
      await setAccountTheme(adminPage, theme === 'light' ? 'Açık' : 'Koyu');
      const adminRoutes = [
        ['admin-studio', 'Studio dashboard', '/studio'],
        ['admin-studio-manage', 'Studio management', '/studio/manage'],
        ['admin-studio-support', 'Studio support management', '/studio/support'],
      ];
      for (const [id, screen, route] of adminRoutes) {
        await adminPage.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
        await bootGate(adminPage);
        await adminPage.waitForTimeout(1800);
        await capture(adminPage, { id: `${id}-${theme}`, screen, route, theme, viewport: '390x844', role: 'admin', source: 'real' }, route === '/studio/manage' ? emails : []);
      }
      await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
      await bootGate(adminPage);
      await adminPage.waitForTimeout(1500);
      for (const tab of ['Öğrenciler', 'Duyurular', 'Yollar', 'Projeler', 'Bildirimler', 'Denetim']) {
        await adminPage.getByText(tab, { exact: true }).first().click({ timeout: 15000 }).catch(() => undefined);
        await adminPage.waitForTimeout(800);
        const mask = tab === 'Öğrenciler' ? emails : [];
        await capture(adminPage, {
          id: `admin-manage-${slug(tab)}-${theme}`, screen: `Studio / ${tab}`, route: '/studio/manage',
          theme, viewport: '390x844', role: 'admin', source: 'real',
        }, mask);
      }
      for (const course of ['course-beun-cybersec-101', 'course-beun-linux-101', 'course-beun-network-101']) {
        await adminPage.goto(`${WEB}/studio/${course}`, { waitUntil: 'domcontentloaded' });
        await bootGate(adminPage);
        await adminPage.waitForTimeout(1800);
        await capture(adminPage, {
          id: `admin-course-editor-${course.replace('course-beun-', '')}-${theme}`,
          screen: `Course editor ${course}`, route: `/studio/${course}`, theme, viewport: '390x844', role: 'admin', source: 'real',
        });
      }
      await adminPage.goto(`${WEB}/studio/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(adminPage);
      await adminPage.waitForTimeout(1600);
      const blocks = adminPage.locator('[data-testid^="studio-blocks-open-"]').first();
      if (await blocks.count()) {
        await blocks.click({ timeout: 15000 });
        await adminPage.waitForTimeout(900);
        await capture(adminPage, { id: `admin-lesson-blocks-editor-${theme}`, screen: 'Lesson blocks editor', route: '/studio/course-beun-cybersec-101', theme, viewport: '390x844', role: 'admin', source: 'real' });
      }
      await adminPage.goto(`${WEB}/studio/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(adminPage);
      await adminPage.waitForTimeout(1600);
      const quiz = adminPage.getByRole('button', { name: /^sınav$/i }).first();
      if (await quiz.count()) {
        await quiz.click({ timeout: 15000 });
        await adminPage.waitForTimeout(900);
        await capture(adminPage, { id: `admin-quiz-builder-${theme}`, screen: 'Quiz builder', route: '/studio/course-beun-cybersec-101', theme, viewport: '390x844', role: 'admin', source: 'real' });
      }
    }

    await setAccountTheme(adminPage, 'Açık');
    await adminPage.setViewportSize({ width: 360, height: 844 });
    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(1400);
    await capture(adminPage, { id: 'admin-studio-light-360', screen: 'Studio dashboard', route: '/studio', theme: 'light', viewport: '360x844', role: 'admin', source: 'real' });
    await adminPage.setViewportSize({ width: 412, height: 844 });
    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(1400);
    await capture(adminPage, { id: 'admin-studio-light-412', screen: 'Studio dashboard', route: '/studio', theme: 'light', viewport: '412x844', role: 'admin', source: 'real' });
    await adminContext.close();
  } finally {
    await browser.close();
    if (support.data?.id) await admin.from('support_requests').delete().eq('id', support.data.id);
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'capture-manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), entries }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', captures: entries.length }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
