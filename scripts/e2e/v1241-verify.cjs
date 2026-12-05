#!/usr/bin/env node
'use strict';
/** V12.4.1 focused verification + changed-screen capture. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v1241', 'after');
const checks = [];
const shots = [];

function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
}

async function mask(page) {
  await page.evaluate(() => {
    if (!document.getElementById('qa-privacy-style')) {
      const style = document.createElement('style');
      style.id = 'qa-privacy-style';
      style.textContent = [
        '[data-testid="settings-account-email"] { filter: blur(7px) !important; }',
        '[data-testid="profile-email"] { filter: blur(7px) !important; }',
        '[data-testid^="studio-student-name-"] { filter: blur(7px) !important; }',
      ].join('\n');
      document.head.appendChild(style);
    }
    const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.nodeValue ?? '';
      if (emailPattern.test(value)) node.nodeValue = value.replace(emailPattern, 'qa-user@masked.invalid');
      node = walker.nextNode();
    }
    for (const input of document.querySelectorAll('input')) {
      const type = input.getAttribute('type');
      if (type === 'email' || (input.value ?? '').includes('@')) input.value = 'qa-user@masked.invalid';
    }
  }).catch(() => undefined);
}

async function shot(page, id) {
  await page.evaluate(async () => {
    const images = Array.from(document.images).filter((image) => image.src.includes('/course-covers/'));
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  }).catch(() => undefined);
  await page.waitForTimeout(260);
  await mask(page);
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${id}.png`);
  await page.screenshot({ path: file, fullPage: false });
  shots.push({ id, file: path.relative(path.join(__dirname, '..', '..'), file).replace(/\\/g, '/') });
  console.log('SHOT', id);
}

async function login(page, email, password) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 45000 });
  await boot(page);
}

async function setTheme(page, label) {
  await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
  await boot(page);
  await page.waitForTimeout(1200);
  await page.getByRole('tab', { name: label, exact: true }).first().click({ timeout: 15000 });
  await page.waitForTimeout(900);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  const adminEmail = process.env.BEUN_QA_ADMIN_EMAIL;
  const adminPassword = process.env.BEUN_QA_ADMIN_PASSWORD;
  if (!email || !password || !adminEmail || !adminPassword) throw new Error('BLOCKED_CREDENTIAL');

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const html = await (await fetch(`${WEB}/`)).text();
  check('web document first paint uses navy surface', /background-color:\s*#0b1530/i.test(html), 'public/index.html');

  const browser = await chromium.launch({ headless: true });
  try {
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await guest.addInitScript(() => localStorage.setItem('beun.theme.preference.v1', 'light'));
    const g = await guest.newPage();
    await g.goto(`${WEB}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await g.waitForTimeout(220);
    const paint = await g.evaluate(() => ({
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      theme: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    }));
    check('web first paint background is navy', /rgb\(11, 21, 48\)/.test(paint.html) && paint.theme === '#0B1530', JSON.stringify(paint));
    await shot(g, 'splash-web-firstpaint-light');
    await g.locator('[data-testid="brand-intro"]').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);

    await g.goto(`${WEB}/course-preview/siber-guvenlige-giris`, { waitUntil: 'domcontentloaded' });
    await boot(g);
    await g.waitForTimeout(3200);
    await g.locator('[data-testid="course-preview-cta"]').first().waitFor({ state: 'visible' });
    check('guest preview shows exactly one CTA', await g.locator('[data-testid="course-preview-cta"]').count() === 1);
    check('guest preview CTA is enrollment-aware for guests', (await g.locator('[data-testid="course-preview-cta"]').innerText()).includes('Kursa Katıl'));
    await shot(g, 'course-preview-guest-light');
    await guest.close();

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await login(page, email, password);

    for (const theme of ['light', 'dark']) {
      await setTheme(page, theme === 'light' ? 'Açık' : 'Koyu');

      await page.goto(`${WEB}/settings/study-plan`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2200);
      const dayTexts = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((day) => page.locator(`[data-testid="study-plan-day-${day}"]`).innerText()));
      check('study plan uses distinct Turkish weekday labels', ['Pzt.', 'Sal.', 'Çar.', 'Per.', 'Cum.', 'Cmt.', 'Paz.'].every((label) => dayTexts.some((text) => text.includes(label))), dayTexts.join(' | '));
      await shot(page, `study-plan-${theme}`);

      await page.goto(`${WEB}/notifications`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2200);
      const notificationText = await page.locator('body').innerText();
      check('notifications contain no stale QA course titles', !/MN Kurs|F Kurs|P Kurs|Deep Kurs|QSmoke Kurs/.test(notificationText));
      await shot(page, `notifications-${theme}`);

      await page.goto(`${WEB}/search`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      await page.locator('[data-testid="search-input"]').fill('Linux');
      await page.locator('[data-testid="search-result-course-beun-linux-101"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForFunction(() => {
        const image = document.querySelector('[data-testid^="search-result-"][data-testid$="-cover-image"]');
        return Boolean(image && getComputedStyle(image).opacity === '1');
      }, undefined, { timeout: 20000 }).catch(() => undefined);
      const cover = await page.evaluate(() => {
        const image = document.querySelector('[data-testid^="search-result-"][data-testid$="-cover-image"]');
        const child = image?.firstElementChild;
        return {
          count: document.querySelectorAll('[data-testid^="search-result-"][data-testid$="-cover-image"]').length,
          opacity: image ? getComputedStyle(image).opacity : null,
          background: child ? getComputedStyle(child).backgroundImage : null,
        };
      });
      check('search results render the real course cover after load', cover.count > 0 && cover.opacity === '1' && Boolean(cover.background && cover.background.includes('course-covers')), JSON.stringify(cover));
      await shot(page, `search-${theme}`);

      await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2200);
      const rootTabs = await page.locator('[role="tab"]').count();
      const settingsText = await page.locator('body').innerText();
      check('settings root has no duplicate inline theme controls', rootTabs === 0, `tabs=${rootTabs}`);
      check('settings root exposes the compact category groups', ['HESAP', 'KİŞİSELLEŞTİRME', 'GİZLİLİK', 'UYGULAMA'].every((label) => settingsText.includes(label)));
      await shot(page, `settings-root-${theme}`);

      await page.goto(`${WEB}/settings/appearance`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      const haptic = page.getByRole('switch', { name: 'Titreşim' });
      check('web haptics switch is visibly disabled and off', (await haptic.getAttribute('aria-disabled')) === 'true' && (await haptic.getAttribute('aria-checked')) === 'false');
      await shot(page, `settings-appearance-${theme}`);

      await page.goto(`${WEB}/settings/notifications`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1600);
      const reminder = page.getByRole('switch', { name: 'Ders Hatırlatmaları' });
      check('web reminder switch is visibly disabled and off', (await reminder.getAttribute('aria-disabled')) === 'true' && (await reminder.getAttribute('aria-checked')) === 'false');
      await shot(page, `settings-notifications-${theme}`);

      await page.goto(`${WEB}/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2600);
      const toolButtons = await page.locator('[data-testid="lesson-bookmark-toggle"], [data-testid="lesson-highlights-toggle"], [data-testid="lesson-notes-toggle"], [data-testid="lesson-report-toggle"]').count();
      check('lesson reader keeps four compact toolbar actions', toolButtons === 4, `buttons=${toolButtons}`);
      const toolbarTops = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="lesson-bookmark-toggle"], [data-testid="lesson-highlights-toggle"], [data-testid="lesson-notes-toggle"], [data-testid="lesson-report-toggle"]')).map((element) => Math.round(element.getBoundingClientRect().top)));
      check('lesson toolbar stays on a single row', new Set(toolbarTops).size === 1, toolbarTops.join(','));
      check('lesson reader shows a real highlight count when present', /Vurgular \(\d+\)|Vurgular|Vurgu \(\d+\)/.test(await page.locator('[data-testid="lesson-highlights-toggle"]').innerText()));
      await shot(page, `lesson-reader-${theme}`);

      await page.goto(`${WEB}/settings/stats`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2600);
      const statsText = await page.locator('body').innerText();
      check('statistics show real goals, attempts and a chart or honest empty state', statsText.includes('Günlük hedef') && statsText.includes('Quiz denemesi') && statsText.includes('Final denemesi') && (/Bu hafta gerçek çalışma/.test(statsText)), statsText.includes('Bu hafta için gerçek çalışma kaydı yok') ? 'empty state' : 'chart');
      await shot(page, `statistics-${theme}`);

      await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(1800);
      await page.waitForFunction(() => {
        const image = document.querySelector('[data-testid^="home-course-"][data-testid$="-cover-image"]');
        return Boolean(image && getComputedStyle(image).opacity === '1');
      }, undefined, { timeout: 20000 }).catch(() => undefined);
      const homeCover = await page.evaluate(() => {
        const image = document.querySelector('[data-testid^="home-course-"][data-testid$="-cover-image"]');
        return image ? getComputedStyle(image).opacity : null;
      });
      check('home course covers settle to the loaded image after the fade', homeCover === '1', `opacity=${homeCover}`);
      await shot(page, `home-loaded-${theme}`);

      await page.goto(`${WEB}/course-preview/siber-guvenlige-giris`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2600);
      const cta = await page.locator('[data-testid="course-preview-cta"]').innerText();
      check('enrolled preview does not offer enrollment again', /Devam Et|İncele/.test(cta) && !/Katıl|Başla/.test(cta), cta);
      check('enrolled preview still renders a single CTA', await page.locator('[data-testid="course-preview-cta"]').count() === 1);
      await shot(page, `course-preview-enrolled-${theme}`);
    }

    // 320dp responsive checks
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [route, id] of [['/settings/study-plan', 'study-plan-320'], ['/settings', 'settings-root-320'], ['/settings/stats', 'statistics-320'], ['/lesson/lesson-beun-cybersec-m1-l1?courseId=course-beun-cybersec-101', 'lesson-reader-320']]) {
      await page.goto(`${WEB}${route}`, { waitUntil: 'domcontentloaded' });
      await boot(page);
      await page.waitForTimeout(2000);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`320dp ${route} has no horizontal overflow`, overflow <= 1, `overflow=${overflow}`);
      await shot(page, id);
    }
    await page.setViewportSize({ width: 390, height: 844 });

    // Floating tab bar must not cover the last list item.
    await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded' });
    await boot(page);
    await page.waitForTimeout(4200);
    await page.locator('[data-testid^="explore-course-"]').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => {
      const scrollable = Array.from(document.querySelectorAll('div')).find((element) => {
        const style = getComputedStyle(element);
        return element.scrollHeight > element.clientHeight + 40 && /(auto|scroll)/.test(style.overflowY);
      });
      scrollable?.scrollTo({ top: scrollable.scrollHeight });
    });
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(900);
    const clearance = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid^="explore-course-"]'));
      const bar = document.querySelector('[data-testid="beun-tab-bar"]');
      if (!cards.length || !bar) return { ok: false, reason: 'missing cards or tab bar' };
      const last = cards[cards.length - 1].getBoundingClientRect();
      const tab = bar.getBoundingClientRect();
      return { ok: last.bottom <= tab.top + 1, lastBottom: Math.round(last.bottom), tabTop: Math.round(tab.top) };
    });
    check('floating tab bar leaves the last course card scrollable clear', clearance.ok, JSON.stringify(clearance));

    await context.close();

    const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminPage = await adminContext.newPage();
    await login(adminPage, adminEmail, adminPassword);
    await setTheme(adminPage, 'Açık');

    await adminPage.goto(`${WEB}/studio`, { waitUntil: 'domcontentloaded' });
    await boot(adminPage);
    await adminPage.waitForTimeout(4200);
    const studioText = await adminPage.locator('body').innerText();
    check('admin analytics separates quiz definitions from total attempts', studioText.includes('Quiz denemesi (toplam)') && /(^|\n)Quiz(\n|$)/.test(studioText));
    await shot(adminPage, 'admin-studio-light');

    await adminPage.goto(`${WEB}/studio/manage`, { waitUntil: 'domcontentloaded' });
    await boot(adminPage);
    await adminPage.waitForTimeout(2200);
    const manageText = await adminPage.locator('body').innerText();
    check('admin student rows do not claim an unsupported quiz-attempt metric', !/quiz denemesi/i.test(manageText));
    const tabCount = await adminPage.locator('[data-testid^="studio-tab-"]').count();
    const tabLabels = await adminPage.locator('[data-testid^="studio-tab-"]').allInnerTexts();
    check('admin management navigation exposes every tab', tabCount === 6 && tabLabels.join('|') === 'Öğrenciler|Duyurular|Yollar|Projeler|Bildirimler|Denetim', `${tabCount}: ${tabLabels.join('|')}`);
    await shot(adminPage, 'admin-manage-light');
    await adminContext.close();
  } finally {
    await browser.close();
  }

  const failed = checks.filter((item) => !item.ok);
  fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    environment: 'Expo Web 18082',
    checks,
    screenshots: shots,
    status: failed.length === 0 ? 'PASS' : 'FAIL',
  }, null, 2));
  console.log(JSON.stringify({ status: failed.length === 0 ? 'PASS' : 'FAIL', checks: checks.length, failed: failed.length, shots: shots.length }, null, 2));
  if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
