'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Buffer } = require('node:buffer');
const { spawnSync } = require('node:child_process');
const { resolvePlaywright } = require('./playwright-resolver.cjs');
const { createFixtureRouter } = require('./v29-qa-fixtures.cjs');
const { FIXTURE_ORIGIN, sanitizedExpoEnv, assertLocalOrigin, createStrictContext, prepareRun, resumeRun, screenIdentity, currentFingerprints, requireQ03Gate, requireRecoveryGate } = require('./after-refinement-capture.cjs');
const { parseCsv, readBaseline, selectRows, safeFile, verifyExport, writeExport } = require('./after-refinement-index.cjs');

test('CLI help and no arguments return without launching capture', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-cli-'));
  const script = path.resolve('scripts/e2e/after-refinement-capture.cjs');
  try {
    for (const args of [[], ['--help']]) {
      const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: temp });
      assert.equal(result.status, 0);
      assert.match(result.stdout, /Capture is locked/);
      assert.deepEqual(fs.readdirSync(temp), []);
    }
  } finally { fs.rmdirSync(temp); }
  const result = spawnSync(process.execPath, ['scripts/e2e/after-refinement-capture.cjs', '--capture'], { encoding: 'utf8' });
  assert.equal(result.status, 2);
});

test('strict context rejects a redirect to a second local origin', async () => {
  let leaked = 0;
  const target = http.createServer((req, res) => { leaked++; res.end('unexpected'); });
  target.on('upgrade', (req, socket) => { leaked++; socket.destroy(); });
  await new Promise((resolve) => target.listen(0, '127.0.0.1', resolve));
  const targetOrigin = `http://127.0.0.1:${target.address().port}`;
  const source = http.createServer((req, res) => {
    if (req.url === '/redirect') { res.writeHead(302, { Location: `${targetOrigin}/leak` }); res.end(); }
    else if (req.url === '/worker.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(`fetch('${targetOrigin}/worker').catch(()=>{});`); }
    else { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>local fixture</title>'); }
  });
  await new Promise((resolve) => source.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${source.address().port}`;
  const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
  try {
    const { context, stats } = await createStrictContext(browser, { origin, role: 'guest', router: createFixtureRouter({ role: 'guest' }) });
    const page = await context.newPage();
    await page.goto(origin);
    const fixtureStatus = await page.evaluate(async (url) => (await fetch(`${url}/auth/v1/settings`)).status, FIXTURE_ORIGIN);
    assert.equal(fixtureStatus, 200);
    await page.evaluate((url) => {
      fetch(`${url}/fetch`).catch(() => {});
      new Worker('/worker.js');
      navigator.sendBeacon(`${url}/beacon`, 'x');
      try { new EventSource(`${url}/events`); } catch {}
      const ws = new WebSocket(url.replace('http:', 'ws:') + '/socket');
      ws.onerror = () => {};
    }, targetOrigin);
    await page.waitForTimeout(500);
    const popupEvent = context.waitForEvent('page');
    await page.evaluate((url) => window.open(`${url}/popup`), targetOrigin);
    const popup = await popupEvent;
    await popup.waitForTimeout(300);
    await assert.rejects(page.goto(`${origin}/redirect`));
    await assert.rejects(page.goto(targetOrigin));
    assert.equal(leaked, 0);
    assert.equal(stats.redirects, 1);
    assert.ok(stats.blocked >= 3);
    assert.ok(stats.websocket >= 1);
    assert.ok(stats.fixture >= 1);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => source.close(resolve));
    await new Promise((resolve) => target.close(resolve));
  }
});

test('Expo environment excludes inherited credentials and dotenv', () => {
  const env = sanitizedExpoEnv({ PATH: 'test-path', EXPO_PUBLIC_SUPABASE_URL: 'https://real.invalid', PRIVATE_TOKEN: 'do-not-copy' });
  assert.equal(env.EXPO_NO_DOTENV, '1');
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, FIXTURE_ORIGIN);
  assert.equal(env.PRIVATE_TOKEN, undefined);
  assert.match(env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_local_/);
});

test('origin validation rejects non-loopback and ambiguous origin forms', () => {
  for (const url of ['http://example.invalid:8080', 'http://127.0.0.1', 'http://127.0.0.1:8080/path', 'http://u:p@localhost:8080']) {
    assert.throws(() => assertLocalOrigin(url));
  }
});

test('full campaign gate requires Q03 and independent preflight for the exact source', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-gate-'));
  const fingerprints = { head: 'a'.repeat(40), source: 'b'.repeat(64), fixture: 'c'.repeat(64), baseline: 'd'.repeat(64) };
  try {
    assert.throws(() => requireQ03Gate(root, fingerprints));
    const file = path.join(root, 'Q03-PREFLIGHT.json');
    fs.writeFileSync(file, JSON.stringify({ q03: 'PASS', independentPreflight: 'NOT_RUN', fingerprints }));
    assert.throws(() => requireQ03Gate(root, fingerprints));
    fs.writeFileSync(file, JSON.stringify({ q03: 'PASS', independentPreflight: 'PASS', fingerprints }));
    assert.doesNotThrow(() => requireQ03Gate(root, fingerprints));
    assert.throws(() => requireQ03Gate(root, { ...fingerprints, source: 'e'.repeat(64) }));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('recovery gate requires original acceptance, unchanged app and exact reviewed tool hashes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-recovery-gate-'));
  const fingerprints = { head: 'a'.repeat(40), source: 'b'.repeat(64), fixture: 'c'.repeat(64), baseline: 'd'.repeat(64) };
  const application = 'e'.repeat(64); const originalSource = 'f'.repeat(64);
  try {
    fs.writeFileSync(path.join(root, 'Q03-PREFLIGHT.json'), JSON.stringify({ q03: 'PASS', independentPreflight: 'PASS', fingerprints: { ...fingerprints, source: originalSource } }));
    const digest = (name) => crypto.createHash('sha256').update(fs.readFileSync(path.join('scripts/e2e', name))).digest('hex');
    const gate = { independentPreflight: 'PASS', application, originalSource, recovery: fingerprints,
      originalTool: '1'.repeat(64), originalIndex: '2'.repeat(64), recoveryTool: digest('after-refinement-capture.cjs'), recoveryIndex: digest('after-refinement-index.cjs') };
    fs.writeFileSync(path.join(root, 'RECOVERY-PREFLIGHT.json'), JSON.stringify(gate));
    assert.doesNotThrow(() => requireRecoveryGate(root, fingerprints, application));
    assert.throws(() => requireRecoveryGate(root, fingerprints, '0'.repeat(64)));
    gate.recoveryTool = '0'.repeat(64); fs.writeFileSync(path.join(root, 'RECOVERY-PREFLIGHT.json'), JSON.stringify(gate));
    assert.throws(() => requireRecoveryGate(root, fingerprints, application));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('fresh runs cannot overwrite; resume requires fingerprints and intact images', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-r04-'));
  try {
    const fingerprints = { source: 'a'.repeat(64), fixture: 'b'.repeat(64) };
    const dir = prepareRun(root, 'example-run', fingerprints);
    assert.throws(() => prepareRun(root, 'example-run', fingerprints));
    assert.throws(() => prepareRun(root, '../escape', fingerprints));
    assert.throws(() => resumeRun(root, 'example-run', { ...fingerprints, source: 'c'.repeat(64) }));
    const png = Buffer.from('test image');
    fs.mkdirSync(path.join(dir, 'student'));
    fs.writeFileSync(path.join(dir, 'student', 'test.png'), png);
    const manifest = { version: 1, fingerprints, images: [{ path: 'student/test.png', sha256: crypto.createHash('sha256').update(png).digest('hex') }] };
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(manifest));
    assert.equal(resumeRun(root, 'example-run', fingerprints).images.length, 1);
    fs.appendFileSync(path.join(dir, 'student', 'test.png'), 'x');
    assert.throws(() => resumeRun(root, 'example-run', fingerprints), /integrity/);
    manifest.images[0].path = '../escape.png';
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(manifest));
    assert.throws(() => resumeRun(root, 'example-run', fingerprints), /Unsafe/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('verified V29 index supplies 198 distinct role/screen pairs and filtered dispositions', () => {
  const rows = readBaseline(path.resolve('artifacts/visual-review/V29'));
  assert.equal(rows.length, 396);
  assert.equal(rows.filter((r) => r.role !== 'development').length, 392);
  assert.equal(rows.filter((r) => r.role === 'development').length, 4);
  assert.equal(new Set(rows.map((r) => `${r.role}|${r.id}`)).size, 198);
  const selected = selectRows(rows, { roles: ['guest'], themes: ['dark'], ids: ['system-auth-required'] });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].status, 'NOT_RUN');
  assert.equal(selected[0].route, '/this-route-does-not-exist');
  assert.equal(rows.filter((r) => screenIdentity(r)).length, 396);
  assert.equal(screenIdentity({ id: 'instructor-shared-lesson' }).observedState, 'PREREQUISITE');
  assert.equal(screenIdentity({ id: 'system-not-found' }).observedState, 'NOT_FOUND');
  assert.equal(screenIdentity({ id: 'guest-legal-document' }).heading, 'Örnek Gizlilik Politikası');
  assert.deepEqual(screenIdentity({ id: 'instructor-studio' }).selectors, ['[data-testid="instructor-workspace-screen"]']);
  assert.deepEqual(screenIdentity({ id: 'instructor-studio-course' }).selectors, ['[data-testid="studio-course-editor"]']);
  assert.equal(screenIdentity({ id: 'nonexistent-screen' }), null);
  assert.deepEqual(parseCsv('a,b\n"hello, world","x""y"\n'), [{ a: 'hello, world', b: 'x"y' }]);
  assert.throws(() => safeFile(path.resolve('artifacts/visual-review/V29'), '../outside'));
});

test('export verification requires complete provenance, review and an allowlisted image set', () => {
  const { PNG } = require('pngjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-export-'));
  try {
    const baseline = readBaseline(path.resolve('artifacts/visual-review/V29'));
    const rows = baseline.map((r) => ({ ...r, status: 'BLOCKED', reason: 'SCREEN_UNREACHABLE' }));
    const chosen = rows.find((r) => r.id === 'guest-login' && r.role === 'guest' && r.theme === 'light');
    const relative = `screenshots/${chosen.role}/${chosen.id}__${chosen.theme}.png`;
    fs.mkdirSync(path.join(root, 'screenshots', 'guest'), { recursive: true });
    const png = PNG.sync.write(new PNG({ width: 780, height: 1688 }));
    fs.writeFileSync(path.join(root, relative), png);
    Object.assign(chosen, { status: 'CHANGED', reason: '', state: 'default', capturedAt: '2026-12-19T12:00:00.000Z', file: relative,
      sha256: crypto.createHash('sha256').update(png).digest('hex'), observedState: 'DEFAULT', semanticVerified: true, themeVerified: true, privacyScanPassed: true, captureMethod: 'OWNED_PLAYWRIGHT' });
    const fingerprints = { head: 'd'.repeat(40), source: 'a'.repeat(64), fixture: 'b'.repeat(64), baseline: 'c'.repeat(64) };
    assert.equal(verifyExport(root, baseline, rows, fingerprints).files.length, 1);
    const dev = rows.find((r) => r.role === 'development'); const prev = { ...dev };
    Object.assign(dev, { status: 'NOT_APPLICABLE', reason: 'DEVELOPMENT_ONLY' });
    assert.equal(verifyExport(root, baseline, rows, fingerprints).files.length, 1);
    const nonDev = rows.find((r) => r.role !== 'development' && r !== chosen); const oldNonDev = { ...nonDev };
    Object.assign(nonDev, { status: 'NOT_APPLICABLE', reason: 'DEVELOPMENT_ONLY' });
    assert.throws(() => verifyExport(root, baseline, rows, fingerprints), /Invalid development disposition/);
    Object.assign(nonDev, oldNonDev); Object.assign(dev, prev);
    const originalSource = 'e'.repeat(64); const originalTool = 'f'.repeat(64);
    rows.forEach((r) => { r.captureSource = originalSource; r.captureTool = originalTool; });
    assert.equal(verifyExport(root, baseline, rows, fingerprints, [], [originalSource], { [originalSource]: originalTool }).rows.length, 396);
    chosen.captureTool = '0'.repeat(64);
    assert.throws(() => verifyExport(root, baseline, rows, fingerprints, [], [originalSource], { [originalSource]: originalTool }), /Unverified capture tool/);
    rows.forEach((r) => { delete r.captureSource; delete r.captureTool; });
    const before = baseline.find((r) => r.id === chosen.id && r.role === chosen.role && r.theme === chosen.theme);
    const beforeBytes = fs.readFileSync(path.join('artifacts/visual-review/V29', before.baselineFile));
    fs.writeFileSync(path.join(root, relative), beforeBytes);
    chosen.sha256 = before.baselineSha;
    assert.equal(verifyExport(root, baseline, rows, fingerprints).files.length, 1, 'fresh capture may match BEFORE bytes');
    fs.writeFileSync(path.join(root, relative), png);
    chosen.sha256 = crypto.createHash('sha256').update(png).digest('hex');
    chosen.privacyScanPassed = false;
    assert.throws(() => verifyExport(root, baseline, rows, fingerprints), /Unverified/);
    chosen.privacyScanPassed = true;
    const source = baseline.find((r) => r.id === 'student-my-learning' && r.role === 'student' && r.theme === 'light');
    const extraFile = 'supplemental/student/student-my-learning__light__not-started.png';
    fs.mkdirSync(path.join(root, 'supplemental', 'student'), { recursive: true });
    fs.writeFileSync(path.join(root, extraFile), png);
    const extra = { ...source, state: 'not-started', status: 'SUPPLEMENTAL', reason: '', file: extraFile, sha256: chosen.sha256,
      capturedAt: chosen.capturedAt, semanticVerified: true, themeVerified: true, privacyScanPassed: true, interactionVerified: true, captureMethod: 'OWNED_PLAYWRIGHT' };
    assert.equal(verifyExport(root, baseline, rows, fingerprints, [extra]).files.length, 2);
    extra.interactionVerified = false;
    assert.throws(() => verifyExport(root, baseline, rows, fingerprints, [extra]), /Unverified supplemental/);
    fs.writeFileSync(path.join(root, 'screenshots', 'guest', 'unexpected.png'), png);
    assert.throws(() => verifyExport(root, baseline, rows, fingerprints), /Unexpected/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('verified archive includes index, coverage and sheets, then refuses overwrite', () => {
  const { PNG } = require('pngjs');
  const root = path.resolve('artifacts/visual-review/after-refinement');
  const runId = `test-${crypto.randomBytes(8).toString('hex')}`;
  const fingerprints = currentFingerprints();
  const baseline = readBaseline(path.resolve('artifacts/visual-review/V29'));
  const dir = prepareRun(root, runId, fingerprints, baseline);
  try {
    const rows = baseline.map((r) => ({ ...r, status: 'BLOCKED', reason: 'NOT_IN_SCOPE' }));
    const chosen = rows.find((r) => r.id === 'guest-login' && r.role === 'guest' && r.theme === 'light');
    const file = `screenshots/${chosen.role}/${chosen.id}__${chosen.theme}.png`;
    const bytes = PNG.sync.write(new PNG({ width: 780, height: 1688 }));
    fs.mkdirSync(path.join(dir, 'screenshots', chosen.role), { recursive: true });
    fs.writeFileSync(path.join(dir, file), bytes, { flag: 'wx' });
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    Object.assign(chosen, { status: 'CHANGED', reason: '', state: 'default', observedState: 'DEFAULT', capturedAt: '2026-12-19T12:00:00.000Z', file, sha256,
      semanticVerified: true, themeVerified: true, privacyScanPassed: true, captureMethod: 'OWNED_PLAYWRIGHT' });
    const manifestPath = path.join(dir, 'run.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.images = [{ path: file, sha256 }];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const result = writeExport(dir, rows, fingerprints);
    assert.ok(result.entries >= 4);
    assert.ok(result.contacts >= 1);
    assert.ok(result.comparisons >= 1);
    const inspect = spawnSync('python', ['-I', '-c', 'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print("\\n".join(sorted(z.namelist())))', result.file], { encoding: 'utf8' });
    assert.equal(inspect.status, 0);
    assert.match(inspect.stdout, /SCREENSHOT-INDEX\.csv/);
    assert.match(inspect.stdout, /COVERAGE-SUMMARY\.txt/);
    assert.match(inspect.stdout, /contact-sheets\//);
    assert.match(inspect.stdout, /comparisons\//);
    assert.throws(() => writeExport(dir, rows, fingerprints), /Archive creation/);
  } finally {
    assert.equal(path.dirname(path.resolve(dir)), root);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
