#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = process.env.QA_WEB_ORIGIN || 'http://localhost:18081';
const OUT = path.join(__dirname, 'screens', 'audit');
const ALL = [
  ['home', '/home', /Kategoriler/i],
  ['explore', '/explore', /Python Programlama/i],
  ['search', '/search', /Kategoriler|Kurs adı/i],
  ['categories', '/categories', /Python Programlama/i],
  ['detail', '/course/python-temelleri', /Açıklama|Müfredat/i],
  ['preview', '/course-preview/python-temelleri', /Kursa Katıl|Önizleme/i],
  ['mylearning', '/my-learning', /Öğrenimim|Python/i],
  ['curriculum', '/course/course-beun-python-101/curriculum', /Modül|Ders/i],
  ['lesson-reading', '/lesson/lesson-beun-python-m1-l1?courseId=course-beun-python-101', /Ders|Python/i],
  ['lesson-video', '/lesson/lesson-beun-python-m1-l2?courseId=course-beun-python-101', /Ders|Sınav/i],
  ['quiz', '/quiz/quiz-beun-python-m1', /Soru|Quiz|Sınav/i],
  ['saved', '/saved', /Kaydedilenler/i],
  ['profile', '/profile', /Profil|Yönetici/i],
  ['settings', '/settings', /Görünüm|Ayarlar/i],
  ['studio', '/studio', /İçerik Stüdyosu/i],
  ['studio-editor', '/studio/course-beun-python-101', /Kurs Bilgileri|Modül/i],
];
const KEY = new Set(['home', 'explore', 'detail', 'lesson-video', 'quiz', 'studio-editor']);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const consoleErrors = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  const results = [];

  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('E-posta', { exact: true }).first().fill('admin@beun.local');
  await page.getByLabel('Parola', { exact: true }).first().fill('BeunAdmin!2026');
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).first().click();
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    await fetch('/api/courses/course-beun-python-101/enroll', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operationId: `audit-enroll-${Date.now()}` }),
    });
    await fetch('/api/courses/course-beun-python-101/bookmark', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookmarked: true }),
    });
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport);
    for (const [name, route, pattern] of ALL) {
      if (viewport.width !== 390 && !KEY.has(name)) continue;
      await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
      let text = '';
      for (let attempt = 0; attempt < 25; attempt += 1) {
        text = await page.locator('body').innerText().catch(() => '');
        if (pattern.test(text)) break;
        await page.waitForTimeout(800);
      }
      await page.waitForTimeout(1200);
      const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
      const notFound = /Bu sayfa bulunamadı|Unmatched Route/i.test(text);
      const ok = !notFound && pattern.test(text) && overflow <= 1;
      results.push({ viewport: viewport.width, name, ok, overflow, notFound });
      await page.screenshot({ path: path.join(OUT, `${viewport.width}-${name}.png`), fullPage: false }).catch(() => {});
      console.log(`${ok ? 'PASS' : 'FAIL'} ${viewport.width} ${name} overflow=${overflow}${notFound ? ' NOT_FOUND' : ''}`);
    }
  }

  const relevantErrors = consoleErrors.filter((text) => !/youtube|net::ERR|Failed to load resource|SecureStore|ExperimentalWarning/i.test(text));
  if (relevantErrors.length > 0) console.log(`CONSOLE ${relevantErrors.slice(0, 5).join(' | ')}`);
  fs.writeFileSync(path.join(__dirname, 'evidence', `visual-audit-${Date.now()}.json`), JSON.stringify({ results, relevantErrors }, null, 2));
  await browser.close();
  process.exit(results.some((result) => !result.ok) ? 2 : 0);
})().catch((error) => { console.error(error); process.exit(3); });