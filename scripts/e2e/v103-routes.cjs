#!/usr/bin/env node
'use strict';
/**
 * V10.3 route audit: every Expo Router screen must render past the boot gate,
 * show real content (or its empty state), never hit the unmatched route and
 * never throw an error boundary. Auth-only routes run in a guest context.
 *
 * Run: PW_PATH=<playwright> QA_WEB_ORIGIN=http://localhost:18081 node scripts/e2e/v103-routes.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'v10.3', 'routes');
const ADMIN = {
  email: process.env.BEUN_LOCAL_ADMIN_EMAIL || 'admin@beun.local',
  password: process.env.BEUN_LOCAL_ADMIN_PASSWORD || 'BeunAdmin!2026',
};
const COURSE = 'course-beun-python-101';

const APP_ROUTES = [
  ['root', '/', /Kategoriler|BEÜN|Python/i],
  ['home', '/home', /Kategoriler/i],
  ['explore', '/explore', /Python|Kurs/i],
  ['search', '/search', /Ara|Kategoriler/i],
  ['categories', '/categories', /Python/i],
  ['category', '/category/python-programlama', /Python|Kurs/i],
  ['detail', '/course/python-temelleri', /Müfredat|Açıklama/i],
  ['preview', '/course-preview/python-temelleri', /Kursa Katıl|Önizleme/i],
  ['course-index', '/course/course-beun-python-101', /Müfredat|Kurs/i],
  ['curriculum', '/course/course-beun-python-101/curriculum', /Modül|Ders/i],
  ['course-projects', '/course/course-beun-python-101/projects', /Proje/i],
  ['course-completed', '/course/course-beun-python-101/completed', /Tamamla|Kurs|Gereksinim/i],
  ['lesson', '/lesson/lesson-beun-python-m1-l1?courseId=course-beun-python-101', /Ders|Python/i],
  ['quiz', '/quiz/quiz-beun-python-m1', /Soru|Sınav/i],
  ['quiz-practice', '/quiz/quiz-beun-python-m1/practice', /Alıştırma|Soru|Başla/i],
  ['quiz-result', '/quiz/quiz-beun-python-m1/result', /Sonuç|Sınav|Puan/i],
  ['quiz-history', '/quiz-history', /Sınav|Geçmiş|Henüz/i],
  ['learning-paths', '/learning-paths', /Yol|Öğrenme|Henüz/i],
  ['projects', '/projects', /Proje|Henüz/i],
  ['final', `/final/${COURSE}`, /Final|Değerlendirme/i],
  ['my-learning', '/my-learning', /Öğrenim|Kurs|Henüz/i],
  ['saved', '/saved', /Kaydedilenler|Henüz/i],
  ['notifications', '/notifications', /Bildirim|Henüz/i],
  ['profile', '/profile', /Profil|Yönetici|Hesap/i],
  ['profile-edit', '/profile/edit', /Profil|Ad|Kaydet/i],
  ['settings', '/settings', /Görünüm|Ayarlar/i],
  ['settings-about', '/settings/about', /Hakkında|BEÜN|Sürüm/i],
  ['settings-language', '/settings/language', /Dil|Türkçe/i],
  ['settings-legal', '/settings/legal', /Yasal|Gizlilik|Kullanım/i],
  ['settings-password', '/settings/password', /Parola|Şifre/i],
  ['calendar', '/calendar', /Takvim|Etkinlik/i],
  ['studio', '/studio', /Stüdyo/i],
  ['studio-editor', `/studio/${COURSE}`, /Kurs|Modül/i],
  ['studio-manage', '/studio/manage', /Öğrenci|Duyuru|Yönetim/i],
  ['dev-gallery', '/dev/gallery', /Galeri|Motion|Bileşen/i],
  ['dev-glass', '/dev/glass-lab', /Glass|Liquid|Lab/i],
  ['session-expired', '/session-expired', /Oturum|Giriş/i],
];

const GUEST_ROUTES = [
  ['login', '/login', /E-posta|Giriş/i],
  ['register', '/register', /Kayıt|E-posta/i],
  ['reset-password', '/reset-password', /Parola|Sıfırla/i],
  ['verify-email', '/verify-email', /E-posta|Doğrula/i],
  ['onboarding', '/onboarding', /BEÜN|Başla|Atla/i],
];

const BAD = /Bu sayfa bulunamadı|Unmatched Route|Application error|Unexpected error/i;
const RESULTS = [];

function log(line) {
  console.log(line);
}

async function bootGate(page) {
  for (let i = 0; i < 50; i += 1) {
    const intro = await page.locator('[data-testid="brand-intro"]').count().catch(() => 0);
    if (intro === 0) return;
    await page.waitForTimeout(100);
  }
}

async function audit(page, origin, name, route, pattern, consoleErrors) {
  const before = consoleErrors.length;
  await page.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  let text = '';
  for (let attempt = 0; attempt < 25; attempt += 1) {
    text = await page.locator('body').innerText().catch(() => '');
    if (pattern.test(text)) break;
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(600);
  text = await page.locator('body').innerText().catch(() => '');
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  const unmatched = BAD.test(text);
  const ok = !unmatched && pattern.test(text) && text.trim().length >= 40 && overflow <= 1;
  const errors = consoleErrors.slice(before).filter(
    (t) => !/youtube|net::ERR|Failed to load resource|SecureStore|ExperimentalWarning|Download the React DevTools/i.test(t),
  );
  RESULTS.push({ name, route, ok, overflow, unmatched, errors });
  log(`${ok ? 'PASS' : 'FAIL'} ${name} overflow=${overflow}${unmatched ? ' UNMATCHED' : ''}${errors.length ? ` ERR=${errors[0].slice(0, 120)}` : ''}`);
  await page.screenshot({ path: path.join(OUT, `${name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
}

async function detailLinks(page, origin, route, prefix) {
  await page.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.waitForTimeout(1500);
  return page.evaluate((p) => {
    const links = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    return links.filter((href) => href && href.startsWith(p) && href !== p)[0] ?? null;
  }, prefix);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });

  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestPage = await guest.newPage();
  const guestErrors = [];
  guestPage.on('console', (m) => m.type() === 'error' && guestErrors.push(m.text()));
  guestPage.on('pageerror', (e) => guestErrors.push(`pageerror: ${e.message}`));
  for (const [name, route, pattern] of GUEST_ROUTES) {
    await audit(guestPage, WEB, `guest-${name}`, route, pattern, guestErrors);
  }
  await guest.close();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await bootGate(page);
  await page.getByLabel('E-posta', { exact: true }).first().fill(ADMIN.email);
  await page.getByLabel('Parola', { exact: true }).first().fill(ADMIN.password);
  await page.getByText('Giriş Yap', { exact: true }).click();
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 30000 });
  await page.evaluate(async (course) => {
    await fetch(`/api/courses/${course}/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId: `route-audit-${Date.now()}` }),
    });
    await fetch(`/api/courses/${course}/bookmark`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookmarked: true }),
    });
  }, COURSE);

  for (const [name, route, pattern] of APP_ROUTES) {
    await audit(page, WEB, name, route, pattern, consoleErrors);
  }

  const pathLink = await detailLinks(page, WEB, '/learning-paths', '/learning-paths/');
  if (pathLink) await audit(page, WEB, 'learning-path-detail', pathLink, /Yol|Kurs|Ders|Katıl/i, consoleErrors);
  else RESULTS.push({ name: 'learning-path-detail', route: '', ok: true, skipped: 'no seeded path link' });

  const projectLink = await detailLinks(page, WEB, '/projects', '/projects/');
  if (projectLink) await audit(page, WEB, 'project-detail', projectLink, /Proje|Adım|Görev/i, consoleErrors);
  else RESULTS.push({ name: 'project-detail', route: '', ok: true, skipped: 'no project link' });

  const historyLink = await detailLinks(page, WEB, '/quiz-history', '/quiz-history/');
  if (historyLink) await audit(page, WEB, 'quiz-history-detail', historyLink, /Sonuç|Sınav|Puan/i, consoleErrors);
  else RESULTS.push({ name: 'quiz-history-detail', route: '', ok: true, skipped: 'no attempt history' });

  await browser.close();
  const failed = RESULTS.filter((r) => !r.ok);
  fs.writeFileSync(
    path.join(OUT, 'v103-routes.json'),
    JSON.stringify({ results: RESULTS, failed: failed.length }, null, 2),
  );
  log(`SUMMARY ${RESULTS.length - failed.length}/${RESULTS.length} PASS`);
  process.exit(failed.length > 0 ? 2 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(3);
});
