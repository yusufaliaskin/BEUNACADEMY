/* Throwaway design capture: real Chromium renders at mobile + tablet, light + dark. */
const path = require('node:path');
const fs = require('node:fs');
const PW = 'C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/playwright';
const { chromium } = require(PW);

const ORIGIN = process.env.APP_ORIGIN || 'http://localhost:18082';
const OUT = path.resolve(__dirname, '../../artifacts/design/v85');
fs.mkdirSync(OUT, { recursive: true });

const ROUTES = (process.env.ROUTES || '/login,/register,/reset-password,/explore,/legal/privacy').split(',');
const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 834, height: 1112 },
];

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const scheme of ['light', 'dark']) {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: scheme,
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
      for (const route of ROUTES) {
        const url = ORIGIN + route;
        let status = 'ok'; let overflow = 0; let bodyLen = 0;
        try {
          await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 });
          await page.waitForTimeout(2500);
          overflow = await page.evaluate(() => {
            const de = document.documentElement;
            return Math.max(0, de.scrollWidth - de.clientWidth);
          });
          bodyLen = (await page.evaluate(() => document.body.innerText || '')).length;
          const file = path.join(OUT, `${route.replace(/\//g, '_') || 'root'}.${vp.name}.${scheme}.png`);
          await page.screenshot({ path: file, fullPage: true });
          results.push({ route, vp: vp.name, scheme, status, overflow, bodyLen });
        } catch (e) {
          results.push({ route, vp: vp.name, scheme, status: 'ERR:' + e.message.slice(0, 80), overflow, bodyLen });
        }
      }
      results.push({ consoleErrors: consoleErrors.slice(0, 10), vp: vp.name, scheme });
      await context.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'capture.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
