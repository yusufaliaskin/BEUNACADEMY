'use strict';

/**
 * V24 Wave 2B — A01 real-browser proof for the account-deletion CAPTCHA.
 *
 * Safety posture:
 *  - The Supabase origin is a LOOPBACK fixture (http://localhost:54321). Nothing
 *    listens there, so a missing route mock fails loudly instead of ever
 *    reaching the hosted project. No hosted read or write, no hosted account.
 *  - Every /auth/v1, /rest/v1, /functions/v1 request is fulfilled locally.
 *  - Only Cloudflare's official "always passes" interactive TEST site key
 *    (1x00000000000000000000AA) is used; no secret key exists anywhere.
 *
 * Usage: node scripts/e2e/v24-delete-account-captcha-qa.cjs [enabled|disabled]
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolvePlaywright } = require('./playwright-resolver.cjs');

const root = path.resolve(__dirname, '../..');
const mode = process.argv[2] === 'disabled' ? 'disabled' : 'enabled';
const WEB_PORT = Number(process.env.BEUN_QA_PORT || 19006);
const ORIGIN = `http://localhost:${WEB_PORT}`;
const BACKEND = 'http://localhost:54321';
const TEST_SITE_KEY = '1x00000000000000000000AA';
const USER_ID = 'qa-fixture-user-0001';
const EMAIL = 'qa-fixture@invalid.local';
const PHRASE = 'HESABIMI SIL';
const OUT = path.join(root, 'artifacts', 'verification', 'v24-a01');
const STORAGE_KEY = 'sb-localhost-auth-token';

fs.mkdirSync(OUT, { recursive: true });
const log = (...args) => console.log(`[v24-delete-qa:${mode}]`, ...args);

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

// Public, non-privileged key fixture. `app.config.ts` requires the publishable
// shape; it is a made-up value and no live project can be reached with it
// (the origin is loopback and every request is fulfilled by the route mocks).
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
    identities: [],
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
  };
  // Only the enabled run carries a site key; the disabled run must behave exactly
  // like the shipped V23 build (no widget, no captchaToken key).
  if (mode === 'enabled') env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = TEST_SITE_KEY;
  else delete env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;

  const child = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--web', '--port', String(WEB_PORT)], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });
  const buffer = [];
  child.stdout.on('data', (chunk) => buffer.push(String(chunk)));
  child.stderr.on('data', (chunk) => buffer.push(String(chunk)));
  return { child, buffer };
}

async function waitForServer(child, buffer, timeoutMs = 240_000) {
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
      // Success keeps the dialog closed and shows the intake notice.
      return route.fulfill({ status: 200, json: { ok: true } });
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
  const evidence = { mode, siteKey: mode === 'enabled' ? TEST_SITE_KEY : null, checks: [] };

  const check = (name, ok, detail) => {
    evidence.checks.push({ name, ok: Boolean(ok), detail: detail === undefined ? null : String(detail).slice(0, 400) });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ` :: ${String(detail).slice(0, 240)}` : ''}`);
    if (!ok) failures.push(name);
  };

  const serverLog = path.join(OUT, `dev-server-${mode}.log`);
  let browser;

  try {
    const server = startDevServer();
    child = server.child;
    buffer = server.buffer;
    await waitForServer(child, buffer);
    fs.writeFileSync(serverLog, buffer.join(''));

    browser = await playwright.chromium.launch({ headless: true });
    const desktop = process.env.BEUN_QA_DESKTOP === '1';
    const context = await browser.newContext(
      desktop
        ? { viewport: { width: 1280, height: 900 } }
        : {
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 2,
            isMobile: true,
            hasTouch: true,
            reducedMotion: 'reduce',
          },
    );
    evidence.context = desktop ? 'desktop' : 'mobile-emulated';

    const captured = [];
    const external = [];
    const consoleErrors = [];
    context.on('weberror', (error) => consoleErrors.push(String(error.error()).slice(0, 200)));
    await installBackendMocks(context, captured);
    context.on('request', (request) => {
      const host = new URL(request.url()).hostname;
      if (!['localhost', '127.0.0.1'].includes(host) && host !== 'challenges.cloudflare.com') {
        external.push(request.url());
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
    await page.goto(`${ORIGIN}/settings`, { waitUntil: 'domcontentloaded', timeout: 180_000 });

    const deleteRow = page.locator('[data-testid="settings-delete-account-row"]');
    await deleteRow.waitFor({ state: 'visible', timeout: 180_000 });
    check('settings screen reachable with a mocked loopback session', true);

    await deleteRow.click();
    const dialog = page.locator('[data-testid="delete-account-dialog"]');
    await dialog.waitFor({ state: 'visible', timeout: 30_000 });
    check('delete dialog opens', true);

    const widget = page.locator('[data-testid="delete-account-turnstile"]');
    const widgetVisible = await widget.isVisible().catch(() => false);
    if (mode === 'enabled') {
      check('widget renders when the site key is set', widgetVisible);
    } else {
      check('no widget renders without a site key', !widgetVisible);
    }

    const phraseInput = page.locator('[aria-label="Hesap Silme Onay İfadesi"]');
    await phraseInput.waitFor({ state: 'visible', timeout: 20_000 });
    await phraseInput.fill(PHRASE);

    const confirm = page.getByRole('button', { name: 'Silme Talebi Gönder' });
    await confirm.waitFor({ state: 'visible', timeout: 20_000 });
    const disabledAttr = () => confirm.getAttribute('aria-disabled');

    if (mode === 'enabled') {
      const beforeSolve = await disabledAttr();
      check('confirm is blocked before the challenge is solved', beforeSolve === 'true', `aria-disabled=${beforeSolve}`);
      check('captcha hint is visible before solving', await page.locator('[data-testid="delete-account-captcha-hint"]').isVisible().catch(() => false));

      // Cloudflare's TEST sitekey renders the challenge without a visible
      // iframe; the authoritative DOM evidence is the injected response input.
      const frameBox = await page
        .locator('[data-testid="delete-account-turnstile"] iframe')
        .first()
        .boundingBox()
        .catch(() => null);
      const responseInput = page.locator('input[name="cf-turnstile-response"]');
      let challengeRendered = false;
      const frameDeadline = Date.now() + 45_000;
      while (Date.now() < frameDeadline && !challengeRendered) {
        challengeRendered = (await responseInput.count()) > 0 || Boolean(frameBox);
        if (!challengeRendered) await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      const widgetBox = await page.locator('[data-testid="delete-account-turnstile"]').boundingBox();
      check(
        'Cloudflare challenge rendered into the widget (iframe or response input)',
        challengeRendered,
        `iframe=${Boolean(frameBox)} inputCount=${await responseInput.count()}`,
      );
      evidence.tokenInputValue = await responseInput.first().getAttribute('value').catch(() => null);
      // Click the challenge area (interactive test widget), then the hidden
      // input carries the dummy token once the callback fires.
      const clickTarget = frameBox ?? widgetBox;
      if (clickTarget) {
        await page.mouse.click(clickTarget.x + 30, clickTarget.y + Math.min(30, clickTarget.height / 2));
      }

      // react-native-web only emits aria-disabled while the control is disabled,
      // so "enabled" means the attribute is absent or explicitly false.
      const isEnabled = async () => {
        const attr = await disabledAttr();
        return attr === null || attr === 'false';
      };
      let enabled = false;
      const deadline = Date.now() + 45_000;
      while (Date.now() < deadline && !enabled) {
        enabled = await isEnabled();
        if (!enabled) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      check('confirm unlocks after the solved test challenge', enabled, `aria-disabled=${await disabledAttr()}`);
      check('captcha hint disappears once solved', !(await page.locator('[data-testid="delete-account-captcha-hint"]').isVisible().catch(() => false)));
      check('widget shows no error state after solving', !(await page.locator('[data-testid="delete-account-turnstile-error"]').isVisible().catch(() => false)));
      evidence.iframeCount = await page.locator('iframe').count();
      await page.screenshot({ path: path.join(OUT, `delete-dialog-solved-${mode}.png`), fullPage: true });

      await confirm.click();
    } else {
      await page.screenshot({ path: path.join(OUT, `delete-dialog-solved-${mode}.png`), fullPage: true });
      const attr = await disabledAttr();
      check('confirm is usable without any challenge when disabled', attr === null || attr === 'false', `aria-disabled=${attr}`);
      await confirm.click();
    }

    // The Edge Function call is the observable submit payload.
    let invoke = null;
    const waitDeadline = Date.now() + 30_000;
    while (Date.now() < waitDeadline && !invoke) {
      invoke = captured.find((entry) => entry.pathname === '/functions/v1/account-delete');
      if (!invoke) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    check('account-delete Edge Function invoked locally', Boolean(invoke), invoke && invoke.body);

    if (invoke) {
      const body = JSON.parse(invoke.body || '{}');
      evidence.submitBodyKeys = Object.keys(body).sort();
      if (mode === 'enabled') {
        check('captchaToken forwarded to the Edge Function', typeof body.captchaToken === 'string' && body.captchaToken.length > 20, body.captchaToken && `${body.captchaToken.slice(0, 12)}…(${body.captchaToken.length} chars)`);
        check('confirmation phrase forwarded', body.confirmation === PHRASE, body.confirmation);
      } else {
        check('no captchaToken key when the CAPTCHA is disabled', !('captchaToken' in body), Object.keys(body).sort().join(','));
        check('confirmation phrase still forwarded', body.confirmation === PHRASE, body.confirmation);
      }
    }

    await page.waitForTimeout(1500);
    const notice = await page.getByText('Hesap silme talebiniz alındı').first().isVisible().catch(() => false);
    check('success notice shown after submit', notice);
    await page.screenshot({ path: path.join(OUT, `delete-dialog-after-submit-${mode}.png`), fullPage: true });

    const hostedTouch = external.filter((url) => !/expo\.dev|localhost|127\.0\.0\.1/.test(url));
    check('no hosted Supabase traffic (only loopback + Cloudflare)', hostedTouch.length === 0, hostedTouch.slice(0, 3).join(' | '));
    evidence.consoleErrors = consoleErrors.slice(0, 12);
  } catch (error) {
    check('harness completed', false, `${error && error.name}: ${String(error && error.message).slice(0, 300)}`);
    fs.writeFileSync(path.join(OUT, `error-${mode}.txt`), String((error && error.stack) || error));
  } finally {
    fs.writeFileSync(serverLog, buffer.join(''), { flag: 'a' });
    if (browser) await browser.close().catch(() => undefined);
    if (child && child.exitCode === null) child.kill(process.platform === 'win32' ? 'SIGTERM' : 'SIGKILL');
    evidence.failures = failures;
    fs.writeFileSync(path.join(OUT, `evidence-${mode}.json`), JSON.stringify(evidence, null, 2));
    log(`exit-summary failures=${failures.length}`);
    process.exitCode = failures.length === 0 ? 0 : 1;
  }
}

main();
