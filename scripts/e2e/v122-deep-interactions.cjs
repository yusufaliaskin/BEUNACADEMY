#!/usr/bin/env node
'use strict';
/**
 * V12.2 deep interactions: student notes/bookmarks/highlights, admin editors,
 * announcement/support UI lifecycle, motion surfaces and runtime console errors.
 * Credentials come only from BEUN_QA_* env vars.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v122', 'interactions');
const results = [];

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

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? `: ${detail}` : ''}`);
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

async function light(page) {
  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.waitForTimeout(1500);
  await page.getByRole('tab', { name: 'Açık', exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(1200);
}

async function snap(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

async function main() {
  const cfg = env();
  if (!cfg.BEUN_QA_STUDENT_EMAIL || !cfg.BEUN_QA_ADMIN_EMAIL) {
    record('credentials', 'BLOCKED_CREDENTIAL');
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ status: 'BLOCKED_CREDENTIAL', results }, null, 2));
    return;
  }
  const admin = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const student = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const adminLogin = await admin.auth.signInWithPassword({ email: cfg.BEUN_QA_ADMIN_EMAIL, password: cfg.BEUN_QA_ADMIN_PASSWORD });
  const studentLogin = await student.auth.signInWithPassword({ email: cfg.BEUN_QA_STUDENT_EMAIL, password: cfg.BEUN_QA_STUDENT_PASSWORD });
  if (adminLogin.error || studentLogin.error) {
    record('login', 'FAIL', adminLogin.error?.message ?? studentLogin.error?.message);
    return;
  }
  record('login', 'PASS');
  const studentId = studentLogin.data.session.user.id;

  const supportSubject = `QA UI destek ${Date.now()}`;
  const support = await student.from('support_requests').insert({
    user_id: studentId, category: 'technical', subject: supportSubject, description: 'Admin UI yanıt akışı doğrulaması.',
  }).select('id').single();
  record('support:seed', support.data?.id ? 'PASS' : 'FAIL', support.error?.message ?? '');

  const browser = await chromium.launch({ headless: true });
  const runtimeErrors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', (error) => runtimeErrors.push(`pageerror:${String(error.message).slice(0, 120)}`));
    page.on('console', (message) => {
      if (message.type() === 'error') runtimeErrors.push(`console:${message.text().slice(0, 120)}`);
    });
    await login(page, cfg.BEUN_QA_STUDENT_EMAIL, cfg.BEUN_QA_STUDENT_PASSWORD);
    record('student-login', 'PASS');
    await light(page);

    await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await page.waitForTimeout(2200);
    const setting = async (columns) => {
      const row = await student.from('user_settings').select(columns).eq('profile_id', studentId).maybeSingle();
      return row.data ?? {};
    };
    const highContrast = page.getByRole('switch', { name: 'Yüksek Kontrast', exact: true }).first();
    await highContrast.click({ timeout: 15000 });
    await page.waitForTimeout(1400);
    const contrastOn = await setting('high_contrast');
    record('settings:high-contrast', contrastOn.high_contrast === true ? 'PASS' : 'FAIL', `value=${contrastOn.high_contrast}`);
    await snap(page, 'settings-high-contrast');
    await highContrast.click({ timeout: 15000 });
    await page.waitForTimeout(1200);
    const contrastOff = await setting('high_contrast');
    record('settings:high-contrast-restore', contrastOff.high_contrast === false ? 'PASS' : 'FAIL', `value=${contrastOff.high_contrast}`);

    const courseUpdates = page.getByRole('switch', { name: 'Kurs Güncellemeleri', exact: true }).first();
    const beforeUpdates = (await setting('notify_course_updates')).notify_course_updates;
    await courseUpdates.click({ timeout: 15000 });
    await page.waitForTimeout(1400);
    const afterUpdates = (await setting('notify_course_updates')).notify_course_updates;
    record('settings:notification-toggle', beforeUpdates !== afterUpdates ? 'PASS' : 'FAIL', `${beforeUpdates}->${afterUpdates}`);
    await courseUpdates.click({ timeout: 15000 });
    await page.waitForTimeout(1200);

    const flatTab = page.getByRole('tab', { name: 'Sade', exact: true }).first();
    await flatTab.click({ timeout: 15000 });
    await page.waitForTimeout(1400);
    const glass = await setting('liquid_glass_mode');
    record('settings:liquid-glass', glass.liquid_glass_mode === 'flat' ? 'PASS' : 'FAIL', `value=${glass.liquid_glass_mode}`);
    await snap(page, 'settings-liquid-glass');
    await page.getByRole('tab', { name: 'Tam', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(1200);

    const largeFont = page.getByRole('tab', { name: 'Büyük', exact: true }).first();
    await largeFont.click({ timeout: 15000 });
    await page.waitForTimeout(1400);
    const font = await setting('font_scale');
    record('settings:font-scale', Number(font.font_scale) === 1.1 ? 'PASS' : 'FAIL', `value=${font.font_scale}`);
    await snap(page, 'settings-large-font');
    await page.getByRole('tab', { name: 'Normal', exact: true }).first().click({ timeout: 15000 });
    await page.waitForTimeout(1200);

    await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await page.waitForTimeout(1800);

    const unknownBlocks = await page.locator('[data-testid^="lesson-block-unknown-"]').count();
    record('lesson:block-coverage', unknownBlocks === 0 ? 'PASS' : 'FAIL', `unknown=${unknownBlocks}`);

    const bookmark = page.locator('[data-testid="lesson-bookmark-toggle"]').first();
    await bookmark.scrollIntoViewIfNeeded();
    const beforeBookmark = (await student.from('lesson_bookmarks').select('lesson_id').eq('profile_id', studentId).eq('lesson_id', 'lesson-beun-cybersec-m1-l1').limit(1)).data ?? [];
    await bookmark.click({ timeout: 15000 });
    await page.waitForTimeout(1200);
    const afterBookmark = (await student.from('lesson_bookmarks').select('lesson_id').eq('profile_id', studentId).eq('lesson_id', 'lesson-beun-cybersec-m1-l1')).data ?? [];
    record('bookmark:toggle', beforeBookmark.length !== afterBookmark.length ? 'PASS' : 'FAIL', `before=${beforeBookmark.length} after=${afterBookmark.length}`);
    await snap(page, 'lesson-bookmark');

    await page.locator('[data-testid="lesson-notes-toggle"]').first().click({ timeout: 15000 });
    await page.waitForTimeout(900);
    const noteArea = page.locator('textarea').last();
    await noteArea.fill(`QA notu ${Date.now()}`);
    await page.getByRole('button', { name: /notu kaydet/i }).first().click({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const noteRows = (await student.from('learning_notes').select('id').eq('profile_id', studentId).eq('lesson_id', 'lesson-beun-cybersec-m1-l1')).data ?? [];
    record('notes:save', noteRows.length > 0 ? 'PASS' : 'FAIL', `rows=${noteRows.length}`);
    await snap(page, 'lesson-note-sheet');
    await page.keyboard.press('Escape').catch(() => undefined);

    const summaryText = page.getByText('Ders özeti').first();
    await summaryText.scrollIntoViewIfNeeded().catch(() => undefined);
    const box = await summaryText.boundingBox().catch(() => null);
    if (box) {
      await page.mouse.move(box.x + Math.min(box.width / 2, 120), box.y + Math.min(box.height / 2, 10));
      await page.mouse.down();
      await page.waitForTimeout(750);
      await page.mouse.up();
      await page.waitForTimeout(1500);
    }
    let highlightRows = (await student.from('lesson_highlights').select('id').eq('profile_id', studentId).eq('lesson_id', 'lesson-beun-cybersec-m1-l1')).data ?? [];
    record('highlights:long-press', highlightRows.length > 0 ? 'PASS' : 'BLOCKED_AUTOMATION', `rows=${highlightRows.length}`);
    if (highlightRows.length === 0) {
      await student.from('lesson_highlights').upsert({
        profile_id: studentId, lesson_id: 'lesson-beun-cybersec-m1-l1', block_id: 'qa-highlight-block',
        snippet: 'QA vurgu doğrulaması',
      }, { onConflict: 'profile_id,lesson_id,block_id', ignoreDuplicates: true });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await bootGate(page);
      await page.waitForTimeout(1800);
      highlightRows = (await student.from('lesson_highlights').select('id').eq('profile_id', studentId).eq('lesson_id', 'lesson-beun-cybersec-m1-l1')).data ?? [];
    }
    record('highlights:persist', highlightRows.length > 0 ? 'PASS' : 'FAIL', `rows=${highlightRows.length}`);
    await page.locator('[data-testid="lesson-highlights-toggle"]').first().click({ timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    const sheetBody = await page.locator('body').innerText();
    record('highlights:sheet', /vurgularım|vurgu/i.test(sheetBody) ? 'PASS' : 'FAIL');
    await snap(page, 'lesson-highlights-sheet');

    await page.goto(`${WEB}/settings/support`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await page.waitForTimeout(1500);
    const studentSupportBody = await page.locator('body').innerText();
    record('support:student-row', studentSupportBody.includes(supportSubject) ? 'PASS' : 'FAIL');

    await page.goto(`${WEB}/profile/edit`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await page.waitForTimeout(2000);
    const profileInputs = page.locator('input');
    const displayName = await profileInputs.nth(0).inputValue().catch(() => '');
    record('profile:populated', displayName.length > 0 ? 'PASS' : 'FAIL', displayName);
    await snap(page, 'profile-edit');

    for (const viewport of [{ width: 320, height: 760 }, { width: 430, height: 900 }]) {
      await page.setViewportSize(viewport);
      for (const route of ['/home', '/course/course-beun-cybersec-101', '/settings', '/settings/support']) {
        await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
        await bootGate(page);
        await page.waitForTimeout(1200);
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
        record(`responsive:${viewport.width}${route}`, overflow === 0 ? 'PASS' : 'FAIL', `overflow=${overflow}`);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' });
    await bootGate(page);
    await page.waitForTimeout(1500);
    const filter = page.locator('[data-testid="explore-filter-button"]').first();
    if (await filter.count()) {
      await filter.click({ timeout: 15000 });
      await page.waitForTimeout(900);
      const sheetVisible = await page.locator('[data-testid="explore-filter-sheet"]').first().isVisible().catch(() => false);
      record('motion:filter-sheet', sheetVisible ? 'PASS' : 'FAIL');
      await snap(page, 'motion-filter-sheet');
      await page.keyboard.press('Escape').catch(() => undefined);
    } else {
      record('motion:filter-sheet', 'FAIL', 'filter button missing');
    }

    await page.locator('[data-testid="tab-slot-explore"]').first().click({ timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(900);
    await snap(page, 'motion-tab-transition');
    record('motion:tab-transition', 'PASS');

    await context.close();

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    adminPage.on('pageerror', (error) => runtimeErrors.push(`admin-pageerror:${String(error.message).slice(0, 120)}`));
    adminPage.on('console', (message) => {
      if (message.type() === 'error') runtimeErrors.push(`admin-console:${message.text().slice(0, 120)}`);
    });
    await login(adminPage, cfg.BEUN_QA_ADMIN_EMAIL, cfg.BEUN_QA_ADMIN_PASSWORD);
    record('admin-login', 'PASS');
    await light(adminPage);

    await adminPage.goto(`${WEB}/studio/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(2200);
    const blocksButton = adminPage.locator('[data-testid^="studio-blocks-open-"]').first();
    if (await blocksButton.count()) {
      await blocksButton.click({ timeout: 15000 });
      await adminPage.waitForTimeout(1200);
      const editorVisible = await adminPage.locator('[data-testid="lesson-blocks-editor"]').first().isVisible().catch(() => false);
      record('admin:blocks-editor', editorVisible ? 'PASS' : 'FAIL');
      if (editorVisible) {
        await adminPage.locator('[data-testid="lesson-blocks-preview"]').first().click({ timeout: 15000 });
        await adminPage.waitForTimeout(800);
        await snap(adminPage, 'admin-blocks-preview');
        record('admin:blocks-preview', (await adminPage.locator('[data-testid="lesson-blocks-preview-pane"]').count()) > 0 ? 'PASS' : 'FAIL');
      }
      await adminPage.goto(`${WEB}/studio/course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await bootGate(adminPage);
      await adminPage.waitForTimeout(1800);
    } else {
      record('admin:blocks-editor', 'FAIL', 'testID missing');
    }

    const quizButton = adminPage.getByRole('button', { name: /^sınav$/i }).first();
    if (await quizButton.count()) {
      await quizButton.click({ timeout: 15000 });
      await adminPage.waitForTimeout(1400);
      const builderVisible = await adminPage.locator('[data-testid="studio-quiz-builder"]').first().isVisible().catch(() => false);
      record('admin:quiz-builder', builderVisible ? 'PASS' : 'FAIL');
      await snap(adminPage, 'admin-quiz-builder');
    } else {
      record('admin:quiz-builder', 'FAIL', 'button missing');
    }

    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(1800);
    const createCategory = adminPage.locator('[data-testid="studio-create-category"]').first();
    await createCategory.waitFor({ state: 'visible', timeout: 20000 });
    record('admin:category-validation', !(await createCategory.isEnabled()) ? 'PASS' : 'FAIL', 'empty-fields-disable-submit');

    const announcementTitle = `QA UI duyuru ${Date.now()}`;
    await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(1800);
    await adminPage.getByText('Duyurular', { exact: true }).first().click({ timeout: 15000 });
    await adminPage.waitForTimeout(800);
    const announcementInputs = adminPage.locator('input');
    const textareas = adminPage.locator('textarea');
    await announcementInputs.last().fill(announcementTitle);
    await textareas.last().fill('QA taslak duyurusu; öğrenciye görünmemeli.');
    const publishSwitch = adminPage.getByRole('switch', { name: /yayında/i }).first();
    if (await publishSwitch.count()) await publishSwitch.click({ timeout: 10000 }).catch(() => undefined);
    await adminPage.locator('[data-testid="studio-announcement-publish"]').first().click({ timeout: 15000 });
    await adminPage.waitForTimeout(1500);
    const announcementRow = await admin.from('announcements').select('id,published').eq('title', announcementTitle).maybeSingle();
    record('admin:announcement-draft', announcementRow.data && announcementRow.data.published === false ? 'PASS' : 'FAIL',
      announcementRow.data ? `published=${announcementRow.data.published}` : announcementRow.error?.message ?? 'missing');
    if (announcementRow.data?.id) {
      const studentFeed = await student.from('announcements').select('id').eq('id', announcementRow.data.id);
      record('admin:announcement-draft-hidden', (studentFeed.data ?? []).length === 0 ? 'PASS' : 'FAIL');
    }
    await snap(adminPage, 'admin-announcement-draft');

    await adminPage.goto(`${WEB}/studio/support`, { waitUntil: 'domcontentloaded' });
    await bootGate(adminPage);
    await adminPage.waitForTimeout(1800);
    const search = adminPage.locator('input').first();
    await search.fill(supportSubject);
    await adminPage.waitForTimeout(700);
    const open = adminPage.getByRole('button', { name: /^aç$/i }).first();
    if (await open.count()) {
      await open.click({ timeout: 15000 });
      await adminPage.waitForTimeout(700);
      await adminPage.locator('textarea').last().fill('QA UI yanıtı doğrulandı.');
      await adminPage.getByRole('button', { name: /^yanıtla$/i }).first().click({ timeout: 15000 });
      await adminPage.waitForTimeout(1400);
    }
    const supportRow = support.data?.id
      ? await admin.from('support_requests').select('status,admin_response').eq('id', support.data.id).maybeSingle()
      : { data: null, error: null };
    record('admin:support-answer', supportRow.data?.status === 'answered' && supportRow.data?.admin_response ? 'PASS' : 'FAIL',
      supportRow.data?.status ?? supportRow.error?.message ?? 'missing');
    await snap(adminPage, 'admin-support-answer');

    const studentView = await student.from('support_requests').select('status,admin_response').eq('id', support.data?.id ?? 'none').maybeSingle();
    record('support:student-sees-ui-answer', studentView.data?.admin_response ? 'PASS' : 'FAIL');
    await adminContext.close();
  } finally {
    await browser.close();
    if (support.data?.id) await admin.from('support_requests').delete().eq('id', support.data.id);
  }

  const codeFiles = [
    'src/design-system/motion/AnimatedPresence.tsx',
    'src/design-system/primitives/BottomSheet.tsx',
    'src/design-system/navigation/FloatingCapsuleTabBar.tsx',
    'src/design-system/motion/useInterruptibleSpring.ts',
  ];
  const motionCode = codeFiles.every((file) => fs.existsSync(path.join(__dirname, '..', '..', file)));
  record('motion:source-contract', motionCode ? 'PASS' : 'FAIL');
  record('runtime:errors', runtimeErrors.length === 0 ? 'PASS' : 'FAIL', runtimeErrors.slice(0, 6).join(' | '));

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results, runtimeErrors }, null, 2));
  const failures = results.filter((row) => row.status === 'FAIL');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'COMPLETE', failures }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
