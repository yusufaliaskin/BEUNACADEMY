#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx', '705bc6b22212b352', 'node_modules', 'playwright'));

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18124';
const EMAIL = process.env.QA_EMAIL || 'admin@beun.local';
const PASSWORD = process.env.QA_PASSWORD || 'BeunAdmin!2026';
const OUT = path.join(__dirname, 'screens');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const results = [];
  const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const shot = async (name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});

  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('E-posta', { exact: true }).first().fill(EMAIL).catch(async () => {
    await page.locator('input[autocomplete="email"], input[type="email"]').first().fill(EMAIL);
  });
  await page.getByLabel('Parola', { exact: true }).first().fill(PASSWORD).catch(async () => {
    await page.locator('input[type="password"]').first().fill(PASSWORD);
  });
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).first().click();
  await page.waitForTimeout(2500);
  check('ADMIN-LOGIN', !/login/.test(new URL(page.url()).pathname), page.url());

  await page.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const studioVisible = await page.getByText('İçerik Stüdyosu', { exact: false }).first().isVisible().catch(() => false);
  const courseRows = await page.locator('text=Python Programlamaya Giriş').count();
  check('STUDIO-LIST', studioVisible && courseRows > 0, `courses=${courseRows}`);
  await shot('admin-studio-list');

  const stamp = Date.now();
  const smokeTitle = `Smoke Kurs ${stamp}`;
  const smokeSlug = `smoke-kurs-${stamp}`;
  await page.getByRole('button', { name: 'Yeni Taslak', exact: true }).first().click();
  await page.getByLabel('Kurs Başlığı', { exact: true }).first().fill(smokeTitle);
  await page.getByLabel('Kısa Ad (Slug)', { exact: true }).first().fill(smokeSlug);
  await page.locator('[data-testid="studio-create-draft-button"]').first().click();
  await page.getByText(smokeTitle, { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  const created = await page.getByText(smokeTitle, { exact: true }).count();
  check('ADMIN-CREATE', created > 0, smokeSlug);
  if (created > 0) {
    await page.getByText(smokeTitle, { exact: true }).first().click();
    await page.locator('[data-testid="studio-course-editor"]').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await page.getByRole('button', { name: 'Yayınla', exact: true }).first().click();
    await page.getByText('Yayında', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    const published = await page.getByText('Yayında', { exact: true }).count();
    check('ADMIN-PUBLISH', published > 0, 'editor badge');
    await page.goto(`${WEB}/course/${smokeSlug}`, { waitUntil: 'domcontentloaded' });
    await page.getByText(smokeTitle, { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    const inCatalog = await page.getByText(smokeTitle, { exact: false }).count();
    check('ADMIN-PUBLIC-VISIBLE', inCatalog > 0, `/course/${smokeSlug}`);
    await page.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await page.getByText('İçerik Stüdyosu', { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  }

  if (courseRows > 0) {
    await page.locator('text=Python Programlamaya Giriş').first().click();
    await page.waitForTimeout(2500);
    const editor = await page.locator('[data-testid="studio-course-editor"]').first().isVisible().catch(() => false);
    const modules = await page.getByText('Yeni Modül', { exact: true }).count();
    const quiz = await page.getByText('Basit Sınav', { exact: true }).count();
    check('STUDIO-EDITOR', editor && modules > 0 && quiz > 0, `editor=${editor} modules=${modules} quiz=${quiz}`);
    await shot('admin-studio-editor');
  } else {
    check('STUDIO-EDITOR', false, 'course row not found');
  }

  const bookmark = await page.evaluate(async () => {
    const response = await fetch('/api/courses/course-beun-python-101/bookmark', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookmarked: true }),
    });
    return response.status;
  });
  await page.goto(`${WEB}/saved`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Kaydedilenler', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await page.locator('[data-testid="saved-item-course-beun-python-101"]').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  const savedItem = await page.locator('[data-testid="saved-item-course-beun-python-101"]').first().isVisible().catch(() => false);
  check('SAVED-LOCAL', bookmark === 200 && savedItem, `http=${bookmark} item=${savedItem}`);
  await shot('saved-local');

  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Görünüm', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  const settings = await page.getByText('Görünüm', { exact: true }).count();
  const settingsError = await page.getByText('Ayarlar yüklenemedi', { exact: false }).count();
  check('SETTINGS-LOCAL', settings > 0 && settingsError === 0, `view=${settings}`);
  await shot('settings-local');

  await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Yönetici', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  const adminBadge = await page.getByText('Yönetici', { exact: true }).count();
  const studioLink = await page.getByText('İçerik Stüdyosu', { exact: true }).count();
  check('PROFILE-ADMIN', adminBadge > 0 && studioLink > 0, `admin=${adminBadge} studio=${studioLink}`);
  await shot('profile-admin');

  const relevantErrors = errors.filter((text) => !/youtube|net::ERR|Failed to load resource/i.test(text));
  check('CONSOLE-CLEAN', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '));

  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'evidence', `admin-smoke-${Date.now()}.json`), JSON.stringify({ results, errors }, null, 2));
  process.exit(results.some((result) => !result.ok) ? 2 : 0);
})().catch((error) => { console.error(error); process.exit(3); });