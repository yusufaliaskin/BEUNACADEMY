/* Throwaway interaction probe: real typing + password reveal on /login. */
const path = require('node:path');
const fs = require('node:fs');
const PW = 'C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/playwright';
const { chromium } = require(PW);
const ORIGIN = process.env.APP_ORIGIN || 'http://localhost:18082';
const OUT = path.resolve(__dirname, '../../artifacts/design/v85/interactions');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const vp of [{ name: 'mobile', width: 390, height: 844 }, { name: 'tablet', width: 834, height: 1112 }]) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: 'light' });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.goto(ORIGIN + '/login', { waitUntil: 'networkidle', timeout: 120000 });
    await page.waitForTimeout(1500);

    const email = page.getByPlaceholder('ornek@beun.edu.tr').first();
    await email.click();
    await email.fill('kullanici@beun.edu.tr');
    await page.keyboard.press('Tab');
    const pwd = page.getByPlaceholder('Parolanızı girin').first();
    await pwd.fill('GucluParola123');

    // Reveal toggle: the password field should switch to a visible text input.
    const typeBefore = await pwd.getAttribute('type');
    const reveal = page.getByRole('button', { name: 'Parolayı göster' }).first();
    let typeAfter = 'n/a';
    try {
      await reveal.click({ timeout: 4000 });
      await page.waitForTimeout(300);
      typeAfter = await pwd.getAttribute('type');
    } catch (e) {
      typeAfter = 'reveal-missing';
    }

    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
    await page.screenshot({ path: path.join(OUT, `login.filled.${vp.name}.png`), fullPage: true });
    results.push({ vp: vp.name, typeBefore, typeAfter, overflow, consoleErrors: errors.slice(0, 8), emailFilled: await email.inputValue() });
    await context.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'interactions.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
