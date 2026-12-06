#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'pre-release-readiness');
const V14F = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14f');
const STAGE = path.join(OUT, '_stage');
const COMMIT = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim();
const PARENT = '72e6d6f';

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const size = (f) => fs.statSync(f).size;
const dataUri = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;

async function contactSheet() {
  const items = [
    ['Active My Learning — online', path.join(V14F, 'my-learning-active-online.png')],
    ['Active My Learning — offline cache', path.join(V14F, 'my-learning-active-offline.png')],
    ['Home active carousel — offline', path.join(V14F, 'home-active-offline.png')],
    ['Active My Learning — online recovered', path.join(V14F, 'my-learning-active-recovered.png')],
  ];
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const cards = items.map(([label, file]) => `<figure><figcaption>${label}</figcaption>${fs.existsSync(file) ? `<img src="${dataUri(file)}"/>` : '<div class="missing">missing</div>'}</figure>`).join('');
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#0B1530;color:#F7F9FC;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
    h1{font-size:20px;margin:0 0 12px}.sub{color:#8fa0bd;font-size:12px;margin-bottom:18px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
    figure{margin:0;background:#111c33;border-radius:14px;overflow:hidden;border:1px solid #24314d}
    figcaption{padding:8px 10px;font-size:12px;color:#c9d3e3}img{display:block;width:100%;height:auto}
    .missing{padding:40px;text-align:center;color:#ff8a95}
  </style></head><body><h1>BEÜN Academy V14F — Active offline closure</h1><div class="sub">Commit ${COMMIT} · Expo Web RAM cache (native offline NOT_RUN_DEVICE) · QA fixture removed after run</div><div class="grid">${cards}</div></body></html>`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, 'contact-active-offline.png'), fullPage: true });
  await browser.close();
}

async function main() {
  await contactSheet();

  const copy = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
  };

  // Keep docs in the package even though they are also committed in the repo.
  for (const doc of ['V14_SECURITY_AUDIT.md', 'V14_MOBILE_SECURITY.md', 'V14_ACCOUNT_DELETION_CONTRACT.md', 'V14_DISTRIBUTION_AND_STORE_READINESS.md', 'V14_BACKEND_AND_PERFORMANCE.md', 'SUPABASE_ADVISOR_ROLLBACK.md']) {
    copy(path.join(ROOT, 'docs', 'v14', doc), path.join(OUT, 'docs', 'v14', doc));
  }
  copy(path.join(ROOT, 'docs', 'pre-release'), path.join(OUT, 'docs', 'pre-release'));
  // Web handoff is already assembled in OUT/web-handoff; re-sync from docs to avoid drift.
  copy(path.join(ROOT, 'docs', 'web-handoff'), path.join(OUT, 'web-handoff'));
  copy(path.join(ROOT, 'src', 'data', 'supabase', 'hosted.types.ts'), path.join(OUT, 'web-handoff', 'hosted.types.ts'));
  copy(path.join(ROOT, 'src', 'features', 'updates', 'domain', 'releaseManifest.ts'), path.join(OUT, 'web-handoff', 'releaseManifest.contract.ts'));
  fs.mkdirSync(path.join(OUT, 'web-handoff', 'migrations'), { recursive: true });
  for (const migration of ['v14_secure_catalog_views.sql', 'v14_rate_limits.sql', 'v14f_rate_limit_atomicity.sql']) {
    copy(path.join(ROOT, 'supabase', 'migrations', migration), path.join(OUT, 'web-handoff', 'migrations', migration));
  }
  copy(path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v13f', 'cache-measurement.json'), path.join(OUT, 'cache-measurement.json'));
  copy(path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v13f', 'cover-benchmark.json'), path.join(OUT, 'cover-benchmark.json'));
  copy(path.join(V14F, 'v14f-active-offline.json'), path.join(OUT, 'v14f-active-offline.json'));
  copy(path.join(V14F, 'v14f-rate-limit-concurrency.json'), path.join(OUT, 'v14f-rate-limit-concurrency.json'));
  for (const image of ['my-learning-active-online.png', 'my-learning-active-offline.png', 'home-active-offline.png', 'my-learning-active-recovered.png']) {
    copy(path.join(V14F, image), path.join(OUT, 'screens', image));
  }
  for (const video of ['v14f-web-session-dark.webm', 'v14f-auth-flows.webm']) {
    const source = path.join(V14F, 'video', video);
    if (fs.existsSync(source)) copy(source, path.join(OUT, 'video', video));
  }

  fs.writeFileSync(
    path.join(OUT, 'V14F_SOURCE_CHANGES.patch'),
    execFileSync('git', ['diff', PARENT, COMMIT, '--', '.', ':!artifacts'], { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 }).toString(),
  );

  const readJson = (name) => {
    const file = path.join(OUT, name);
    if (!fs.existsSync(file)) throw new Error(`FAIL_CLOSED: missing evidence ${name}`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  const fail = (message) => { throw new Error(`FAIL_CLOSED: ${message}`); };
  const verification = readJson('verification.json');
  const concurrency = readJson('v14f-rate-limit-concurrency.json');
  const active = readJson('v14f-active-offline.json');
  const cache = readJson('cache-measurement.json');
  const production = readJson('production-config.json');

  if (verification.typescript?.exit !== 0) fail('typescript did not exit 0');
  if (verification.eslint?.exit !== 0) fail('eslint did not exit 0');
  if (!(verification.jest?.tests > 0) || verification.jest?.failed !== 0) fail('jest not green');
  if (concurrency.status !== 'PASS' || !concurrency.checks?.every((c) => c.pass)) fail('rate-limit concurrency evidence failed');
  if (active.status !== 'PASS' || !active.checks?.every((c) => c.pass)) fail('active offline evidence failed');
  const lessonScenario = (cache.scenarios || []).find((s) => s.name === 'lesson-1-lesson-2-lesson-1');
  if (!lessonScenario || lessonScenario.duplicateCount !== 0) fail('lesson duplicate evidence missing or non-zero');
  if (production.channel !== 'github' || production.package !== 'dev.beun.academy') fail('production config is not github/dev.beun.academy');

  const includeFiles = [];
  const walk = (dir, base = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['_stage', 'manifest.json'].includes(entry.name) || entry.name.endsWith('.zip') || entry.name.endsWith('.log')) continue;
      const rel = path.join(base, entry.name);
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else includeFiles.push({ file: rel.split(path.sep).join('/'), bytes: size(full), sha256: sha256(full) });
    }
  };
  walk(OUT);

  const manifest = {
    version: 'V14F-PreRelease',
    commit: COMMIT,
    parent: PARENT,
    generatedAt: new Date().toISOString(),
    status: 'READY_FOR_SIGNING_APPROVAL',
    evidenceCommit: verification.commit,
    gates: {
      typescript: { exit: verification.typescript.exit },
      eslint: { exit: verification.eslint.exit, summary: verification.eslint.summary ?? null },
      jest: {
        suites: verification.jest.suites,
        tests: verification.jest.tests,
        passed: verification.jest.passed,
        failed: verification.jest.failed,
      },
      rateLimitConcurrency: {
        status: concurrency.status,
        attempted: concurrency.support?.attempted,
        accepted: concurrency.support?.success,
        limited: concurrency.support?.rateLimited,
        serverErrors: concurrency.support?.serverErrors,
      },
      activeOffline: { status: active.status, checks: active.checks.length },
      lessonRequests: { total: lessonScenario.requests.length, duplicates: lessonScenario.duplicateCount },
      productionConfig: {
        channel: production.channel,
        package: production.package,
        scheme: production.scheme,
        version: production.version,
      },
    },
    externalBlockers: [
      'signing strategy/owner approval',
      'institutional name/logo/legal/retention approval',
      'production SMTP inbox verification and real email tests',
      'public account deletion URL',
      'Supabase backup/monitoring plan',
      'web integration PENDING_WEB_INTEGRATION',
      'signed RC + device QA (E/F gates)',
    ],
    files: includeFiles,
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const entry of fs.readdirSync(OUT)) {
    if (entry === '_stage' || entry.endsWith('.zip')) continue;
    fs.cpSync(path.join(OUT, entry), path.join(STAGE, entry), { recursive: true });
  }
  // Verify the manifest list against the clean staging area, including the manifest itself by exclusion.
  if (includeFiles.some((f) => f.file === 'manifest.json')) fail('manifest must not hash itself');
  for (const entry of includeFiles) {
    const staged = path.join(STAGE, entry.file);
    if (!fs.existsSync(staged) || size(staged) !== entry.bytes || sha256(staged) !== entry.sha256) {
      fail(`staged hash mismatch for ${entry.file}`);
    }
  }
  if (!fs.existsSync(path.join(STAGE, 'manifest.json'))) fail('manifest missing from stage');

  const zipPath = path.join(OUT, 'BEUN-Academy-PreRelease-Readiness.zip');
  fs.rmSync(zipPath, { force: true });
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${STAGE.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`]);
  fs.rmSync(STAGE, { recursive: true, force: true });
  console.log(JSON.stringify({ commit: COMMIT, files: includeFiles.length, zipBytes: size(zipPath) }, null, 2));
}

main().catch((error) => { console.error(`FATAL ${error.message}`); process.exit(1); });
