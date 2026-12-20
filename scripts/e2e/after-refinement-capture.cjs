#!/usr/bin/env node
'use strict';

// R04: capture remains locked until independent acceptance of the transport.
// Importing this module and running --help or no arguments have no side effects.
// The existing fixture router recognizes the project ref in a hostname; .invalid
// guarantees this synthetic endpoint is never a real hosted Supabase origin.
const FIXTURE_ORIGIN = 'https://uyallpcykygkdcezpgym.example.invalid';

function sanitizedExpoEnv(input = process.env) {
  const env = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'PATHEXT']) {
    if (input[key] !== undefined) env[key] = input[key];
  }
  return { ...env, EXPO_NO_DOTENV: '1', EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_SUPABASE_URL: FIXTURE_ORIGIN, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_synthetic_only' };
}

function assertLocalOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('A specific HTTP loopback origin and port are required');
  }
  return url.origin;
}

// Installed on the context before any page exists. route.fetch does not follow
// redirects, so a local 302 cannot escape the intercept callback.
async function installStrictContext(context, { origin, role, router }) {
  origin = assertLocalOrigin(origin);
  if (!router || typeof router.handleRequest !== 'function') throw new Error('Fixture router required');
  if (!['guest', 'student', 'instructor', 'admin'].includes(role) || router.role !== role) throw new Error('Fixture role mismatch');
  if (typeof context.routeWebSocket !== 'function') throw new Error('WebSocket routing unavailable');
  const stats = { local: 0, fixture: 0, blocked: 0, redirects: 0, websocket: 0, blockedResources: [] };
  await context.routeWebSocket('**/*', (socket) => { stats.websocket++; socket.close({ code: 1008, reason: 'QA network isolation' }); });
  await context.route('**/*', async (route) => {
    try {
      const req = route.request();
      const url = new URL(req.url());
      if (url.username || url.password) { stats.blocked++; return await route.abort(); }
      if (url.origin === origin) {
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 15000 });
        if (response.status() >= 300 && response.status() < 400 || response.headers().location) {
          stats.redirects++; return await route.abort();
        }
        stats.local++; return await route.fulfill({ response });
      }
      if (url.origin === FIXTURE_ORIGIN) {
        const decision = router.handleRequest({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
        const hasLocation = Object.keys((decision && decision.headers) || {}).some((key) => key.toLowerCase() === 'location');
        if (decision && !decision.blocked && decision.status >= 200 && decision.status <= 599 && !(decision.status >= 300 && decision.status < 400) && !hasLocation) {
          stats.fixture++; return await route.fulfill({ status: decision.status, headers: decision.headers, body: decision.body });
        }
        const resource = url.pathname.match(/^\/(rest|auth|storage)\/v1\/(?:rpc\/)?([a-z0-9_]+)$/i);
        stats.blockedResources.push(resource ? `${resource[1]}:${resource[2]}` : 'fixture:other');
      } else {
        stats.blockedResources.push('external:other');
      }
      stats.blocked++; return await route.abort();
    } catch { stats.blocked++; await route.abort().catch(() => {}); }
  });
  return stats;
}

async function createStrictContext(browser, { origin, role, router, theme = 'light', viewport = { width: 390, height: 844 }, reducedMotion = false }) {
  if (!['light', 'dark'].includes(theme) || ![320, 360, 375, 390, 412, 430, 600, 768, 840, 1024].includes(viewport.width) || ![640, 844, 1024].includes(viewport.height)) throw new Error('Unsupported capture viewport or theme');
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
  });
  try {
    const stats = await installStrictContext(context, { origin, role, router });
    await context.addInitScript(() => {
      navigator.sendBeacon = () => false;
      const BlockedEventSource = function () { throw new Error('EventSource disabled during local capture'); };
      window.EventSource = BlockedEventSource;
    });
    return { context, stats };
  } catch (error) { await context.close(); throw error; }
}

function runDirectory(root, runId, createRoot) {
  const fs = require('node:fs');
  const path = require('node:path');
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(runId)) throw new Error('Invalid run id');
  const absolute = path.resolve(root);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (!fs.existsSync(current)) {
      if (!createRoot) throw new Error('Run root does not exist');
      fs.mkdirSync(current);
    }
    const st = fs.lstatSync(current);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('Unsafe output path');
  }
  return path.join(absolute, runId);
}

function prepareRun(root, runId, fingerprints, dispositions = []) {
  const fs = require('node:fs');
  const path = require('node:path');
  if (!fingerprints || !/^[a-f0-9]{64}$/.test(fingerprints.source) || !/^[a-f0-9]{64}$/.test(fingerprints.fixture)) throw new Error('Fingerprints required');
  const dir = runDirectory(root, runId, true);
  fs.mkdirSync(dir); // exclusive: existing runs are never overwritten
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ version: 1, fingerprints, images: [], dispositions }, null, 2), { flag: 'wx' });
  return dir;
}

function resumeRun(root, runId, fingerprints) {
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const dir = runDirectory(root, runId, false);
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('Unsafe run directory');
  const manifest = path.join(dir, 'run.json');
  const stat = fs.lstatSync(manifest);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('Unsafe run manifest');
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (data.version !== 1 || data.fingerprints?.head !== fingerprints.head || data.fingerprints?.source !== fingerprints.source || data.fingerprints?.fixture !== fingerprints.fixture || data.fingerprints?.baseline !== fingerprints.baseline || !Array.isArray(data.images)) throw new Error('Run fingerprint mismatch');
  for (const image of data.images) {
    if (!image || typeof image.path !== 'string' || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*\.png$/.test(image.path) || image.path.split('/').includes('..')) throw new Error('Unsafe image path');
    let target = dir;
    for (const part of image.path.split('/')) {
      target = path.join(target, part);
      if (fs.lstatSync(target).isSymbolicLink()) throw new Error('Unsafe image path');
    }
    const st = fs.lstatSync(target);
    if (!st.isFile() || st.nlink !== 1 || crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex') !== image.sha256) throw new Error('Image integrity mismatch');
  }
  return data;
}

function currentFingerprints() {
  const { spawnSync } = require('node:child_process');
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const repo = path.resolve(__dirname, '../..');
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error('Unable to compute source fingerprint');
    return r.stdout;
  };
  const hash = crypto.createHash('sha256');
  const head = git('rev-parse', 'HEAD').toString('utf8').trim();
  hash.update(head);
  hash.update(git('diff', '--binary', 'HEAD', '--'));
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z').toString('utf8').split('\0').filter(Boolean).sort();
  for (const name of untracked) {
    const full = path.join(repo, name);
    const stat = fs.lstatSync(full);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Unsafe untracked source path');
    hash.update(name).update('\0').update(fs.readFileSync(full));
  }
  return { head, source: hash.digest('hex'), fixture: crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, 'scripts/e2e/v29-qa-fixtures.cjs'))).digest('hex'), baseline: crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, 'artifacts/visual-review/V29/SCREENSHOT-INDEX.csv'))).digest('hex') };
}

// Excludes only the three Q04 tooling files; application, configuration,
// fixtures, tests and all other untracked project files remain covered.
function applicationFingerprint() {
  const { spawnSync } = require('node:child_process'); const fs = require('node:fs');
  const path = require('node:path'); const crypto = require('node:crypto');
  const repo = path.resolve(__dirname, '../..');
  const ignored = new Set(['scripts/e2e/after-refinement-capture.cjs', 'scripts/e2e/after-refinement-index.cjs', 'scripts/e2e/after-refinement-capture.node-test.cjs']);
  const git = (...args) => { const r = spawnSync('git', args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 }); if (r.status !== 0) throw new Error('Unable to compute application fingerprint'); return r.stdout; };
  const hash = crypto.createHash('sha256');
  hash.update(git('rev-parse', 'HEAD'));
  hash.update(git('diff', '--binary', 'HEAD', '--', '.', ...[...ignored].map((file) => `:(exclude)${file}`)));
  const names = git('ls-files', '--others', '--exclude-standard', '-z').toString('utf8').split('\0').filter(Boolean).sort();
  for (const name of names) if (!ignored.has(name)) {
    const file = path.join(repo, name); const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) throw new Error('Unsafe untracked application path');
    hash.update(name).update('\0').update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

async function smokeStrict(origin) {
  origin = assertLocalOrigin(origin);
  const { resolvePlaywright } = require('./playwright-resolver.cjs');
  const { createFixtureRouter, buildAuthStorageSeed } = require('./v29-qa-fixtures.cjs');
  const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
  const results = [];
  try {
    for (const [role, route, expected] of [['guest', '/login', 'Giriş Yap'], ['student', '/home', 'BEUN Academy'], ['instructor', '/studio', 'Eğitmen Paneli'], ['admin', '/studio/manage', 'Platform Yönetimi']]) {
      const { context, stats } = await createStrictContext(browser, { origin, role, router: createFixtureRouter({ role }) });
      try {
        if (role !== 'guest') {
          const seed = buildAuthStorageSeed(role);
          await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [seed.key, seed.value]);
        }
        const page = await context.newPage();
        let pageErrors = 0;
        page.on('pageerror', () => { pageErrors++; });
        await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 45000 });
        results.push({ role, expectedVisible: true, pageErrors, ...stats });
      } finally { await context.close(); }
    }
    return results;
  } finally { await browser.close(); }
}

async function withOwnedExpo(port, operation) {
  const net = require('node:net');
  const path = require('node:path');
  const { spawn, spawnSync } = require('node:child_process');
  if (process.platform !== 'win32') throw new Error('Owned listener verification is unavailable on this platform');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Explicit unprivileged port required');
  // Reserve and release before launch; ownership is verified again after launch.
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
  const child = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--web', '--localhost', '--port', String(port)], {
    cwd: path.resolve(__dirname, '../..'), env: { ...sanitizedExpoEnv(), CI: '1' }, stdio: 'ignore', windowsHide: true,
  });
  if (!child.pid) throw new Error('Expo process did not start');
  const pid = child.pid;
  let exited = false;
  child.once('exit', () => { exited = true; });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      if (exited) throw new Error('Owned Expo process exited before readiness');
      const result = spawnSync('netstat.exe', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) throw new Error('Unable to verify listener ownership');
      const listeners = result.stdout.split(/\r?\n/).map((line) => line.trim().split(/\s+/)).filter((fields) =>
        fields[0] === 'TCP' && fields[3] === 'LISTENING' && fields[1].endsWith(`:${port}`));
      if (listeners.length) {
        if (listeners.some((fields) => fields[1] !== `127.0.0.1:${port}` || Number(fields[4]) !== pid)) throw new Error('Port is not exclusively owned by the spawned Expo process');
        ready = true; break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (!ready) throw new Error('Owned Expo process did not become ready');
    return await operation({ pid, port, origin: `http://127.0.0.1:${port}` });
  } finally {
    if (!exited) {
      const finished = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, 5000))]);
      if (!exited) throw new Error('Owned Expo process did not terminate');
    }
  }
}

async function smokeOwned(port) {
  return withOwnedExpo(port, async ({ pid, origin }) => {
    const results = await smokeStrict(origin);
    if (results.length !== 4 || results.some((result) => result.pageErrors || result.blocked || result.redirects || !result.fixture)) throw new Error('Strict role smoke did not pass');
    return { pid, port, syntheticOrigin: FIXTURE_ORIGIN, results };
  });
}

async function p06Owned(port, runId, retryOnly = false) {
  const path = require('node:path'); const fs = require('node:fs'); const crypto = require('node:crypto');
  const { PNG } = require('pngjs');
  const { readBaseline } = require('./after-refinement-index.cjs');
  const { resolvePlaywright } = require('./playwright-resolver.cjs');
  const { createFixtureRouter, buildAuthStorageSeed } = require('./v29-qa-fixtures.cjs');
  const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  const fingerprints = currentFingerprints();
  const dir = prepareRun(root, runId, fingerprints, readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29')));
  const imageDir = path.join(dir, 'p06'); fs.mkdirSync(imageDir);
  const plan = retryOnly ? [] : [320, 360, 375, 390, 412, 430, 600, 768, 1024].map((width, i) => ({ role: 'admin', route: '/studio/users', marker: 'user-management-screen', width, theme: i % 2 ? 'dark' : 'light', reducedMotion: i % 2 === 1 }));
  plan.push({ role: 'instructor', route: '/studio/qa-course-1', marker: 'studio-course-editor', width: 320, theme: 'light', reducedMotion: true });
  plan.push({ role: 'instructor', route: '/studio/qa-course-1', marker: 'studio-course-editor', width: 768, theme: 'dark', reducedMotion: false });
  plan.push({ role: 'student', route: '/my-learning', marker: 'my-learning-segment', width: 320, theme: 'light', reducedMotion: false });
  plan.push({ role: 'student', route: '/my-learning', marker: 'my-learning-segment', width: 390, theme: 'light', reducedMotion: false });
  plan.push({ role: 'student', route: '/my-learning', marker: 'my-learning-segment', width: 390, theme: 'dark', reducedMotion: false });
  const outcome = await withOwnedExpo(port, async ({ pid, origin }) => {
    const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
    const results = []; const images = [];
    try {
      for (const item of plan) {
        const viewport = { width: item.width, height: item.width <= 360 ? 640 : item.width === 768 ? 1024 : 844 };
        const router = createFixtureRouter({ role: item.role });
        if (item.role === 'instructor' && item.route === '/studio/qa-course-1') {
          const existing = router.handleRequest.bind(router);
          router.handleRequest = (request) => {
            const url = new URL(request.url);
            if (request.method === 'GET' && url.origin === FIXTURE_ORIGIN && url.pathname === '/rest/v1/course_revisions' && url.searchParams.get('course_id') === 'eq.qa-course-1') return { status: 200, headers: { 'content-type': 'application/json' }, body: '[]' };
            return existing(request);
          };
        }
        const { context, stats } = await createStrictContext(browser, { origin, role: item.role, router, theme: item.theme, viewport, reducedMotion: item.reducedMotion });
        let result = { role: item.role, route: item.route, viewport, theme: item.theme, reducedMotion: item.reducedMotion, status: 'BLOCKED' };
        let stage = 'session';
        try {
          const seed = buildAuthStorageSeed(item.role);
          await context.addInitScript(([key, value, theme]) => { localStorage.setItem(key, value); localStorage.setItem('beun.theme.preference.v1', theme); }, [seed.key, seed.value, item.theme]);
          const page = await context.newPage(); let errors = 0;
          page.on('pageerror', () => { errors++; });
          stage = 'navigation'; await page.goto(origin + item.route, { waitUntil: 'domcontentloaded', timeout: 120000 });
          stage = `marker:${item.marker}`;
          await page.getByTestId(item.marker).first().waitFor({ state: 'visible', timeout: 45000 });
          stage = 'intro-detachment';
          await page.getByTestId('brand-intro').waitFor({ state: 'detached', timeout: 20000 });
          await page.getByTestId('splash-auth-gate').waitFor({ state: 'detached', timeout: 20000 });
          await page.waitForTimeout(2200);
          let interaction = false; let tabs = [];
          if (item.role === 'admin') {
            stage = 'admin-filter';
            await page.getByLabel('Kullanıcı ara').focus();
            await page.getByRole('button', { name: 'Eğitmen filtresi', exact: true }).click();
            await page.waitForTimeout(500);
            interaction = await page.getByRole('button', { name: 'Eğitmen filtresi (seçili)', exact: true }).isVisible();
          } else if (item.role === 'instructor') {
            for (const name of ['general', 'curriculum', 'final', 'versions']) {
              stage = `editor-tab:${name}`;
              const tab = page.getByTestId(`studio-editor-tab-${name}`);
              await tab.scrollIntoViewIfNeeded(); await tab.click();
              tabs.push({ name, selected: (await tab.getAttribute('aria-selected')) === 'true' });
            }
            interaction = tabs.every((tab) => tab.selected);
          } else {
            stage = 'student-filter';
            const segment = page.getByTestId('my-learning-segment');
            const allTabs = segment.getByRole('tab');
            const labels = await allTabs.allTextContents();
            const target = segment.getByText('Başlanmamış', { exact: true });
            await target.scrollIntoViewIfNeeded(); await target.click();
            interaction = await target.evaluate((element) => element.closest('[role=tab]')?.getAttribute('aria-selected') === 'true');
            tabs = [{ labels, selected: interaction }];
            await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^=my-learning-course-]')].every((node) => { for (let el = node; el && el !== document.body; el = el.parentElement) if (Number(getComputedStyle(el).opacity) < 0.99) return false; return true; }), null, { timeout: 10000 });
          }
          stage = 'privacy-and-geometry'; const body = await page.locator('body').innerText();
          const emails = body.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
          if (emails.some((email) => !email.toLowerCase().endsWith('@example.invalid')) || /(?:eyJ[A-Za-z0-9_-]{20,}\.)|\b\d{12,}\b/.test(body)) throw new Error('Privacy scan rejected');
          const geo = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
            overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            focused: !!document.activeElement && document.activeElement !== document.body,
            reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }));
          result = { ...result, interaction, tabs, ...geo, pageErrors: errors, blockedRequests: stats.blocked, redirects: stats.redirects };
          if (geo.width !== viewport.width || geo.height !== viewport.height || geo.dpr !== 2 || geo.reduced !== item.reducedMotion || errors || stats.blocked || stats.redirects || !interaction) throw new Error('Runtime or interaction validation failed');
          stage = 'screenshot'; const bytes = await page.screenshot({ animations: 'disabled' }); const png = PNG.sync.read(bytes);
          if (png.width !== viewport.width * 2 || png.height !== viewport.height * 2) throw new Error('PNG dimensions mismatch');
          const file = `p06/${item.role}-${item.width}-${item.theme}.png`;
          const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
          fs.writeFileSync(path.join(dir, file), bytes, { flag: 'wx' }); images.push({ path: file, sha256 });
          result = { ...result, status: 'CAPTURED_REVIEW_REQUIRED', interaction, tabs, ...geo, pageErrors: errors,
            blockedRequests: stats.blocked, redirects: stats.redirects, file, sha256 };
        } catch (error) { result.reason = /Privacy/.test(error.message) ? 'PRIVACY_REJECTED' : 'RENDER_OR_INTERACTION_ERROR'; result.stage = stage; result.errorType = ['TimeoutError', 'Error'].includes(error.name) ? error.name : 'OTHER'; }
        finally { await context.close(); results.push(result); }
      }
      return { pid, results, images };
    } finally { await browser.close(); }
  });
  const after = currentFingerprints();
  const sourceStable = ['head', 'source', 'fixture', 'baseline'].every((key) => after[key] === fingerprints[key]);
  fs.writeFileSync(path.join(dir, 'p06.json'), JSON.stringify({ fingerprints, sourceStable, at: new Date().toISOString(), results: outcome.results }, null, 2), { flag: 'wx' });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ version: 1, fingerprints, images: outcome.images, dispositions: readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29')) }, null, 2));
  return { pid: outcome.pid, runId, sourceStable, results: outcome.results };
}

// Small diagnostic only; it does not mark baseline dispositions as captured.
async function probeOwned(port, runId) {
  const path = require('node:path');
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const { PNG } = require('pngjs');
  const { readBaseline } = require('./after-refinement-index.cjs');
  const { resolvePlaywright } = require('./playwright-resolver.cjs');
  const { createFixtureRouter, buildAuthStorageSeed } = require('./v29-qa-fixtures.cjs');
  const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  const started = new Date().toISOString();
  const before = currentFingerprints();
  const dir = prepareRun(root, runId, before, readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29')));
  const imageDir = path.join(dir, 'probe');
  fs.mkdirSync(imageDir);
  const evidence = await withOwnedExpo(port, async ({ pid, origin }) => {
    const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
    const rows = []; const images = [];
    try {
      for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 412, height: 844 }]) {
        for (const [role, route, marker] of [['guest', '/login', 'login-screen'], ['student', '/my-learning', 'my-learning-segment']]) {
          const router = createFixtureRouter({ role });
          const { context, stats } = await createStrictContext(browser, { origin, role, router, viewport, theme: 'light' });
          try {
            if (role !== 'guest') {
              const seed = buildAuthStorageSeed(role);
              await context.addInitScript(([key, value]) => { localStorage.setItem(key, value); localStorage.setItem('beun.theme.preference.v1', 'light'); }, [seed.key, seed.value]);
            } else await context.addInitScript(() => localStorage.setItem('beun.theme.preference.v1', 'light'));
            const page = await context.newPage(); let pageErrors = 0;
            page.on('pageerror', () => { pageErrors++; });
            await page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 120000 });
            await page.getByTestId(marker).first().waitFor({ state: 'visible', timeout: 45000 });
            await page.getByTestId('brand-intro').waitFor({ state: 'detached', timeout: 20000 });
            await page.getByTestId('splash-auth-gate').waitFor({ state: 'detached', timeout: 20000 });
            await page.waitForTimeout(1800);
            const text = await page.locator('body').innerText();
            const emails = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
            if (emails.some((email) => !email.toLowerCase().endsWith('@example.invalid'))) throw new Error('Privacy scan rejected probe');
            if (role === 'guest') await page.locator('input').first().focus();
            else await page.keyboard.press('Tab');
            const focus = await page.evaluate(() => !!document.activeElement && document.activeElement !== document.body);
            let lastRow = null;
            if (role === 'student') {
              const items = page.locator('[data-testid^="my-learning-course-"]');
              if (await items.count()) {
                await items.last().scrollIntoViewIfNeeded();
                lastRow = await items.last().boundingBox();
              }
            }
            const geometry = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
              overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth) }));
            if (geometry.width !== viewport.width || geometry.height !== viewport.height || geometry.dpr !== 2 || pageErrors || stats.blocked || stats.redirects) throw new Error('Probe runtime validation failed');
            const bytes = await page.screenshot({ animations: 'disabled' });
            const png = PNG.sync.read(bytes);
            if (png.width !== viewport.width * 2 || png.height !== viewport.height * 2) throw new Error('Probe image dimensions invalid');
            const rel = `probe/${role}-${viewport.width}.png`;
            const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
            fs.writeFileSync(path.join(dir, rel), bytes, { flag: 'wx' });
            images.push({ path: rel, sha256 });
            rows.push({ role, route, viewport, theme: 'light', marker, focus, overflow: geometry.overflow,
              lastRow: lastRow ? { bottom: lastRow.y + lastRow.height, visible: lastRow.y >= 0 && lastRow.y + lastRow.height <= viewport.height } : null,
              pageErrors, stats: { ...stats }, sha256, file: rel });
          } finally { await context.close(); }
        }
      }
      return { pid, rows, images };
    } finally { await browser.close(); }
  });
  const after = currentFingerprints();
  const sourceStable = before.head === after.head && before.source === after.source && before.fixture === after.fixture && before.baseline === after.baseline;
  const manifest = { version: 1, fingerprints: before, images: evidence.images, dispositions: readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29')) };
  fs.writeFileSync(path.join(dir, 'probe.json'), JSON.stringify({ started, finished: new Date().toISOString(), sourceStable, rows: evidence.rows }, null, 2), { flag: 'wx' });
  const runFile = path.join(dir, 'run.json');
  const st = fs.lstatSync(runFile);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) throw new Error('Unsafe run manifest');
  fs.writeFileSync(runFile, JSON.stringify(manifest, null, 2));
  return { pid: evidence.pid, runId, sourceStable, results: evidence.rows };
}

// Explicit screen identities only. Unknown identities remain BLOCKED rather
// than being accepted from URL or generic text alone.
const SCREEN_IDENTITIES = {
  'guest-login': ['login-screen', 'Giriş Yap'],
  'guest-onboarding': ['onboarding-screen', 'BEUN Öğrenme Alanı'],
  'guest-register': ['register-screen', 'Hesap Oluştur'],
  'guest-reset-password': ['reset-password-screen', 'Parolamı Sıfırla'],
  'guest-verify-email': ['verify-email-screen', 'E-postanı Doğrula'],
  'system-session-expired': ['session-expired-screen', 'Oturum Süresi Doldu'],
  'student-my-learning': ['my-learning-segment', 'Öğrenimlerim'],
  'student-categories': ['categories-screen', 'Kategoriler'],
  'student-curriculum': ['curriculum-screen', 'Müfredat'],
  'student-notifications': ['notifications-screen', 'Bildirimler'],
  'student-announcements': ['announcements-screen', 'Duyurular'],
  'student-profile': ['profile-screen', 'Profil'],
  'student-settings': ['settings-screen', 'Ayarlar'],
  'student-quiz-history': ['quiz-history-screen', 'Sınav Geçmişi'],
  'student-projects': ['my-projects-screen', 'Mini Projelerim'],
  'student-learning-paths': ['learning-paths-screen', 'Öğrenme Yolları'],
  'student-settings-about': ['about-screen', 'Uygulama Hakkında'],
  'student-settings-calendar': ['study-calendar-screen', 'Öğrenim Takvimi'],
  'student-settings-help': ['help-center-screen', 'Yardım Merkezi'],
  'student-settings-history': ['learning-history-screen', 'Öğrenim Geçmişi'],
  'student-settings-language': ['language-settings-screen', 'Dil'],
  'student-settings-stats': ['learning-stats-screen', 'Öğrenim İstatistikleri'],
  'student-settings-support': ['support-screen', 'Destek Talepleri'],
  'admin-studio-users': ['user-management-screen', 'Kullanıcı Yönetimi'],
  'admin-studio-instructors': ['instructor-directory-screen', 'Eğitmenler'],
  'admin-studio-support': ['admin-support-screen', 'Destek Yönetimi'],
  'admin-studio-manage': ['studio-manage-screen', 'Platform Yönetimi'],
  'instructor-studio': ['instructor-workspace-screen', 'Eğitmen Paneli'],
  'instructor-studio-course': ['studio-course-editor', 'Örnek Kurs 1'],
  'student-profile-complete-name': ['complete-profile-screen', 'Profilini Tamamla'],
  'student-settings-email': ['email-change-screen', 'E-posta Değiştir'],
  'student-settings-mfa': ['mfa-screen', 'İki Aşamalı Doğrulama'],
  'student-settings-permissions': ['permissions-screen', 'İzinler ve Cihaz'],
  'student-settings-reminders': ['reminders-screen', 'Öğrenim Hatırlatıcıları'],
  'student-settings-widgets': ['widgets-screen', "Ana Ekran Widget'ları"],
  'instructor-studio-content': ['instructor-content-screen', 'İçerik'],
  'instructor-studio-statistics': ['instructor-statistics-screen', 'İstatistikler'],
  'admin-studio-review': ['content-review-screen', 'İçerik İncelemesi'],
};
// Distinct headings observed in the existing V29 evidence for screens that do
// not have a unique legacy testID. Unknown/changed headings remain blocked.
const SCREEN_HEADINGS = {
  'student-profile-highlights': 'Vurgularım', 'student-profile-notes': 'Ders Notlarım',
  'student-quiz-history-detail': 'Ornek', 'student-quiz-result': 'Sınav Sonucu',
  'student-settings-accessibility': 'Erişilebilirlik', 'student-settings-app-lock': 'Uygulama Kilidi',
  'student-settings-learning': 'Öğrenim Tercihleri', 'student-settings-legal': 'Koşullar & Gizlilik',
  'student-settings-legal-document': 'Örnek KVKK Aydınlatma Metni', 'student-settings-notifications': 'Bildirimler',
  'student-settings-password': 'Parola Değiştir', 'student-settings-study-plan': 'Çalışma Planı',
  'student-settings-update': 'Yazılım Güncelleme', 'instructor-studio-course': 'Örnek Kurs 1',
  'instructor-studio-course-revision': 'Eğitim Revizyonu', 'dev-gallery': 'Bileşen Galerisi (DEV)',
  'dev-glass-lab': 'GlassLab (DEV)',
};

function legacyMarkers() {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.resolve(__dirname, 'v25-web-capture.cjs'), 'utf8');
  const begin = source.indexOf('const EXPECT = {');
  const end = source.indexOf('// Screens whose source emits no testID', begin);
  if (begin < 0 || end < 0) throw new Error('Legacy marker map unavailable');
  const entries = new Map(); const counts = new Map();
  for (const line of source.slice(begin, end).split(/\r?\n/)) {
    const match = line.match(/^\s*'([a-z0-9-]+)':\s*\[(.*)\],?\s*$/);
    if (!match) continue;
    const selectors = [...match[2].matchAll(/'(\[data-testid(?:\^)?="[a-z0-9-]+"\])'/g)].map((m) => m[1]);
    entries.set(match[1], selectors);
    for (const selector of selectors) counts.set(selector, (counts.get(selector) || 0) + 1);
  }
  for (const [id, selectors] of entries) entries.set(id, selectors.filter((selector) => counts.get(selector) === 1 && !/forbidden|signin|error|loading/.test(selector)));
  return entries;
}

function screenIdentity(row, markers = legacyMarkers()) {
  const shared = /^(?:instructor|admin)-shared-/.test(row.id);
  const id = row.id.replace(/^(?:instructor|admin)-shared-/, 'student-');
  if (shared && id === 'student-lesson') return { selectors: [], heading: 'Dersi açmak için kursa kaydolun', observedState: 'PREREQUISITE' };
  if (shared && id === 'student-quiz-history-detail') return { selectors: [], heading: 'Sonuç bulunamadı', observedState: 'RESULT_UNAVAILABLE' };
  if (shared && id === 'student-quiz-result') return { selectors: [], heading: 'Senkronizasyon bekliyor', observedState: 'SYNC_PENDING' };
  if (id === 'system-auth-required') return { selectors: [], heading: 'Giriş gerekli', observedState: 'GUARD' };
  if (id === 'guest-legal-document') return { selectors: [], heading: 'Örnek Gizlilik Politikası', observedState: 'DEFAULT' };
  if (id === 'system-not-found') return { selectors: [], heading: 'Sayfa Bulunamadı', observedState: 'NOT_FOUND' };
  if (id === 'system-auth-callback') return { selectors: ['[data-testid="auth-callback-screen"]'], heading: 'Doğrulama Başarısız', observedState: 'CALLBACK_ERROR' };
  if (id === 'admin-studio-revision-reviews') return { selectors: [], heading: 'İncelenecek revizyon yok', observedState: 'EMPTY_STATE' };
  const manual = SCREEN_IDENTITIES[id];
  if (manual) return { selectors: [`[data-testid="${manual[0]}"]`], heading: manual[1], observedState: 'DEFAULT' };
  const selectors = markers.get(id) || [];
  const heading = SCREEN_HEADINGS[id] || null;
  return selectors.length || heading ? { selectors, heading, observedState: 'DEFAULT' } : null;
}

function requireQ03Gate(root, fingerprints) {
  const fs = require('node:fs');
  const { safeFile } = require('./after-refinement-index.cjs');
  const gate = JSON.parse(fs.readFileSync(safeFile(root, 'Q03-PREFLIGHT.json'), 'utf8'));
  if (gate.q03 !== 'PASS' || gate.independentPreflight !== 'PASS' || !gate.fingerprints ||
      ['head', 'source', 'fixture', 'baseline'].some((key) => gate.fingerprints[key] !== fingerprints[key])) {
    throw new Error('Q03 and independent preflight for this exact source are required');
  }
}

function requireRecoveryGate(root, fingerprints, appFingerprint, second = false) {
  const fs = require('node:fs'); const crypto = require('node:crypto'); const path = require('node:path'); const { safeFile } = require('./after-refinement-index.cjs');
  const originalGate = JSON.parse(fs.readFileSync(safeFile(root, 'Q03-PREFLIGHT.json'), 'utf8'));
  const gate = JSON.parse(fs.readFileSync(safeFile(root, second === 3 ? 'RECOVERY3-PREFLIGHT.json' : second ? 'RECOVERY2-PREFLIGHT.json' : 'RECOVERY-PREFLIGHT.json'), 'utf8'));
  if (originalGate.q03 !== 'PASS' || originalGate.independentPreflight !== 'PASS' || gate.independentPreflight !== 'PASS' ||
      gate.application !== appFingerprint || gate.originalSource !== originalGate.fingerprints?.source ||
      ['head', 'source', 'fixture', 'baseline'].some((key) => gate.recovery?.[key] !== fingerprints[key]) ||
      ['head', 'fixture', 'baseline'].some((key) => originalGate.fingerprints?.[key] !== fingerprints[key]) ||
      !/^[a-f0-9]{64}$/.test(gate.originalTool || '') || !/^[a-f0-9]{64}$/.test(gate.originalIndex || '') ||
      gate.recoveryTool !== crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex') ||
      gate.recoveryIndex !== crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname, 'after-refinement-index.cjs'))).digest('hex')) {
    throw new Error('Original Q03 and reviewed recovery preflight are required');
  }
  if (second === 3) {
    const prior = JSON.parse(fs.readFileSync(safeFile(root, 'RECOVERY2-PREFLIGHT.json'), 'utf8'));
    const first = JSON.parse(fs.readFileSync(safeFile(root, 'RECOVERY-PREFLIGHT.json'), 'utf8'));
    if (prior.independentPreflight !== 'PASS' || first.independentPreflight !== 'PASS' || prior.application !== appFingerprint || first.application !== appFingerprint || prior.originalSource !== gate.originalSource || gate.previousSource !== prior.recovery?.source || gate.previousTool !== prior.recoveryTool || gate.previousIndex !== prior.recoveryIndex || gate.firstSource !== first.recovery?.source || gate.firstTool !== first.recoveryTool || gate.firstIndex !== first.recoveryIndex || prior.previousSource !== gate.firstSource || prior.previousTool !== gate.firstTool || prior.previousIndex !== gate.firstIndex || gate.originalTool !== prior.originalTool || gate.originalIndex !== prior.originalIndex) throw new Error('Recovery chain mismatch');
  } else if (second) {
    const prior = JSON.parse(fs.readFileSync(safeFile(root, 'RECOVERY-PREFLIGHT.json'), 'utf8'));
    if (prior.independentPreflight !== 'PASS' || prior.application !== appFingerprint || prior.originalSource !== gate.originalSource ||
        gate.previousSource !== prior.recovery?.source || gate.previousTool !== prior.recoveryTool || gate.previousIndex !== prior.recoveryIndex ||
        gate.originalTool !== prior.originalTool || gate.originalIndex !== prior.originalIndex) throw new Error('Previous recovery provenance mismatch');
  }
  return gate;
}

async function captureOwned(port, runId, options = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { PNG } = require('pngjs');
  const { readBaseline, selectRows } = require('./after-refinement-index.cjs');
  const { resolvePlaywright } = require('./playwright-resolver.cjs');
  const { createFixtureRouter, buildAuthStorageSeed } = require('./v29-qa-fixtures.cjs');
  const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  const baseline = readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29'));
  const fingerprints = currentFingerprints();
  const selected = selectRows(baseline, options).filter((row) => !options.productionOnly || row.role !== 'development');
  if (!selected.length) throw new Error('Capture selection is empty');
  if (options.sampleOnly === true) {
    const permitted = new Set(['guest|guest-login', 'student|student-my-learning', 'student|student-home', 'student|student-settings-privacy', 'student|student-settings-support', 'admin|admin-studio-users', 'admin|admin-studio-support']);
    if (selected.some((row) => !permitted.has(`${row.role}|${row.id}`))) throw new Error('Invalid sample scope');
  } else if (options.recoveryOnly === true) {
    const permitted = new Set(['guest|guest-legal-document', 'instructor|instructor-studio', 'instructor|instructor-studio-course', 'development|dev-gallery', 'student|student-my-learning']);
    if (selected.some((row) => !permitted.has(`${row.role}|${row.id}`))) throw new Error('Invalid recovery scope');
    requireRecoveryGate(root, fingerprints, applicationFingerprint(), options.thirdRecovery ? 3 : options.secondRecovery === true);
    if (options.thirdRecovery && selected.some((row) => row.role !== 'instructor' || row.id !== 'instructor-studio-course')) throw new Error('Invalid editor recovery scope');
  } else requireQ03Gate(root, fingerprints);
  const selectedKeys = new Set(selected.map((r) => `${r.role}|${r.id}|${r.theme}`));
  let dir; let dispositions; let images; let supplemental;
  if (options.resume === true) {
    const prior = resumeRun(root, runId, fingerprints);
    if (!Array.isArray(prior.dispositions) || prior.dispositions.length !== baseline.length || !Array.isArray(prior.supplemental || [])) throw new Error('Incomplete run manifest');
    if ((prior.scope === 'PRODUCTION') !== (options.productionOnly === true)) throw new Error('Run scope mismatch');
    const baseByKey = new Map(baseline.map((r) => [`${r.role}|${r.id}|${r.theme}`, r]));
    const seen = new Set();
    for (const row of prior.dispositions) {
      const key = `${row.role}|${row.id}|${row.theme}`; const base = baseByKey.get(key);
      if (!base || seen.has(key) || row.route !== base.route || row.baselineSha !== base.baselineSha) throw new Error('Run baseline mismatch');
      seen.add(key);
      if (selectedKeys.has(key) && row.status === 'BLOCKED' && row.reason === 'NOT_IN_SCOPE') { row.status = 'NOT_RUN'; row.reason = 'NOT_ATTEMPTED'; }
    }
    dir = path.join(root, runId); dispositions = prior.dispositions; images = prior.images; supplemental = prior.supplemental || [];
  } else {
    dir = prepareRun(root, runId, fingerprints, baseline);
    dispositions = baseline.map((r) => selectedKeys.has(`${r.role}|${r.id}|${r.theme}`) ? { ...r } : options.productionOnly && r.role === 'development' ? { ...r, status: 'NOT_APPLICABLE', reason: 'DEVELOPMENT_ONLY' } : { ...r, status: 'BLOCKED', reason: 'NOT_IN_SCOPE' });
    images = []; supplemental = [];
  }
  const markers = legacyMarkers();
  const writeCaptureFile = (file, bytes) => {
    try { fs.writeFileSync(file, bytes, { flag: 'wx' }); }
    catch (error) {
      if (!options.resume || error.code !== 'EEXIST') throw error;
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || !fs.readFileSync(file).equals(bytes)) throw new Error('Unverified orphan capture');
    }
  };
  const record = () => {
    const manifest = path.join(dir, 'run.json');
    const st = fs.lstatSync(manifest);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) throw new Error('Unsafe run manifest');
    const tmp = path.join(dir, `run-${crypto.randomBytes(8).toString('hex')}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, fingerprints, images, dispositions, supplemental, ...(options.productionOnly ? { scope: 'PRODUCTION' } : {}) }, null, 2), { flag: 'wx' });
    fs.renameSync(tmp, manifest);
  };
  const pending = dispositions.filter((r) => selectedKeys.has(`${r.role}|${r.id}|${r.theme}`) && r.status === 'NOT_RUN');
  if (!pending.length) return { pid: null, runId, captured: 0, blocked: dispositions.filter((r) => r.status === 'BLOCKED').length };
  record();
  let pid;
  await withOwnedExpo(port, async (owned) => {
    pid = owned.pid;
    const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
    try {
      for (const row of pending) {
        const identity = screenIdentity(row, markers);
        if (!identity) { row.status = 'BLOCKED'; row.reason = 'UNVERIFIED'; record(); continue; }
        const role = row.role === 'development' ? 'admin' : row.role;
        const router = createFixtureRouter({ role });
        if ((options.thirdRecovery || options.productionOnly) && role === 'instructor' && row.id === 'instructor-studio-course') {
          const existing = router.handleRequest.bind(router);
          router.handleRequest = (request) => {
            const url = new URL(request.url);
            if (request.method === 'GET' && url.origin === FIXTURE_ORIGIN && url.pathname === '/rest/v1/course_revisions' && url.searchParams.get('course_id') === 'eq.qa-course-1') return { status: 200, headers: { 'content-type': 'application/json' }, body: '[]' };
            return existing(request);
          };
        }
        const { context, stats } = await createStrictContext(browser, { origin: owned.origin, role, router, theme: row.theme });
        let stage = 'session'; let pageErrors = 0; let consoleErrors = 0;
        try {
          if (role !== 'guest') {
            const seed = buildAuthStorageSeed(role);
            await context.addInitScript(([key, value, theme]) => { localStorage.setItem(key, value); localStorage.setItem('beun.theme.preference.v1', theme); }, [seed.key, seed.value, row.theme]);
          } else await context.addInitScript((theme) => localStorage.setItem('beun.theme.preference.v1', theme), row.theme);
          const page = await context.newPage();
          page.on('pageerror', () => { pageErrors++; });
          page.on('console', (message) => { if (message.type() === 'error') consoleErrors++; });
          stage = 'navigation';
          await page.goto(owned.origin + row.route, { waitUntil: 'domcontentloaded', timeout: 120000 });
          stage = 'identity';
          if (identity.selectors.length) await page.locator(identity.selectors.join(', ')).first().waitFor({ state: 'visible', timeout: 30000 });
          if (identity.heading) await page.getByText(identity.heading, { exact: false }).first().waitFor({ state: 'visible', timeout: 10000 });
          stage = 'intro'; await page.getByTestId('brand-intro').waitFor({ state: 'detached', timeout: 20000 });
          await page.getByTestId('splash-auth-gate').waitFor({ state: 'detached', timeout: 20000 });
          await page.waitForTimeout(1800);
          stage = 'content'; const body = await page.locator('body').innerText();
          const emails = body.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
          if (emails.some((email) => !email.toLowerCase().endsWith('@example.invalid')) || /(?:eyJ[A-Za-z0-9_-]{20,}\.)|\b\d{12,}\b/.test(body)) throw new Error('Privacy scan rejected capture');
          const galleryExample = row.id === 'dev-gallery' && body.includes('Bileşen Galerisi (DEV)') && body.includes('Örnek hata durumu');
          if ((identity.observedState === 'DEFAULT' && (/Yetkiniz yok|Erişilemiyor/.test(body) || (/Bir hata oluştu/.test(body) && !galleryExample))) || pageErrors || consoleErrors || stats.blocked || stats.redirects) throw new Error('Screen error or blocked request');
          const observedState = identity.observedState === 'DEFAULT' && /Bu kategoride kurs bulunamadı|Mini proje yok/.test(body) ? 'EMPTY_STATE' : identity.observedState;
          if (new URL(page.url()).pathname !== new URL(row.route, owned.origin).pathname) throw new Error('Unexpected route');
          const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
          if (viewport.join(',') !== '390,844,2') throw new Error('Viewport mismatch');
          stage = 'screenshot';
          const onlySupplement = options.recoveryOnly === true && row.role === 'student' && row.id === 'student-my-learning';
          if (!onlySupplement) {
          const bytes = await page.screenshot({ animations: 'disabled' });
          const png = PNG.sync.read(bytes);
          if (png.width !== 780 || png.height !== 1688) throw new Error('PNG dimensions mismatch');
          const luminance = (png.data[0] + png.data[1] + png.data[2]) / 3;
          if (row.theme === 'dark' ? luminance > 130 : luminance < 130) throw new Error('Theme mismatch');
          const rel = `screenshots/${row.role}/${row.id}__${row.theme}.png`;
          const folder = path.join(dir, 'screenshots', row.role);
          fs.mkdirSync(folder, { recursive: true });
          for (const part of [path.join(dir, 'screenshots'), folder]) if (fs.lstatSync(part).isSymbolicLink()) throw new Error('Unsafe image folder');
          writeCaptureFile(path.join(dir, rel), bytes);
          const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
          images.push({ path: rel, sha256 });
          Object.assign(row, { status: sha256 === row.baselineSha ? 'MATCH' : 'CHANGED', reason: '', file: rel, sha256,
            capturedAt: new Date().toISOString(), observedState, semanticVerified: true, themeVerified: true, privacyScanPassed: true, captureMethod: 'OWNED_PLAYWRIGHT' });
          } else { row.status = 'BLOCKED'; row.reason = 'NOT_IN_SCOPE'; }
          if (row.role === 'student' && row.id === 'student-my-learning') {
            const extra = { id: row.id, role: row.role, route: row.route, theme: row.theme, state: 'not-started', status: 'BLOCKED', reason: 'UNVERIFIED' };
            let extraStage = 'filter';
            try {
              const tab = page.getByRole('tab', { name: 'Başlanmamış' });
              await tab.click();
              await page.waitForTimeout(500);
              if (await tab.getAttribute('aria-selected') !== 'true') throw new Error('Filter state not selected');
              extraStage = 'filtered-content'; const filteredText = await page.locator('body').innerText();
              const filteredEmails = filteredText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
              if (filteredEmails.some((email) => !email.toLowerCase().endsWith('@example.invalid')) || /(?:eyJ[A-Za-z0-9_-]{20,}\.)|\b\d{12,}\b/.test(filteredText) || pageErrors || consoleErrors || stats.blocked || stats.redirects) throw new Error('Supplemental privacy or runtime failure');
              const extraBytes = await page.screenshot({ animations: 'disabled' });
              const extraPng = PNG.sync.read(extraBytes);
              if (extraPng.width !== 780 || extraPng.height !== 1688) throw new Error('Supplemental dimensions mismatch');
              const extraDir = path.join(dir, 'supplemental', row.role);
              fs.mkdirSync(extraDir, { recursive: true });
              for (const part of [path.join(dir, 'supplemental'), extraDir]) if (fs.lstatSync(part).isSymbolicLink()) throw new Error('Unsafe supplemental folder');
              const extraFile = `supplemental/${row.role}/${row.id}__${row.theme}__not-started.png`;
              const extraSha = crypto.createHash('sha256').update(extraBytes).digest('hex');
              writeCaptureFile(path.join(dir, extraFile), extraBytes);
              images.push({ path: extraFile, sha256: extraSha });
              Object.assign(extra, { status: 'SUPPLEMENTAL', reason: '', file: extraFile, sha256: extraSha,
                capturedAt: new Date().toISOString(), semanticVerified: true, themeVerified: true, privacyScanPassed: true,
                interactionVerified: true, captureMethod: 'OWNED_PLAYWRIGHT' });
            } catch (error) { extra.diagnostic = { stage: extraStage, errorType: ['Error', 'TimeoutError'].includes(error.name) ? error.name : 'OTHER', pageErrors, consoleErrors, blocked: stats.blocked, redirects: stats.redirects, blockedResources: stats.blockedResources.slice(0, 20) }; }
            supplemental.push(extra);
          }
        } catch (error) {
          row.status = 'BLOCKED';
          row.reason = /Privacy scan/.test(error.message) ? 'PRIVACY_REJECTED' : /Timeout/.test(error.name) || /Timeout/.test(error.message) ? 'SCREEN_UNREACHABLE' : 'RENDER_ERROR';
          row.diagnostic = { stage, errorType: ['Error', 'TimeoutError'].includes(error.name) ? error.name : 'OTHER', pageErrors, consoleErrors, blocked: stats.blocked, redirects: stats.redirects, blockedResources: stats.blockedResources.slice(0, 20) };
        }
        finally { await context.close(); record(); }
      }
    } finally { await browser.close(); }
  });
  const after = currentFingerprints();
  if (after.head !== fingerprints.head || after.source !== fingerprints.source || after.fixture !== fingerprints.fixture || after.baseline !== fingerprints.baseline) throw new Error('Source changed during capture; run preserved but export blocked');
  record();
  return { pid, runId, captured: images.length, blocked: dispositions.filter((r) => r.status === 'BLOCKED').length };
}

function promoteRuns(originalId, recoveryId, finalId) {
  const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
  const { safeFile, readBaseline, verifyExport } = require('./after-refinement-index.cjs');
  const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  const current = currentFingerprints(); const application = applicationFingerprint();
  const gate = requireRecoveryGate(root, current, application);
  const originalGate = JSON.parse(fs.readFileSync(safeFile(root, 'Q03-PREFLIGHT.json'), 'utf8'));
  const original = resumeRun(root, originalId, originalGate.fingerprints);
  const recovery = resumeRun(root, recoveryId, current);
  const baseline = readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29'));
  const originalDir = path.join(root, originalId); const recoveryDir = path.join(root, recoveryId);
  verifyExport(originalDir, baseline, original.dispositions, original.fingerprints, original.supplemental || []);
  if (recovery.images.length) verifyExport(recoveryDir, baseline, recovery.dispositions, recovery.fingerprints, recovery.supplemental || []);
  const key = (r) => `${r.role}|${r.id}|${r.theme}`;
  const replacement = new Map(recovery.dispositions.map((r) => [key(r), r]));
  const permitted = new Set(['guest|guest-legal-document', 'instructor|instructor-studio', 'instructor|instructor-studio-course', 'development|dev-gallery']);
  const images = []; const sources = [];
  const dispositions = original.dispositions.map((row) => {
    const candidate = replacement.get(key(row));
    if (!candidate) throw new Error('Recovery baseline mismatch');
    if (candidate.status === 'NOT_RUN' || row.status === 'NOT_RUN') throw new Error('Capture run is incomplete');
    const candidateCaptured = ['MATCH', 'CHANGED'].includes(candidate.status);
    const canReplace = row.status === 'BLOCKED' && candidateCaptured && permitted.has(`${row.role}|${row.id}`);
    if (candidateCaptured && !canReplace) throw new Error('Recovery would replace an original image');
    const useRecovery = canReplace || (row.status === 'BLOCKED' && candidate.status === 'BLOCKED' && candidate.reason !== 'NOT_IN_SCOPE');
    const selected = useRecovery ? candidate : row;
    const source = useRecovery ? recovery.fingerprints.source : original.fingerprints.source;
    if (selected.file) sources.push({ root: useRecovery ? recoveryDir : originalDir, file: selected.file, sha256: selected.sha256 });
    return { ...selected, captureSource: source, captureTool: useRecovery ? gate.recoveryTool : gate.originalTool };
  });
  const oldExtras = original.supplemental || []; const newExtras = recovery.supplemental || [];
  const supplemental = oldExtras.map((old) => {
    const replacementExtra = newExtras.find((r) => key(r) === key(old) && r.state === old.state);
    const useNew = old.status === 'BLOCKED' && !!replacementExtra;
    const selected = useNew ? replacementExtra : old;
    if (selected.file) sources.push({ root: useNew ? recoveryDir : originalDir, file: selected.file, sha256: selected.sha256 });
    return { ...selected, captureSource: useNew ? recovery.fingerprints.source : original.fingerprints.source, captureTool: useNew ? gate.recoveryTool : gate.originalTool };
  });
  const dir = prepareRun(root, finalId, current, baseline);
  for (const source of sources) {
    const bytes = fs.readFileSync(safeFile(source.root, source.file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('Promotion source changed');
    const parts = source.file.split('/'); const name = parts.pop(); let folder = dir;
    for (const part of parts) { folder = path.join(folder, part); if (!fs.existsSync(folder)) fs.mkdirSync(folder); if (fs.lstatSync(folder).isSymbolicLink()) throw new Error('Unsafe promotion folder'); }
    fs.writeFileSync(path.join(folder, name), bytes, { flag: 'wx' });
    images.push({ path: source.file, sha256: source.sha256 });
  }
  if (applicationFingerprint() !== application || currentFingerprints().source !== current.source) throw new Error('Source changed during promotion');
  const manifest = { version: 1, fingerprints: current, images, dispositions, supplemental,
    provenance: { application, originalSource: original.fingerprints.source, recoverySource: recovery.fingerprints.source,
      originalTool: gate.originalTool, recoveryTool: gate.recoveryTool, originalIndex: gate.originalIndex, recoveryIndex: gate.recoveryIndex } };
  const tmp = path.join(dir, `run-${crypto.randomBytes(8).toString('hex')}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), { flag: 'wx' }); fs.renameSync(tmp, path.join(dir, 'run.json'));
  return { finalId, images: images.length, blocked: dispositions.filter((r) => r.status === 'BLOCKED').length, provenance: manifest.provenance };
}

function promoteFollowup(candidateId, followId, finalId, third = false) {
  const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
  const { safeFile, readBaseline, verifyExport } = require('./after-refinement-index.cjs');
  const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
  const current = currentFingerprints(); const application = applicationFingerprint();
  const gate = requireRecoveryGate(root, current, application, third ? 3 : true);
  const priorGate = JSON.parse(fs.readFileSync(safeFile(root, third ? 'RECOVERY2-PREFLIGHT.json' : 'RECOVERY-PREFLIGHT.json'), 'utf8'));
  const candidate = resumeRun(root, candidateId, priorGate.recovery);
  const follow = resumeRun(root, followId, current);
  const baseline = readBaseline(path.resolve(__dirname, '../../artifacts/visual-review/V29'));
  const candidateDir = path.join(root, candidateId); const followDir = path.join(root, followId);
  const prev = candidate.provenance;
  if (!prev || prev.application !== application || prev.originalSource !== gate.originalSource || prev.originalTool !== gate.originalTool || prev.originalIndex !== gate.originalIndex ||
      (third ? (prev.recoverySource !== gate.firstSource || prev.recoveryTool !== gate.firstTool || prev.recoveryIndex !== gate.firstIndex || prev.followupSource !== gate.previousSource || prev.followupTool !== gate.previousTool || prev.followupIndex !== gate.previousIndex) : (prev.recoverySource !== gate.previousSource || prev.recoveryTool !== gate.previousTool || prev.recoveryIndex !== gate.previousIndex))) throw new Error('Candidate provenance mismatch');
  const approvedSources = [prev.originalSource, prev.recoverySource, ...(third ? [prev.followupSource] : [])];
  const approvedTools = { [prev.originalSource]: prev.originalTool, [prev.recoverySource]: prev.recoveryTool, ...(third ? { [prev.followupSource]: prev.followupTool } : {}) };
  verifyExport(candidateDir, baseline, candidate.dispositions, candidate.fingerprints, candidate.supplemental || [], approvedSources, approvedTools);
  if (follow.images.length) verifyExport(followDir, baseline, follow.dispositions, follow.fingerprints, follow.supplemental || []);
  const key = (r) => `${r.role}|${r.id}|${r.theme}`; const map = new Map(follow.dispositions.map((r) => [key(r), r]));
  const allowed = new Set(third ? ['instructor|instructor-studio-course'] : ['instructor|instructor-studio-course', 'development|dev-gallery']); const sources = []; const images = [];
  const dispositions = candidate.dispositions.map((row) => {
    const other = map.get(key(row)); if (!other || row.status === 'NOT_RUN' || other.status === 'NOT_RUN') throw new Error('Capture run incomplete');
    const otherCaptured = ['MATCH', 'CHANGED'].includes(other.status);
    const replace = row.status === 'BLOCKED' && otherCaptured && allowed.has(`${row.role}|${row.id}`);
    if (otherCaptured && !replace) throw new Error('Follow-up would replace an existing image');
    const useNew = replace || (row.status === 'BLOCKED' && other.status === 'BLOCKED' && other.reason !== 'NOT_IN_SCOPE');
    const selected = useNew ? { ...other, captureSource: current.source, captureTool: gate.recoveryTool } : row;
    if (selected.file) sources.push({ root: useNew ? followDir : candidateDir, file: selected.file, sha256: selected.sha256 });
    return selected;
  });
  const supplemental = (candidate.supplemental || []).map((row) => {
    const other = (follow.supplemental || []).find((r) => key(r) === key(row) && r.state === row.state);
    const useNew = row.status === 'BLOCKED' && !!other;
    const selected = useNew ? { ...other, captureSource: current.source, captureTool: gate.recoveryTool } : row;
    if (selected.file) sources.push({ root: useNew ? followDir : candidateDir, file: selected.file, sha256: selected.sha256 });
    return selected;
  });
  const dir = prepareRun(root, finalId, current, baseline);
  for (const source of sources) {
    const bytes = fs.readFileSync(safeFile(source.root, source.file));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('Promotion source changed');
    const parts = source.file.split('/'); const name = parts.pop(); let folder = dir;
    for (const part of parts) { folder = path.join(folder, part); if (!fs.existsSync(folder)) fs.mkdirSync(folder); if (fs.lstatSync(folder).isSymbolicLink()) throw new Error('Unsafe promotion folder'); }
    fs.writeFileSync(path.join(folder, name), bytes, { flag: 'wx' }); images.push({ path: source.file, sha256: source.sha256 });
  }
  if (applicationFingerprint() !== application || currentFingerprints().source !== current.source) throw new Error('Source changed during promotion');
  const provenance = third ? { ...prev, editorSource: current.source, editorTool: gate.recoveryTool, editorIndex: gate.recoveryIndex, editorScenario: 'instructor-owned qa-course-1 empty revision history' } : { ...prev, followupSource: current.source, followupTool: gate.recoveryTool, followupIndex: gate.recoveryIndex };
  const tmp = path.join(dir, `run-${crypto.randomBytes(8).toString('hex')}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, fingerprints: current, images, dispositions, supplemental, provenance }, null, 2), { flag: 'wx' });
  fs.renameSync(tmp, path.join(dir, 'run.json'));
  return { finalId, images: images.length, blocked: dispositions.filter((r) => r.status === 'BLOCKED').length, provenance };
}

module.exports = { withOwnedExpo, FIXTURE_ORIGIN, sanitizedExpoEnv, assertLocalOrigin, installStrictContext, createStrictContext, prepareRun, resumeRun, currentFingerprints, applicationFingerprint, smokeStrict, smokeOwned, probeOwned, screenIdentity, requireQ03Gate, requireRecoveryGate, captureOwned, promoteRuns, promoteFollowup, p06Owned };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && ['--help', '-h'].includes(args[0]))) {
    process.stdout.write('Usage: node scripts/e2e/after-refinement-capture.cjs [--prepare RUN_ID | --resume RUN_ID | --smoke-owned PORT | --probe-owned PORT RUN_ID | --sample-owned PORT RUN_ID | --sample-resume PORT RUN_ID | --full-owned PORT RUN_ID | --full-resume PORT RUN_ID | --export RUN_ID]\nCapture is locked for full campaigns pending Q03 and independent preflight.\n');
  } else if (args.length === 2 && ['--prepare', '--resume'].includes(args[0])) {
    try {
      const path = require('node:path');
      const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
      const fingerprints = currentFingerprints();
      if (args[0] === '--prepare') {
        const { readBaseline } = require('./after-refinement-index.cjs');
        const baseline = path.resolve(__dirname, '../../artifacts/visual-review/V29');
        prepareRun(root, args[1], fingerprints, readBaseline(baseline));
      }
      else resumeRun(root, args[1], fingerprints);
      process.stdout.write(`${args[0].slice(2)} verified for ${args[1]}\n`);
    } catch (error) { process.stderr.write(`Run rejected: ${error.message}\n`); process.exitCode = 2; }
  } else if (args.length === 2 && args[0] === '--smoke-owned' && /^\d{1,5}$/.test(args[1])) {
    smokeOwned(Number(args[1])).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch(() => { process.stderr.write('Owned strict smoke failed; inspect locally without logging credentials.\n'); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--probe-owned' && /^\d{1,5}$/.test(args[1])) {
    probeOwned(Number(args[1]), args[2]).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Owned probe failed: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--p06-owned' && /^\d{1,5}$/.test(args[1])) {
    p06Owned(Number(args[1]), args[2]).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`P06 probe failed: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--p06-retry-owned' && /^\d{1,5}$/.test(args[1])) {
    p06Owned(Number(args[1]), args[2], true).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`P06 retry failed: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && ['--sample-owned', '--sample-resume'].includes(args[0]) && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { roles: ['guest', 'student'], themes: ['light', 'dark'], ids: ['guest-login', 'student-my-learning'], sampleOnly: true, resume: args[0] === '--sample-resume' }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Owned sample failed: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && ['--production-owned', '--production-resume'].includes(args[0]) && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { productionOnly: true, resume: args[0] === '--production-resume' }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Production capture rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && ['--full-owned', '--full-resume'].includes(args[0]) && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { resume: args[0] === '--full-resume' }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Full capture rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--recover-owned' && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { recoveryOnly: true, roles: ['guest', 'student', 'instructor', 'development'], themes: ['light', 'dark'], ids: ['guest-legal-document', 'student-my-learning', 'instructor-studio', 'instructor-studio-course', 'dev-gallery'] }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Recovery rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--recover2-owned' && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { recoveryOnly: true, secondRecovery: true, roles: ['student', 'instructor', 'development'], themes: ['light', 'dark'], ids: ['student-my-learning', 'instructor-studio-course', 'dev-gallery'] }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Recovery rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--v32-target-owned' && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { sampleOnly: true, roles: ['guest', 'student', 'admin'], themes: ['light', 'dark'], ids: ['guest-login', 'student-home', 'student-my-learning', 'student-settings-privacy', 'student-settings-support', 'admin-studio-users', 'admin-studio-support'] }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`V32 target rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 3 && args[0] === '--recover3-owned' && /^\d{1,5}$/.test(args[1])) {
    captureOwned(Number(args[1]), args[2], { recoveryOnly: true, thirdRecovery: true, roles: ['instructor'], themes: ['light', 'dark'], ids: ['instructor-studio-course'] }).then((results) => { process.stdout.write(`${JSON.stringify(results)}\n`); }).catch((error) => { process.stderr.write(`Recovery rejected: ${error.message}\n`); process.exitCode = 2; });
  } else if (args.length === 4 && args[0] === '--promote') {
    try { process.stdout.write(`${JSON.stringify(promoteRuns(args[1], args[2], args[3]))}\n`); }
    catch (error) { process.stderr.write(`Promotion rejected: ${error.message}\n`); process.exitCode = 2; }
  } else if (args.length === 4 && args[0] === '--promote-editor') {
    try { process.stdout.write(`${JSON.stringify(promoteFollowup(args[1], args[2], args[3], true))}\n`); } catch (error) { process.stderr.write(`Promotion rejected: ${error.message}\n`); process.exitCode = 2; }
  } else if (args.length === 4 && args[0] === '--promote-followup') {
    try { process.stdout.write(`${JSON.stringify(promoteFollowup(args[1], args[2], args[3]))}\n`); }
    catch (error) { process.stderr.write(`Promotion rejected: ${error.message}\n`); process.exitCode = 2; }
  } else if (args.length === 2 && args[0] === '--export') {
    try {
      const path = require('node:path');
      const { writeExport } = require('./after-refinement-index.cjs');
      const root = path.resolve(__dirname, '../../artifacts/visual-review/after-refinement');
      const fingerprints = currentFingerprints();
      const run = resumeRun(root, args[1], fingerprints);
      const result = writeExport(path.join(root, args[1]), run.dispositions, fingerprints);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } catch (error) { process.stderr.write(`Export rejected: ${error.message}\n`); process.exitCode = 2; }
  } else {
    process.stderr.write('Capture is locked pending independent transport acceptance.\n');
    process.exitCode = 2;
  }
}
