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

  await page.goto(`${WEB}/explore?category=python-programlama`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="explore-view-toggle"]').waitFor({ state: 'visible', timeout: 45000 });
  await page.getByText('Python Programlamaya Giriş', { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 });
  console.log('PASS category-enter');
  await page.screenshot({ path: path.join(__dirname, 'screens', 'explore-filter-before.png') });

  await page.locator('[data-testid="explore-filter-button"]').click();
  await page.locator('[data-testid="filter-difficulty-intermediate"]').waitFor({ state: 'visible', timeout: 20000 });
  await page.screenshot({ path: path.join(__dirname, 'screens', 'explore-filter-sheet.png') });
  await page.locator('[data-testid="filter-difficulty-intermediate"]').click();
  await page.locator('[data-testid="filter-apply-button"]').click();
  await page.waitForTimeout(800);
  await page.locator('[data-testid="explore-sort-button"]').click();
  await page.locator('[data-testid="explore-sort-title"]').waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('[data-testid="explore-sort-title"]').click();
  await page.waitForTimeout(1200);
  console.log(`PASS filter-apply url=${page.url()}`);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="explore-filter-button"]').waitFor({ state: 'visible', timeout: 45000 });
  const count = await page.locator('[data-testid="explore-filter-count"]').count();
  console.log(`${count > 0 ? 'PASS' : 'FAIL'} filter-persist count=${count} url=${page.url()}`);
  await page.screenshot({ path: path.join(__dirname, 'screens', 'explore-filter-after.png') });

  await page.locator('[data-testid="explore-filter-button"]').click();
  await page.locator('[data-testid="filter-clear-button"]').click();
  await page.waitForTimeout(1000);
  const clearedCount = await page.locator('[data-testid="explore-filter-count"]').count();
  console.log(`${clearedCount === 0 ? 'PASS' : 'FAIL'} filter-clear url=${page.url()}`);

  await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Kategoriler', { exact: true }).first().waitFor({ state: 'visible', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(800);
  const body = await page.locator('body').innerText();
  const hasGreeting = /Merhaba/i.test(body);
  console.log(`${hasGreeting ? 'FAIL' : 'PASS'} home-no-greeting`);
  await page.screenshot({ path: path.join(__dirname, 'screens', 'home-no-greeting.png') });

  const relevant = errors.filter((text) => !/youtube|net::ERR|Failed to load resource|SecureStore/i.test(text));
  console.log(relevant.length ? `FAIL console ${relevant.slice(0, 3).join(' | ')}` : 'PASS console');
  await browser.close();
  process.exit(relevant.length || hasGreeting || count === 0 || clearedCount !== 0 ? 2 : 0);
})().catch((error) => { console.error(error); process.exit(3); });