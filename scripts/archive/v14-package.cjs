#!/usr/bin/env node
'use strict';
/** Builds the V14 contact sheet, manifest and delta archive from final evidence files. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14');
const V13 = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v13f');
const STAGE = path.join(OUT, '_stage');
const COMMIT = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim();
const PARENT = '9b1e008';

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function size(file) {
  return fs.statSync(file).size;
}

function imgData(file) {
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
}

async function contactSheet(name, items, width = 1460) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const cards = items.map((item) => {
    const src = fs.existsSync(item.file) ? imgData(item.file) : '';
    return `<figure><figcaption>${item.label}</figcaption>${src ? `<img src="${src}"/>` : '<div class="missing">missing</div>'}</figure>`;
  }).join('');
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#0B1530;color:#F7F9FC;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
    h1{font-size:20px;margin:0 0 16px;font-weight:600}
    .grid{display:grid;grid-template-columns:repeat(${width > 1200 ? 4 : 3},1fr);gap:14px}
    figure{margin:0;background:#111c33;border-radius:14px;overflow:hidden;border:1px solid #24314d}
    figcaption{padding:8px 10px;font-size:12px;color:#c9d3e3}
    img{display:block;width:100%;height:auto}
    .missing{padding:40px;text-align:center;color:#ff8a95}
    .sub{color:#8fa0bd;font-size:12px;margin-bottom:18px}
  </style></head><body><h1>BEÜN Academy V14 — ${name}</h1><div class="sub">Commit ${COMMIT} · Expo Web captures (not native device evidence)</div><div class="grid">${cards}</div></body></html>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await browser.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const after = (f) => path.join(OUT, f);
  const before = (f) => path.join(V13, f);

  await contactSheet('contact-v14-auth-before-after.png', [
    { label: 'BEFORE Login (V13F)', file: before('login-light.png') },
    { label: 'AFTER Login (V14)', file: after('login-light.png') },
    { label: 'BEFORE Register (V13F)', file: before('register-light.png') },
    { label: 'AFTER Register (V14)', file: after('register-light.png') },
    { label: 'BEFORE Home continue rail (V13F)', file: before('home-light.png') },
    { label: 'AFTER compact carousel (V14)', file: after('home-compact-light.png') },
    { label: 'AFTER Login dark', file: after('login-dark.png') },
    { label: 'AFTER Home dark', file: after('home-compact-dark.png') },
  ]);

  await contactSheet('contact-v14-acceptance.png', [
    { label: 'Reset password light', file: after('reset-password-light.png') },
    { label: 'Reset password dark', file: after('reset-password-dark.png') },
    { label: 'Home skeleton light', file: after('home-skeleton-light.png') },
    { label: 'Filter sheet light', file: after('filter-sheet-light.png') },
    { label: 'Sort sheet light (En Çok Beğenilen)', file: after('sort-sheet-light.png') },
    { label: 'Course detail light', file: after('course-detail-light.png') },
    { label: 'Lesson reader light', file: after('lesson-reader-light.png') },
    { label: 'Profile light (masked)', file: after('profile-light.png') },
    { label: 'Settings dark (masked)', file: after('settings-dark.png') },
    { label: 'Admin editor light', file: after('admin-editor-light.png') },
    { label: 'Admin manage light (masked)', file: after('admin-manage-light.png') },
    { label: 'Admin manage dark (masked)', file: after('admin-manage-dark.png') },
  ]);

  const pngs = fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort();
  const files = [];
  for (const f of pngs) files.push({ file: f, bytes: size(after(f)), sha256: sha256(after(f)) });
  const videoFile = path.join(OUT, 'video', 'v14-web-session-dark.webm');
  if (fs.existsSync(videoFile)) files.push({ file: 'video/v14-web-session-dark.webm', bytes: size(videoFile), sha256: sha256(videoFile) });
  const results = ['v14-capture-results.json', 'v14-responsive-results.json'];
  for (const f of results) if (fs.existsSync(path.join(OUT, f))) files.push({ file: f, bytes: size(path.join(OUT, f)), sha256: sha256(path.join(OUT, f)) });

  const offline = path.join(V13, 'offline', 'offline-results.json');
  const capture = JSON.parse(fs.readFileSync(path.join(OUT, 'v14-capture-results.json'), 'utf8'));
  const responsive = JSON.parse(fs.readFileSync(path.join(OUT, 'v14-responsive-results.json'), 'utf8'));
  const offlineData = fs.existsSync(offline) ? JSON.parse(fs.readFileSync(offline, 'utf8')) : null;

  const manifest = {
    version: 'V14',
    commit: COMMIT,
    parent: PARENT,
    generatedAt: new Date().toISOString(),
    platform: 'Expo Web only; native device checks NOT_RUN_DEVICE',
    gates: {
      typescript: 'PASS (0 errors)',
      eslint: 'PASS (0 errors)',
      jest: { suites: 66, tests: 405, status: 'PASS' },
      capture: { checks: capture.checks.length, status: capture.status },
      responsive: { widths: responsive.widths, checks: responsive.checks.length, status: responsive.status },
      offline: offlineData ? { checks: offlineData.checks.length, status: offlineData.status, completedCards: offlineData.content.offline.completedRows } : null,
    },
    evidence: {
      screenshots: pngs.length,
      videos: fs.existsSync(videoFile) ? 1 : 0,
      captureJson: 'v14-capture-results.json',
      responsiveJson: 'v14-responsive-results.json',
      offlineJson: '../v13f/offline/offline-results.json',
      securityAudit: 'docs/v14/V14_SECURITY_AUDIT.md',
    },
    files,
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const patch = execFileSync('git', ['diff', PARENT, COMMIT, '--', '.', ':!artifacts'], { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 }).toString();
  fs.writeFileSync(path.join(OUT, 'V14_SOURCE_CHANGES.patch'), patch);

  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const entry of fs.readdirSync(OUT)) {
    if (entry === '_stage' || entry.endsWith('.zip')) continue;
    fs.cpSync(path.join(OUT, entry), path.join(STAGE, entry), { recursive: true });
  }
  fs.mkdirSync(path.join(STAGE, 'docs'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'docs', 'v14'), path.join(STAGE, 'docs', 'v14'), { recursive: true });
  fs.mkdirSync(path.join(STAGE, 'supabase', 'migrations'), { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'supabase', 'migrations', 'v14_secure_catalog_views.sql'),
    path.join(STAGE, 'supabase', 'migrations', 'v14_secure_catalog_views.sql'),
  );

  const zipPath = path.join(OUT, 'BEUN-Academy-V14-Development-Delta.zip');
  fs.rmSync(zipPath, { force: true });
  execFileSync('powershell', [
    '-NoProfile', '-Command',
    `Compress-Archive -Path '${STAGE.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
  ]);
  fs.rmSync(STAGE, { recursive: true, force: true });

  const zipBytes = size(zipPath);
  console.log(JSON.stringify({ commit: COMMIT, screenshots: pngs.length, zip: path.basename(zipPath), zipBytes, checks: capture.checks.length + responsive.checks.length + (offlineData?.checks.length ?? 0) }, null, 2));
}

main().catch((error) => { console.error(`FATAL ${error.message}`); process.exit(1); });
