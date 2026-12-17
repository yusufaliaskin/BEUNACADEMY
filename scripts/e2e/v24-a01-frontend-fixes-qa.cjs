'use strict';

/**
 * V24 Wave 4 (A01) — real-browser proof for the frontend fixes.
 *
 * Safety posture (identical to the Wave 2B harness):
 *  - The Supabase origin is a LOOPBACK fixture (http://localhost:54321). Nothing
 *    listens there, so a missing route mock fails loudly instead of ever
 *    reaching the hosted project. No hosted read or write, no hosted account.
 *  - Every /auth/v1, /rest/v1 and /functions/v1 request is fulfilled locally.
 *  - Only Cloudflare's official "always passes" interactive TEST site key
 *    (1x00000000000000000000AA) is used; no secret key exists anywhere.
 *
 * Usage: node scripts/e2e/v24-a01-frontend-fixes-qa.cjs [enabled|disabled] [chromium|firefox|webkit]
 * The engine argument is optional and defaults to chromium, so the earlier
 * one-argument call form keeps working.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolvePlaywright } = require('./playwright-resolver.cjs');

const root = path.resolve(__dirname, '../..');
const mode = process.argv[2] === 'enabled' ? 'enabled' : 'disabled';
const ENGINES = ['chromium', 'firefox', 'webkit'];
const engine = ENGINES.includes(process.argv[3]) ? process.argv[3] : 'chromium';
const WEB_PORT = Number(process.env.BEUN_QA_PORT || 19007 + ENGINES.indexOf(engine));
const ORIGIN = `http://localhost:${WEB_PORT}`;
const BACKEND = 'http://localhost:54321';
const TEST_SITE_KEY = '1x00000000000000000000AA';
const USER_ID = 'qa-fixture-user-0002';
const EMAIL = 'qa-fixture@invalid.local';
const PHRASE = 'HESABIMI SIL';
const PASSWORD = 'gizli1234';
const OUT = path.join(root, 'artifacts', 'verification', 'v24-a01-w4');
const STORAGE_KEY = 'sb-localhost-auth-token';

fs.mkdirSync(OUT, { recursive: true });
const log = (...args) => console.log(`[v24-a01-w4:${engine}:${mode}]`, ...args);

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

const anonKey = 'sb_publishable_QAfixture0000000000000000';

const nowSec = Math.floor(Date.now() / 1000);
const accessToken = [
  b64url({ alg: 'none', typ: 'JWT' }),
  b64url({
    aud: 'authenticated',
    exp: nowSec + 3600,
    iat: nowSec,
    iss: BACKEND,
    role: 'authenticated',
    session_id: 'qa-fixture',
    sub: USER_ID,
  }),
  'fixture',
].join('.');

const storedSession = {
  access_token: accessToken,
  token_type: 'bearer',
  refresh_token: 'qa-fixture-refresh',
  expires_in: 3600,
  expires_at: nowSec + 3600,
  user: {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: EMAIL,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { sub: USER_ID },
    identities: [{ id: 'identity-fixture-1', provider: 'email' }],
    created_at: new Date(nowSec * 1000).toISOString(),
    last_sign_in_at: new Date(nowSec * 1000).toISOString(),
    confirmed_at: new Date(nowSec * 1000).toISOString(),
    email_confirm: true,
  },
};

function startDevServer() {
  const env = {
    ...process.env,
    EXPO_NO_TELEMETRY: '1',
    CI: '1',
    EXPO_PUBLIC_APP_ENV: 'development',
    EXPO_PUBLIC_SUPABASE_URL: BACKEND,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
    // No manual erasure address is published, so the UI must show the draft
    // state and must not render a dead link.
    EXPO_PUBLIC_MANUAL_DELETION_REQUEST_EMAIL: '',
  };
  if (mode === 'enabled') env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = TEST_SITE_KEY;
  else delete env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;

  const child = spawn(
    process.execPath,
    [require.resolve('expo/bin/cli'), 'start', '--web', '--port', String(WEB_PORT)],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false },
  );
  const buffer = [];
  child.stdout.on('data', (chunk) => buffer.push(String(chunk)));
  child.stderr.on('data', (chunk) => buffer.push(String(chunk)));
  return { child, buffer };
}

async function waitForServer(child, buffer, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`dev server exited early: ${buffer.join('').slice(-1500)}`);
    try {
      const res = await fetch(`${ORIGIN}/`);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`dev server did not become ready\n${buffer.join('').slice(-1500)}`);
}

function installBackendMocks(context, captured) {
  context.route(`${BACKEND}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    captured.push({ method: request.method(), pathname, body: request.postData() || null });

    if (pathname.startsWith('/auth/v1/')) {
      if (pathname === '/auth/v1/user' || pathname === '/auth/v1/logout') {
        return route.fulfill({ status: 200, json: pathname === '/auth/v1/user' ? storedSession.user : {} });
      }
      if (pathname === '/auth/v1/token') {
        return route.fulfill({ status: 200, json: storedSession });
      }
      return route.fulfill({ status: 400, json: { error_code: 'mocked', message: 'fixture' } });
    }

    if (pathname === '/functions/v1/account-delete') {
      // The deployed Edge Function answers 502 REAUTH_CAPTCHA_REQUIRED when the
      // re-auth step demands a challenge the client version cannot present.
      return route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'REAUTH_CAPTCHA_REQUIRED',
            message: 'Kimlik doğrulama için güvenlik doğrulaması gerekli.',
          },
        }),
      });
    }

    if (pathname.startsWith('/rest/v1/')) {
      return route.fulfill({
        status: 200,
        body: '[]',
        headers: {
          'content-type': 'application/json',
          'content-profile': 'application/json',
          'prefer-count': 'exact',
        },
      });
    }

    return route.fulfill({ status: 200, json: {} });
  });
}

async function main() {
  const playwright = resolvePlaywright();
  if (!playwright) throw new Error('Playwright could not be resolved.');

  let child;
  let buffer = [];
  const failures = [];
  const evidence = { mode, engine, siteKey: mode === 'enabled' ? TEST_SITE_KEY : null, checks: [] };

  const check = (name, ok, detail) => {
    evidence.checks.push({
      name,
      ok: Boolean(ok),
      detail: detail === undefined ? null : String(detail).slice(0, 400),
    });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ` :: ${String(detail).slice(0, 240)}` : ''}`);
    if (!ok) failures.push(name);
  };

  const serverLog = path.join(OUT, `dev-server-${engine}-${mode}.log`);
  let browser;

  try {
    const server = startDevServer();
    child = server.child;
    buffer = server.buffer;
    await waitForServer(child, buffer);
    fs.writeFileSync(serverLog, buffer.join(''));

    browser = await playwright[engine].launch({ headless: true });
    // `isMobile`/`hasTouch` are Chromium-only in Playwright; asking for them on
    // Firefox or WebKit throws before the run starts.
    const contextOptions = {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
      ...(engine === 'chromium' ? { isMobile: true, hasTouch: true } : {}),
    };
    const context = await browser.newContext(contextOptions);

    const captured = [];
    const external = [];
    const consoleErrors = [];
    // `weberror` is a context-level Chromium event; the page-level listeners
    // below cover every engine.
    if (engine === 'chromium') {
      context.on('weberror', (error) => consoleErrors.push(String(error.error()).slice(0, 200)));
    }
    await installBackendMocks(context, captured);
    context.on('request', (request) => {
      const url = request.url();
      // A blob: URL minted by the captcha provider has no hostname of its own;
      // the inner origin decides whether it is loopback or the challenge host.
      const inner = url.startsWith('blob:') ? url.slice('blob:'.length) : url;
      let host = '';
      try {
        host = new URL(inner).hostname;
      } catch {
        host = '';
      }
      if (!['localhost', '127.0.0.1'].includes(host) && host !== 'challenges.cloudflare.com') {
        external.push(url);
      }
    });

    await context.addInitScript(
      ([key, value]) => {
        try {
          localStorage.setItem(key, value);
        } catch {}
      },
      [STORAGE_KEY, JSON.stringify(storedSession)],
    );

    const page = await context.newPage();
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${String(error.message).slice(0, 200)}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`console: ${msg.text().slice(0, 200)}`);
    });

    // ---- 1. Reset password surface ------------------------------------------------
    await page.goto(`${ORIGIN}/reset-password`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    const resetWidget = page.locator('[data-testid="reset-password-turnstile"]');
    await page.locator('input').first().waitFor({ state: 'visible', timeout: 180_000 });
    check('reset-password screen renders', true);

    if (mode === 'enabled') {
      const widgetVisible = await resetWidget.isVisible().catch(() => false);
      check('reset-password renders the CAPTCHA widget', widgetVisible);

      await page.locator('input').first().fill(EMAIL);
      await page.getByRole('button', { name: 'Sıfırlama Bağlantısı Gönder' }).click();
      const captchaMessage = page.getByText('Güvenlik doğrulamasını tamamlayın.');
      await captchaMessage.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
      check('reset-password blocks the request until the challenge is solved', await captchaMessage.isVisible().catch(() => false));
      await page.screenshot({ path: path.join(OUT, `reset-password-${engine}-${mode}.png`), fullPage: true });
    } else {
      check('no CAPTCHA widget without a site key', !(await resetWidget.isVisible().catch(() => false)));
    }

    // ---- 2. Settings surface: manual erasure channel ------------------------------
    await page.goto(`${ORIGIN}/settings`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    const settingsChannel = page.locator('[data-testid="settings-manual-deletion-channel"]');
    await settingsChannel.waitFor({ state: 'visible', timeout: 180_000 });
    check('settings shows the manual erasure channel', true);
    check(
      'settings marks the channel as a draft awaiting institutional approval',
      await settingsChannel.getByText('Taslak — kurumsal onay bekliyor').isVisible().catch(() => false),
    );
    check(
      'settings renders no action link while no address is published',
      (await page.locator('[data-testid="settings-manual-deletion-channel-action"]').count()) === 0,
    );
    await page.screenshot({ path: path.join(OUT, `settings-channel-${engine}-${mode}.png`), fullPage: true });

    // ---- 3. Privacy surface: manual erasure channel -------------------------------
    await page.goto(`${ORIGIN}/settings/privacy`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    const privacyChannel = page.locator('[data-testid="privacy-manual-deletion-channel"]');
    await privacyChannel.waitFor({ state: 'visible', timeout: 180_000 });
    check('privacy shows the manual erasure channel', true);
    await page.screenshot({ path: path.join(OUT, `privacy-channel-${engine}-${mode}.png`), fullPage: true });

    // ---- 4. Delete dialog: mapped Edge error --------------------------------------
    await page.goto(`${ORIGIN}/settings`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    await page.locator('[data-testid="settings-delete-account-row"]').click();
    const dialog = page.locator('[data-testid="delete-account-dialog"]');
    await dialog.waitFor({ state: 'visible', timeout: 30_000 });
    check('delete dialog opens', true);

    if (mode === 'disabled') {
      await page.locator('[aria-label="Mevcut Parola"]').fill(PASSWORD);
      await page.locator('[aria-label="Hesap Silme Onay İfadesi"]').fill(PHRASE);
      await page.getByRole('button', { name: 'Silme Talebi Gönder' }).click();

      const mappedMessage = page.getByText(
        'Kimlik doğrulama için güvenlik doğrulaması gerekli. Uygulamayı güncelleyip tekrar deneyin.',
      );
      await mappedMessage.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
      check('REAUTH_CAPTCHA_REQUIRED surfaces the app-update instruction', await mappedMessage.isVisible().catch(() => false));

      const dialogChannel = page.locator('[data-testid="delete-account-manual-deletion-channel"]');
      check('the failed deletion surfaces the manual erasure channel', await dialogChannel.isVisible().catch(() => false));
      await page.screenshot({ path: path.join(OUT, `delete-error-${engine}-${mode}.png`), fullPage: true });
    }

    const hostedTouch = external.filter((url) => !/expo\.dev|localhost|127\.0\.0\.1/.test(url));
    check('no hosted Supabase traffic (only loopback + Cloudflare)', hostedTouch.length === 0, hostedTouch.slice(0, 3).join(' | '));
    evidence.consoleErrors = consoleErrors.slice(0, 12);
  } catch (error) {
    check('harness completed', false, `${error && error.name}: ${String(error && error.message).slice(0, 300)}`);
    fs.writeFileSync(path.join(OUT, `error-${engine}-${mode}.txt`), String((error && error.stack) || error));
  } finally {
    fs.writeFileSync(serverLog, buffer.join(''), { flag: 'a' });
    if (browser) await browser.close().catch(() => undefined);
    if (child && child.exitCode === null) child.kill(process.platform === 'win32' ? 'SIGTERM' : 'SIGKILL');
    evidence.failures = failures;
    fs.writeFileSync(path.join(OUT, `evidence-${engine}-${mode}.json`), JSON.stringify(evidence, null, 2));
    log(`exit-summary failures=${failures.length}`);
    process.exitCode = failures.length === 0 ? 0 : 1;
  }
}

main();
