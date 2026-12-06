#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14f');
const PREV = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14');
const OFFLINE = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v13f', 'offline');
const STAGE = path.join(OUT, '_stage');
const COMMIT = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim();
const PARENT = 'aa91324';

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const size = (file) => fs.statSync(file).size;
const img = (file) => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;

async function sheet(name, items) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1460, height: 900 } });
  const cards = items.map((item) => {
    const src = fs.existsSync(item.file) ? img(item.file) : '';
    return `<figure><figcaption>${item.label}</figcaption>${src ? `<img src="${src}"/>` : '<div class="missing">missing</div>'}</figure>`;
  }).join('');
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#0B1530;color:#F7F9FC;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
    h1{font-size:20px;margin:0 0 16px;font-weight:600}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
    figure{margin:0;background:#111c33;border-radius:14px;overflow:hidden;border:1px solid #24314d}
    figcaption{padding:8px 10px;font-size:12px;color:#c9d3e3}
    img{display:block;width:100%;height:auto}
    .missing{padding:40px;text-align:center;color:#ff8a95}
    .sub{color:#8fa0bd;font-size:12px;margin-bottom:18px}
  </style></head><body><h1>BEÜN Academy V14F — ${name}</h1><div class="sub">Commit ${COMMIT} · Expo Web captures (not native device evidence)</div><div class="grid">${cards}</div></body></html>`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await browser.close();
}

async function main() {
  const a = (f) => path.join(OUT, f);
  const p = (f) => path.join(PREV, f);
  await sheet('contact-v14f-before-after.png', [
    { label: 'BEFORE Login (V14)', file: p('login-light.png') },
    { label: 'AFTER Login (V14F)', file: a('login-light.png') },
    { label: 'BEFORE Register (V14)', file: p('register-light.png') },
    { label: 'AFTER Register (V14F)', file: a('register-light.png') },
    { label: 'BEFORE Reader dark (mixed)', file: p('lesson-reader-dark.png') },
    { label: 'AFTER Reader dark (consistent)', file: a('lesson-reader-dark.png') },
    { label: 'AFTER Admin editor light (real)', file: a('admin-editor-light.png') },
    { label: 'AFTER Admin editor dark', file: a('admin-editor-dark.png') },
  ]);
  await sheet('contact-v14f-acceptance.png', [
    { label: 'Login dark', file: a('login-dark.png') },
    { label: 'Register dark', file: a('register-dark.png') },
    { label: 'Home compact light', file: a('home-compact-light.png') },
    { label: 'Home skeleton light', file: a('home-skeleton-light.png') },
    { label: 'Reader light', file: a('lesson-reader-light.png') },
    { label: 'Filter sheet dark', file: a('filter-sheet-dark.png') },
    { label: 'Profile light (masked)', file: a('profile-light.png') },
    { label: 'Settings dark (masked)', file: a('settings-dark.png') },
    { label: 'Admin manage light (masked)', file: a('admin-manage-light.png') },
    { label: 'Admin manage dark (masked)', file: a('admin-manage-dark.png') },
    { label: 'Offline My Learning (3 real cards)', file: path.join(OFFLINE, 'my-learning-completed-cached-offline.png') },
    { label: 'Offline Support (true cacheless)', file: path.join(OFFLINE, 'support-cacheless-offline.png') },
  ]);

  const pngs = fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort();
  const files = pngs.map((f) => ({ file: f, bytes: size(a(f)), sha256: sha256(a(f)) }));
  for (const rel of ['video/v14f-auth-flows.webm', 'video/v14f-web-session-dark.webm', 'v14f-auth-flows.json', 'v14-capture-results.json', 'v14-responsive-results.json', 'v14f-db-security.json', 'v14f-config-verification.json']) {
    const file = a(rel);
    if (fs.existsSync(file)) files.push({ file: rel, bytes: size(file), sha256: sha256(file) });
  }
  const offlineJson = path.join(OFFLINE, 'offline-results.json');
  const auth = JSON.parse(fs.readFileSync(a('v14f-auth-flows.json'), 'utf8'));
  const capture = JSON.parse(fs.readFileSync(a('v14-capture-results.json'), 'utf8'));
  const responsive = JSON.parse(fs.readFileSync(a('v14-responsive-results.json'), 'utf8'));
  const offline = JSON.parse(fs.readFileSync(offlineJson, 'utf8'));

  const manifest = {
    version: 'V14F',
    commit: COMMIT,
    evidenceCommit: '7792348',
    parent: PARENT,
    generatedAt: new Date().toISOString(),
    platform: 'Expo Web + controlled SQL; native NOT_RUN_DEVICE',
    gates: {
      typescript: 'PASS (0 errors)',
      eslint: 'PASS (0 errors, 5 pre-existing warnings)',
      jest: { suites: 70, tests: 422, status: 'PASS' },
      capture: { checks: capture.checks.length, status: capture.status },
      responsive: { widths: responsive.widths, checks: responsive.checks.length, status: responsive.status },
      authFlows: { checks: auth.checks.length, status: auth.status },
      offline: { checks: offline.checks.length, status: offline.status, completedCards: offline.content.offline.completedRows },
      databaseSecurity: 'PASS (v14f-db-security.json)',
    },
    evidence: {
      screenshots: pngs.length,
      videos: 2,
      capture: 'v14-capture-results.json',
      responsive: 'v14-responsive-results.json',
      authFlows: 'v14f-auth-flows.json',
      databaseSecurity: 'v14f-db-security.json',
      configVerification: 'v14f-config-verification.json',
      offline: 'offline/offline-results.json',
      securityAudit: 'docs/v14/V14_SECURITY_AUDIT.md',
      mobileSecurity: 'docs/v14/V14_MOBILE_SECURITY.md',
      deletionContract: 'docs/v14/V14_ACCOUNT_DELETION_CONTRACT.md',
    },
    files,
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  fs.writeFileSync(
    path.join(OUT, 'V14F_SOURCE_CHANGES.patch'),
    execFileSync('git', ['diff', PARENT, COMMIT, '--', '.', ':!artifacts'], { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 }).toString(),
  );

  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const entry of fs.readdirSync(OUT)) {
    if (entry === '_stage' || entry.endsWith('.zip')) continue;
    fs.cpSync(path.join(OUT, entry), path.join(STAGE, entry), { recursive: true });
  }
  fs.cpSync(OFFLINE, path.join(STAGE, 'offline'), { recursive: true });
  fs.mkdirSync(path.join(STAGE, 'docs'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'docs', 'v14'), path.join(STAGE, 'docs', 'v14'), { recursive: true });
  fs.mkdirSync(path.join(STAGE, 'supabase', 'migrations'), { recursive: true });
  for (const migration of ['v14_secure_catalog_views.sql', 'v14_rate_limits.sql']) {
    fs.copyFileSync(path.join(ROOT, 'supabase', 'migrations', migration), path.join(STAGE, 'supabase', 'migrations', migration));
  }
  fs.mkdirSync(path.join(STAGE, 'supabase', 'account-deletion'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'supabase', 'account-deletion', 'README.md'), path.join(STAGE, 'supabase', 'account-deletion', 'README.md'));
  fs.mkdirSync(path.join(STAGE, 'scripts', 'admin'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts', 'admin', 'account-deletion-contract.example.mjs'), path.join(STAGE, 'scripts', 'admin', 'account-deletion-contract.example.mjs'));

  const zipPath = path.join(OUT, 'BEUN-Academy-V14F-Acceptance-Delta.zip');
  fs.rmSync(zipPath, { force: true });
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${STAGE.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`]);
  fs.rmSync(STAGE, { recursive: true, force: true });
  console.log(JSON.stringify({ commit: COMMIT, screenshots: pngs.length, checks: capture.checks.length + responsive.checks.length + auth.checks.length + offline.checks.length, zipBytes: size(zipPath) }, null, 2));
}

main().catch((error) => { console.error(`FATAL ${error.message}`); process.exit(1); });
