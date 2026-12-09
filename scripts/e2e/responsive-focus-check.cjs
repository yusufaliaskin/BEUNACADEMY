/* Focused 320px home render check. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const WEB = process.env.WEB_ORIGIN || 'http://localhost:18082';
const OUT = path.join(ROOT, 'artifacts', 'verification', 'responsive-focus');

function readEnv(file) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return {};
  return Object.fromEntries(fs.readFileSync(full, 'utf8').split(/\r?\n/)
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => { const i = line.indexOf('='); return [line.slice(0, i).trim(), line.slice(i + 1).trim()]; }));
}
const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local') };

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
  await page.getByLabel('E-posta', { exact: true }).fill(env.BEUN_QA_STUDENT_EMAIL);
  await page.getByLabel('Parola', { exact: true }).fill(env.BEUN_QA_STUDENT_PASSWORD);
  await page.getByRole('button', { name: 'Giriş Yap' }).click();
  await page.waitForURL(/\/home/, { timeout: 60000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
  await page.waitForTimeout(4000);

  for (const width of [390, 320, 360, 412]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${WEB}/home`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(3500);
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
    const overflow = await page.evaluate(() => ({
      doc: document.scrollingElement ? document.scrollingElement.scrollWidth : 0,
      client: document.scrollingElement ? document.scrollingElement.clientWidth : 0,
    }));
    await page.screenshot({ path: path.join(OUT, `home-${width}.png`) });
    console.log(
      overflow.doc > overflow.client + 1 ? 'FAIL' : 'PASS',
      `home-${width}`,
      `chars=${body.length}`,
      `overflow=${overflow.doc - overflow.client}`,
      body.slice(0, 90),
    );
  }
  await browser.close();
}
void main().catch((error) => { console.error('FAIL focus:crash', error.message); process.exitCode = 1; });
