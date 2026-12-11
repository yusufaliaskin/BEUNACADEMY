/* Throwaway functional probe for public flows (no auth/network submissions). */
const path = require('node:path');
const fs = require('node:fs');
const PW = 'C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/playwright';
const { chromium } = require(PW);
const ORIGIN = process.env.APP_ORIGIN || 'http://localhost:18082';
const OUT = path.resolve(__dirname, '../../artifacts/design/v85/functional');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, cond, detail) { results.push({ name, pass: Boolean(cond), detail: detail ?? null }); }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  // 1) Login: primary CTA disabled when empty, enabled once both fields filled.
  await page.goto(ORIGIN + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1200);
  const loginBtn = page.getByRole('button', { name: 'Giriş Yap' }).first();
  const disabledEmpty = await loginBtn.isDisabled().catch(() => null);
  check('login CTA disabled when empty', disabledEmpty === true, `disabled=${disabledEmpty}`);
  await page.getByPlaceholder('ornek@beun.edu.tr').first().fill('a@b.co');
  await page.getByPlaceholder('Parolanızı girin').first().fill('secret123');
  const disabledFilled = await loginBtn.isDisabled().catch(() => null);
  check('login CTA enabled when filled', disabledFilled === false, `disabled=${disabledFilled}`);

  // 2) Explore guard -> "Giriş ekranına git" navigates to /login.
  await page.goto(ORIGIN + '/explore', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1200);
  const guardVisible = await page.getByText('Giriş gerekli').first().isVisible().catch(() => false);
  check('explore shows auth guard', guardVisible === true);
  await page.getByRole('button', { name: 'Giriş ekranına git' }).first().click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const urlAfter = page.url();
  check('guard CTA routes to /login', /\/login\b/.test(urlAfter), urlAfter);

  // 3) Legal doc "Geri Dön" navigates back (leaves the legal not-found screen).
  await page.goto(ORIGIN + '/legal/privacy', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1200);
  const backBtn = page.getByRole('button', { name: 'Geri Dön' }).first();
  const hasBack = await backBtn.isVisible().catch(() => false);
  check('legal empty state exposes Geri Dön', hasBack === true);
  if (hasBack) {
    await backBtn.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const stillOnLegal = /\/legal\/privacy\b/.test(page.url());
    check('legal Geri Dön leaves the screen', stillOnLegal === false, page.url());
  }

  // 4) Reset password: submitting empty shows inline validation, not a network call.
  await page.goto(ORIGIN + '/reset-password', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }).first().click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  const resetError = await page.getByText('Lütfen e-posta adresinizi girin.').first().isVisible().catch(() => false);
  check('reset empty submit shows inline validation', resetError === true);

  // 5) Register: mismatched passwords surface a client-side error and stay on /register.
  await page.goto(ORIGIN + '/register', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1000);
  await page.getByPlaceholder('Adınız').first().fill('Deniz');
  await page.getByPlaceholder('Soyadınız').first().fill('Yılmaz');
  await page.getByPlaceholder('ornek@beun.edu.tr').first().fill('deniz@beun.edu.tr');
  await page.getByPlaceholder('En az 8 karakter').first().fill('parola123');
  await page.getByPlaceholder('Parolanızı tekrar girin').first().fill('farkli456');
  await page.getByRole('button', { name: 'Kayıt Ol' }).first().click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  const mismatch = await page.getByText('Parolalar eşleşmiyor.').first().isVisible().catch(() => false);
  check('register mismatched passwords shows error', mismatch === true);
  check('register stays on /register after invalid submit', /\/register\b/.test(page.url()), page.url());

  check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'functional.json'), JSON.stringify(results, null, 2));
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
  const failed = results.filter((r) => !r.pass).length;
  console.log('FAILED=' + failed);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
