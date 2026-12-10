/* Focused 320px home render check. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const { diagnosticError } = require('./qa-diagnostics.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const WEB = process.env.WEB_ORIGIN || 'http://localhost:18082';
const OUT = path.join(ROOT, 'artifacts', 'verification', 'responsive-focus');
const motionMode = process.env.BEUN_AUDIT_MOTION === 'native' ? 'no-preference' : 'reduce';

function readEnv(file) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return {};
  return Object.fromEntries(fs.readFileSync(full, 'utf8').split(/\r?\n/)
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => { const i = line.indexOf('='); return [line.slice(0, i).trim(), line.slice(i + 1).trim()]; }));
}
const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local') };
const modalFocusEnabled = process.env.BEUN_AUDIT_MODAL_FOCUS === '1';

async function blockHostedWrites(context) {
  const backendOrigin = env.EXPO_PUBLIC_SUPABASE_URL ? new URL(env.EXPO_PUBLIC_SUPABASE_URL).origin : null;
  if (!backendOrigin) throw new Error('Supabase URL is unavailable for write protection.');
  await context.route('**/*', (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== backendOrigin) return route.continue();
    const method = route.request().method().toUpperCase();
    if (requestUrl.pathname === '/auth/v1/token' && method === 'POST') return route.continue();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return route.continue();
    return route.fulfill({ status: 403, contentType: 'application/json', body: '{"code":"AUDIT_WRITE_BLOCKED"}' });
  });
}

async function runModalFocus(page, setStage, motion) {
  setStage('open-explore');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${WEB}/explore`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForSelector('[data-testid="tab-slot-explore"]', { timeout: 30000 });
  const filterTrigger = page.getByTestId('explore-filter-button');
  setStage('wait-for-filter-trigger');
  await filterTrigger.waitFor({ state: 'visible', timeout: 10000 });
  setStage('focus-filter-trigger');
  await filterTrigger.focus();
  const triggerFocusedBeforeOpen = await filterTrigger.evaluate((element) => document.activeElement === element);
  if (!triggerFocusedBeforeOpen) throw new Error('Filter trigger did not accept keyboard focus.');
  setStage('open-filter-sheet-by-keyboard');
  await page.keyboard.press('Enter');
  setStage('wait-for-named-filter-dialog');
  const dialog = page.getByRole('dialog', { name: 'Filtrele', exact: true });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, 'filter-focus-open.png') });
  setStage('wait-for-modal-focus-entry');
  await page.waitForFunction(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="Filtrele"]');
    return Boolean(modal && document.activeElement && modal.contains(document.activeElement));
  }, undefined, { timeout: 5000 });

  setStage('find-enabled-modal-tab-stops');
  const tabStops = dialog.locator('[tabindex="0"]:not([aria-hidden="true"]):not([aria-disabled="true"])');
  const firstFocusable = tabStops.first();
  const lastFocusable = tabStops.last();
  if (!(await firstFocusable.count()) || !(await lastFocusable.count())) {
    const snapshot = await dialog.evaluate((element) => Array.from(element.querySelectorAll('*'))
      .filter((node) => node instanceof HTMLElement && node.tabIndex >= 0)
      .map((node) => ({
        tag: node.tagName.toLowerCase(), role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'), tabIndex: node.tabIndex,
      })));
    console.log(`FILTER_MODAL_FOCUS_STOPS ${JSON.stringify(snapshot)}`);
    await page.screenshot({ path: path.join(OUT, 'filter-focus-no-tab-stops.png') });
    throw new Error('Filter sheet has no keyboard-focusable controls.');
  }

  setStage('tab-wrap-forward');
  await lastFocusable.focus();
  await page.keyboard.press('Tab');
  const wrappedForward = await page.waitForFunction(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="Filtrele"]');
    const stops = modal?.querySelectorAll('[tabindex="0"]:not([aria-hidden="true"]):not([aria-disabled="true"])');
    return Boolean(stops?.length && document.activeElement === stops[0]);
  }, undefined, { timeout: 1500 }).then(() => true).catch(() => false);
  if (!wrappedForward) {
    const active = await dialog.evaluate((element) => {
      const node = document.activeElement;
      return node instanceof HTMLElement ? {
        tag: node.tagName.toLowerCase(), role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'), tabIndex: node.tabIndex,
        insideDialog: element.contains(node),
      } : { present: false };
    });
    await page.screenshot({ path: path.join(OUT, 'filter-focus-tab-forward-failure.png') });
    throw new Error(`Tab did not wrap to the first filter-sheet control (${JSON.stringify(active)}).`);
  }
  setStage('tab-wrap-backward');
  await firstFocusable.focus();
  await page.keyboard.press('Shift+Tab');
  const wrappedBackward = await page.waitForFunction(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="Filtrele"]');
    const stops = modal?.querySelectorAll('[tabindex="0"]:not([aria-hidden="true"]):not([aria-disabled="true"])');
    return Boolean(stops?.length && document.activeElement === stops[stops.length - 1]);
  }, undefined, { timeout: 1500 }).then(() => true).catch(() => false);
  if (!wrappedBackward) {
    const active = await dialog.evaluate((element) => {
      const node = document.activeElement;
      return node instanceof HTMLElement ? {
        tag: node.tagName.toLowerCase(), role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'), tabIndex: node.tabIndex,
        insideDialog: element.contains(node),
      } : { present: false };
    });
    await page.screenshot({ path: path.join(OUT, 'filter-focus-tab-backward-failure.png') });
    throw new Error(`Shift+Tab did not wrap to the last filter-sheet control (${JSON.stringify(active)}).`);
  }

  setStage('escape-and-close');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="explore-filter-sheet"]', { state: 'detached', timeout: 10000 });
  setStage('wait-for-trigger-focus-restoration');
  const focusReturned = await page.waitForFunction(() => {
    const trigger = document.querySelector('[data-testid="explore-filter-button"]');
    return Boolean(trigger && document.activeElement === trigger);
  }, undefined, { timeout: 5000 }).then(() => true).catch(() => false);
  if (!focusReturned) {
    const snapshot = await page.evaluate(() => ({
      active: document.activeElement instanceof HTMLElement ? {
        tag: document.activeElement.tagName.toLowerCase(),
        role: document.activeElement.getAttribute('role'),
        label: document.activeElement.getAttribute('aria-label'),
        testID: document.activeElement.getAttribute('data-testid'),
        tabIndex: document.activeElement.tabIndex,
      } : null,
      triggerCount: document.querySelectorAll('[data-testid="explore-filter-button"]').length,
      activeDialogCount: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
    }));
    console.log(`FILTER_FOCUS_RETURN ${JSON.stringify(snapshot)}`);
    await page.screenshot({ path: path.join(OUT, 'filter-focus-return-failure.png') });
    throw new Error('Filter sheet did not restore focus to its trigger after keyboard dismissal.');
  }

  setStage('pointer-open-and-dismiss-check');
  await filterTrigger.click();
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="explore-filter-sheet"]', { state: 'detached', timeout: 10000 });
  console.log(`PASS explore-filter-sheet focus: keyboard + pointer open, named dialog, Tab/Shift+Tab wrap, Escape, focus return; motion=${motion}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  let browser;
  let context;
  let stage = 'browser-start';
  const runtimeIssues = [];
  try {
    browser = await chromium.launch();
    context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: motionMode });
    if (modalFocusEnabled) await blockHostedWrites(context);
    const page = await context.newPage();
    page.on('pageerror', (error) => runtimeIssues.push(diagnosticError(error)));
    page.on('console', (event) => {
      if (event.type() === 'error') runtimeIssues.push('console-error');
    });
    stage = 'login';
    await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
    await page.getByLabel('E-posta', { exact: true }).fill(env.BEUN_QA_STUDENT_EMAIL);
    await page.getByLabel('Parola', { exact: true }).fill(env.BEUN_QA_STUDENT_PASSWORD);
    await page.getByRole('button', { name: 'Giriş Yap' }).click();
    await page.waitForURL(/\/home/, { timeout: 60000 }).catch(() => undefined);
    await page.waitForSelector('[data-testid="brand-intro"]', { state: 'detached', timeout: 60000 }).catch(() => undefined);
    await page.waitForTimeout(4000);

    if (modalFocusEnabled) {
      stage = 'explore-modal-focus';
      await runModalFocus(page, (nextStage) => { stage = nextStage; }, motionMode);
    } else {
      stage = 'home-width-matrix';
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
    }
  } catch (error) {
    console.error(`FAIL focus:${stage}:${diagnosticError(error)} runtime=${JSON.stringify(runtimeIssues)}`);
    process.exitCode = 1;
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
void main();
