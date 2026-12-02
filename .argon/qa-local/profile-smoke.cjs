#!/usr/bin/env node
'use strict';
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('E-posta', { exact: true }).first().fill('admin@beun.local');
  await page.getByLabel('Parola', { exact: true }).first().fill('BeunAdmin!2026');
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).first().click();
  await page.waitForTimeout(2500);

  await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Profili Düzenle', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 });
  await page.getByText('Profili Düzenle', { exact: true }).first().click();
  await page.locator('[data-testid="edit-profile-screen"]').first().waitFor({ state: 'visible', timeout: 30000 });
  const nameInput = page.getByLabel('Görünen Ad', { exact: true }).first();
  await nameInput.fill('Deniz Yılmaz');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).first().click();
  await page.getByText('Profil kaydedildi.', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  console.log('PASS edit-save');

  await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Deniz Yılmaz', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 });
  console.log('PASS profile-persist');
  await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Merhaba, Deniz', { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 });
  console.log('PASS home-greeting');

  await page.goto(`${WEB}/profile/edit`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="edit-profile-screen"]').first().waitFor({ state: 'visible', timeout: 30000 });
  await page.getByLabel('Görünen Ad', { exact: true }).first().fill('BEÜN Yönetici');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).first().click();
  await page.getByText('Profil kaydedildi.', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.goto(`${WEB}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByText('BEÜN Yönetici', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 });
  console.log('PASS profile-restore');

  const relevant = errors.filter((text) => !/youtube|net::ERR|Failed to load resource|SecureStore/i.test(text));
  console.log(relevant.length ? `FAIL console ${relevant.slice(0, 3).join(' | ')}` : 'PASS console');
  await browser.close();
  process.exit(relevant.length ? 2 : 0);
})().catch((error) => { console.error(error); process.exit(3); });