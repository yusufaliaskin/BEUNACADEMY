import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/**
 * V25 campaign runner — DRY-RUN command emitter for the 352-row screenshot plan.
 *
 * It reads SCREENSHOT-INDEX.csv and, for a filtered set of rows, prints the exact
 * command pairs a later wave runs once the owner has unlocked the phone:
 *   1) navigate  -> `adb ... am start -a android.intent.action.VIEW -d "<scheme>://<path>" <pkg>`
 *   2) capture   -> `node scripts/android/v25-device-capture.mjs --name ... --dir ...`
 *
 * This tool NEVER invokes adb or the capture helper itself (no device, no side
 * effects). It only writes commands to stdout, or to a queue script with --queue.
 *
 * Usage:
 *   node scripts/android/v25-campaign-runner.mjs
 *     [--csv <path>] [--screen-id <id>] [--theme <light|dark>] [--role <r>]
 *     [--ui-state <s>] [--scroll <pos>] [--scheme <s>] [--pkg <id>] [--serial <sn>]
 *     [--out <dir>] [--settle <ms>] [--params <json|file>] [--limit <n>]
 *     [--format text|json] [--queue <file>]
 */

const REPO_ROOT = process.cwd();
const DEFAULT_CSV = 'artifacts/visual-review/V25/00-index/SCREENSHOT-INDEX.csv';
const DEFAULT_OUT = 'artifacts/visual-review/V25/01-before';
const DEFAULT_SCHEME = 'beunacademy-qa';
const DEFAULT_PKG = 'dev.beun.academy';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}
function fail(msg) {
  console.error(`[v25-campaign] ERROR: ${msg}`);
  process.exit(1);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; continue; }
        inQuotes = false; continue;
      }
      field += c; continue;
    }
    if (c === '"') { inQuotes = true; continue; }
    if (c === ',') { row.push(field); field = ''; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function loadParams(raw) {
  if (!raw) return {};
  try {
    if (fs.existsSync(raw)) return JSON.parse(fs.readFileSync(raw, 'utf8'));
    return JSON.parse(raw);
  } catch (e) {
    fail(`--params is neither valid JSON nor a readable JSON file: ${e.message}`);
  }
  return {};
}

// Convert an Expo Router route to a deep-link path: drop (group) segments,
// substitute [param] with a fixture value when available.
function routeToDeeplink(route, scheme, params) {
  const rawSegs = String(route).split('/').filter((s) => s.length > 0 && !/^\(.+\)$/.test(s));
  const needsParam = [];
  const segs = rawSegs.map((s) => {
    const m = /^\[(.+)\]$/.exec(s);
    if (!m) return s;
    const key = m[1];
    if (params[key] != null && params[key] !== '') return String(params[key]);
    needsParam.push(key);
    return `<${key}>`;
  });
  const url = segs.length > 0 ? `${scheme}://${segs.join('/')}` : `${scheme}://`;
  return { url, needsParam, isRoot: segs.length === 0 };
}

function safeName(...parts) {
  return parts.map((p) => String(p || '').trim()).join('__').replace(/[^A-Za-z0-9._-]+/g, '-');
}

const USAGE = [
  'Usage: node scripts/android/v25-campaign-runner.mjs [options]  (DRY RUN — emits commands, never invokes adb)',
  '',
  'Reads a screenshot-index CSV and prints the exact navigate + capture command pairs',
  'for the V25 campaign. This tool NEVER runs adb or the capture helper; it only emits',
  'commands for a human to review and run once the device is unlocked.',
  '',
  'Options:',
  '  --csv <path>          index CSV (default artifacts/visual-review/V25/00-index/SCREENSHOT-INDEX.csv)',
  '  --screen-id <id>      filter rows by screen_id',
  '  --theme <light|dark>  filter by theme',
  '  --role <role>         filter by required_role',
  '  --ui-state <state>    filter by ui_state',
  '  --scroll <pos>        filter by scroll_position',
  '  --scheme <scheme>     deep-link scheme (default beunacademy-qa)',
  '  --pkg <id>            application id (default dev.beun.academy)',
  '  --serial <sn>         adb -s serial (default $ANDROID_SERIAL or a <SERIAL> placeholder)',
  '  --out <dir>           capture --dir (default artifacts/visual-review/V25/01-before)',
  '  --settle <ms>         capture --settle (default 1500)',
  '  --params <json|file>  fixture values for dynamic route segments ([id], [courseId], ...)',
  '  --limit <n>           stop after n rows',
  '  --format <text|json>  output shape (default text)',
  '  --queue <file>        also write an executable bash queue (review before running)',
  '  --help, -h            show this help and exit',
  '',
  'Navigation pins the QA package: VIEW intents use',
  '  am start -a android.intent.action.VIEW -d "<scheme>://<path>" -p <pkg>',
  'and the root route uses  am start -n <pkg>/.MainActivity  (CAPTURE-PLAN §2b).',
  '',
].join('\n');

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const csvPath = arg('csv', DEFAULT_CSV);
const csvAbs = path.isAbsolute(csvPath) ? csvPath : path.join(REPO_ROOT, csvPath);
if (!fs.existsSync(csvAbs)) {
  fail(`CSV not found: ${csvAbs}`);
}
const rows = parseCsv(fs.readFileSync(csvAbs, 'utf8'));
if (rows.length < 2) {
  fail('CSV has no data rows');
}
const header = rows[0];
const idx = Object.fromEntries(header.map((h, i) => [h, i]));
for (const need of ['screen_id', 'route', 'theme', 'ui_state', 'scroll_position', 'required_role']) {
  if (idx[need] === undefined) fail(`CSV missing required column: ${need}`);
}

const params = loadParams(arg('params'));
const scheme = arg('scheme', DEFAULT_SCHEME);
const pkg = arg('pkg', DEFAULT_PKG);
const serial = arg('serial', process.env.ANDROID_SERIAL || '<SERIAL>');
const outDir = arg('out', DEFAULT_OUT);
const settle = arg('settle', '1500');
const format = arg('format', 'text');
const limit = Number(arg('limit', '0'));
const filters = {
  screen_id: arg('screen-id'),
  theme: arg('theme'),
  required_role: arg('role'),
  ui_state: arg('ui-state'),
  scroll_position: arg('scroll'),
};

const serialFlag = serial === '<SERIAL>' ? '' : `-s ${serial} `;
const planned = [];
for (const r of rows.slice(1)) {
  if (r.length < header.length) continue;
  const rec = {
    screen_id: r[idx.screen_id],
    route: r[idx.route],
    theme: r[idx.theme],
    ui_state: r[idx.ui_state],
    scroll_position: r[idx.scroll_position],
    required_role: r[idx.required_role],
    blocker_note: r[idx.blocker_note] || '',
  };
  let keep = true;
  for (const [k, v] of Object.entries(filters)) {
    if (v && rec[k] !== v) { keep = false; break; }
  }
  if (!keep) continue;
  const { url, needsParam, isRoot } = routeToDeeplink(rec.route, scheme, params);
  const name = safeName(rec.screen_id, rec.theme, rec.ui_state, rec.scroll_position);
  const navCmd = isRoot
    ? `adb ${serialFlag}shell am start -n ${pkg}/.MainActivity`
    : `adb ${serialFlag}shell am start -a android.intent.action.VIEW -d "${url}" -p ${pkg}`;
  const capCmd = `node scripts/android/v25-device-capture.mjs --name ${name} --dir ${outDir} --wake --settle ${settle} --pkg ${pkg}${serial === '<SERIAL>' ? '' : ` --serial ${serial}`}`;
  planned.push({ ...rec, deeplink: url, needsParam, navCmd, capCmd, name });
}

if (limit > 0) planned.length = Math.min(planned.length, limit);

if (format === 'json') {
  console.log(JSON.stringify(planned, null, 2));
} else {
  console.log(`# V25 campaign — ${planned.length} command pair(s) (DRY RUN, nothing executed)`);
  console.log(`# scheme=${scheme} pkg=${pkg} out=${outDir} serial=${serial}`);
  console.log('# Unlock the phone and set ADB=<sdk>/platform-tools/adb.exe before running these.\n');
  planned.forEach((p, i) => {
    console.log(`# [${i + 1}] ${p.screen_id} | ${p.theme} | role=${p.required_role} | ${p.ui_state}/${p.scroll_position}`);
    console.log(`# route: ${p.route}${p.blocker_note ? ` | ${p.blocker_note}` : ''}`);
    if (p.needsParam.length) {
      console.log(`# NEEDS_PARAM: ${p.needsParam.join(', ')} — supply via --params; navigation omitted`);
    } else {
      console.log(`nav: ${p.navCmd}`);
    }
    console.log(`cap: ${p.capCmd}\n`);
  });
}

const queue = arg('queue');
if (queue) {
  const qAbs = path.isAbsolute(queue) ? queue : path.join(REPO_ROOT, queue);
  const lines = [
    '#!/usr/bin/env bash',
    '# GENERATED by scripts/android/v25-campaign-runner.mjs — DRY-RUN plan, review before running.',
    '# Requires an UNLOCKED device and ADB on PATH or ADB=<sdk>/platform-tools/adb.exe.',
    'set -euo pipefail',
    '',
  ];
  for (const p of planned) {
    lines.push(`# ${p.screen_id} | ${p.theme} | ${p.ui_state}/${p.scroll_position}`);
    if (p.needsParam.length) {
      lines.push(`# TODO param(s): ${p.needsParam.join(', ')} — nav omitted; resolve --params then re-run`);
    } else {
      lines.push(p.navCmd);
    }
    lines.push(p.capCmd);
    lines.push('');
  }
  fs.mkdirSync(path.dirname(qAbs), { recursive: true });
  fs.writeFileSync(qAbs, `${lines.join('\n')}\n`);
  console.error(`[v25-campaign] queue written: ${path.relative(REPO_ROOT, qAbs).replace(/\\/g, '/')} (${planned.length} pairs, ${flag('dry') ? 'dry' : 'emit-only'})`);
}
