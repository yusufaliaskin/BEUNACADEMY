#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18127';
const routes = [
  ['/onboarding', /Geç|Atla|Devam|Başla/i],
  ['/login', /E-posta/i],
  ['/register', /E-posta/i],
  ['/home', /Ana Sayfa|Keşfet/i],
  ['/explore', /Keşfet|Kurs/i],
  ['/search', /Ara|Arama/i],
  ['/categories', /Kategori/i],
  ['/course-preview/python-temelleri', /Kursa Katıl|Önizleme/i],
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  let failed = 0;
  for (const [route, pattern] of routes) {
    await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
    let text = '';
    let notFound = false;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      text = await page.locator('body').innerText().catch(() => '');
      notFound = /Bu sayfa bulunamadı|Unmatched Route/i.test(text);
      if (notFound || pattern.test(text)) break;
      await page.waitForTimeout(1000);
    }
    const ok = !notFound && pattern.test(text);
    await page.waitForTimeout(2500);
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${route}${notFound ? ' NOT_FOUND' : ''}`);
    await page.screenshot({ path: path.join(__dirname, 'screens', `route-${route.replace(/[^a-z0-9]+/gi, '-')}.png`), fullPage: true }).catch(() => {});
  }
  const relevant = errors.filter((text) => !/youtube|net::ERR|Failed to load resource|SecureStore/i.test(text));
  if (relevant.length > 0) {
    failed += 1;
    console.log('FAIL console', relevant.slice(0, 3).join(' | '));
  } else {
    console.log('PASS console');
  }
  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'evidence', `routes-smoke-${Date.now()}.json`), JSON.stringify({ errors }, null, 2));
  process.exit(failed ? 2 : 0);
})().catch((error) => { console.error(error); process.exit(3); });