import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import pathGuard from '../v25/v25-path-guard.cjs';

/**
 * V25 device capture helper — one named, integrity-checked BEÜN screenshot.
 *
 * Why this shape:
 *  - adb is spawned directly (never through a shell), so Git Bash MSYS path
 *    mangling of "/data/..." cannot corrupt the device paths.
 *  - screencap writes on-device then `adb pull` copies the file; this keeps the
 *    PNG byte-for-byte (no PowerShell/Out-File text translation).
 *  - Every capture is verified (PNG magic + minimum size) and appended to a
 *    sidecar JSONL log for provenance. Fails non-zero on any problem.
 *  - All path/name/overwrite validation runs BEFORE adb is touched, so a bad
 *    invocation cannot escape the artifacts tree or clobber a prior capture.
 *
 * Usage:
 *   node scripts/android/v25-device-capture.mjs --name <label> --dir <folder>
 *     [--adb <path>] [--serial <sn>] [--pkg <id>] [--wake] [--settle <ms>]
 *     [--min-bytes <n>] [--log <path>] [--force]
 *
 * adb resolution order: --adb <path> > $ADB > `adb` on PATH. On this workstation
 * adb is NOT on PATH, so export ADB=<AndroidSdk>/platform-tools/adb.exe (or pass
 * --adb) before running. A hardcoded personal absolute path was removed so the
 * shared helper no longer leaks a username.
 *
 * --dir and --log must resolve inside <repo>/artifacts; --name may not be a
 * dot-only segment or contain path separators. Re-running the same --name in the
 * same --dir is refused unless --force is given (protects BEFORE captures).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const ARTIFACTS_ROOT = path.join(REPO_ROOT, 'artifacts');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DEFAULT_MIN = 100 * 1024;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}
function fail(msg) {
  console.error(`[v25-capture] ERROR: ${msg}`);
  process.exit(1);
}
function sleepSync(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function validateName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    fail('--name is required and must not be empty');
  }
  if (/[\\/\0]/.test(raw)) {
    fail(`--name must not contain path separators: "${raw}"`);
  }
  if (/^\.+$/.test(raw)) {
    fail(`--name must not be a dot-only segment: "${raw}"`);
  }
}
function assertInsideRoot(target, label) {
  const rel = path.relative(ARTIFACTS_ROOT, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    fail(`${label} resolves outside the artifacts root (${ARTIFACTS_ROOT}): "${target}"`);
  }
  // W8 (closes W7-1): a lexical pass is not containment — an NTFS junction created at --dir (no admin,
  // no developer mode) would silently redirect a capture outside the sanctioned evidence tree.
  const g = pathGuard.physicalInsideArtifacts(target, REPO_ROOT);
  if (!g.ok) fail(`${label} is not physically inside the artifacts root (${g.reason})`);
}

const name = arg('name');
const dir = arg('dir');
if (!name || !dir) {
  fail('both --name <label> and --dir <folder> are required');
}
validateName(name);
const safeName = String(name).replace(/[^A-Za-z0-9._-]+/g, '-');
const outDir = path.resolve(REPO_ROOT, dir);
assertInsideRoot(outDir, '--dir');
const logFile = arg('log') ? path.resolve(REPO_ROOT, arg('log')) : path.join(outDir, '_captures.jsonl');
assertInsideRoot(logFile, '--log');
const outFile = path.join(outDir, `${safeName}.png`);
const force = flag('force');
if (!force && existsSync(outFile)) {
  fail(`refusing to overwrite existing capture "${outFile}" (pass --force to replace)`);
}

const adb = arg('adb') || process.env.ADB || 'adb';
if (!existsSync(adb)) {
  fail(`adb not found at "${adb}" (pass --adb or set ADB to the platform-tools adb)`);
}
const serial = arg('serial', process.env.ANDROID_SERIAL || '');
const minBytes = Number(arg('min-bytes', DEFAULT_MIN));
const settle = Number(arg('settle', 400));
const tmp = `/data/local/tmp/beun_cap_${process.pid}.png`;

function adbRun(args, opts = {}) {
  const pre = serial ? ['-s', serial] : [];
  return execFileSync(adb, [...pre, ...args], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, ...opts });
}

let adbVersion = 'unknown';
let device = 'unknown';
try {
  adbVersion = execFileSync(adb, ['version'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
  const listed = execFileSync(adb, ['devices'], { encoding: 'utf8' })
    .split('\n').slice(1).map((l) => l.trim()).filter((l) => l && l.endsWith('\tdevice'));
  if (listed.length === 0) {
    fail('no device in state "device" (check `adb devices`)');
  }
  if (!serial && listed.length > 1) {
    fail(`multiple devices attached; pass --serial (found: ${listed.map((l) => l.split('\t')[0]).join(', ')})`);
  }
  device = (serial || listed[0].split('\t')[0]);
} catch (e) {
  fail(`adb probe failed: ${e.message}`);
}

mkdirSync(outDir, { recursive: true });
if (flag('wake')) {
  adbRun(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
  sleepSync(settle);
}

let captureErr = null;
try {
  adbRun(['shell', 'screencap', '-p', tmp]);
  adbRun(['pull', tmp, outFile]);
} catch (e) {
  captureErr = e.message;
} finally {
  try {
    adbRun(['shell', 'rm', tmp]);
  } catch {
    /* best-effort temp cleanup */
  }
}
if (captureErr) {
  fail(`capture failed: ${captureErr}`);
}
if (!existsSync(outFile)) {
  fail(`pulled file missing: ${outFile}`);
}

const bytes = statSync(outFile).size;
const head = readFileSync(outFile).subarray(0, 8);
const sha256 = createHash('sha256').update(readFileSync(outFile)).digest('hex');
const magicOk = head.equals(PNG_MAGIC);
const sizeOk = bytes >= minBytes;

const row = {
  ts: new Date().toISOString(),
  name: safeName,
  file: path.relative(REPO_ROOT, outFile).replace(/\\/g, '/'),
  bytes,
  sha256,
  pngMagicOk: magicOk,
  sizeOk,
  pkg: arg('pkg', 'dev.beun.academy'),
  device,
  adbVersion,
  ok: magicOk && sizeOk,
};
mkdirSync(path.dirname(logFile), { recursive: true });
appendFileSync(logFile, `${JSON.stringify(row)}\n`);

if (!magicOk) {
  fail(`bad PNG magic in ${outFile}: ${head.toString('hex')}`);
}
if (!sizeOk) {
  fail(`capture too small (${bytes} B < ${minBytes} B) — likely a blank/black frame: ${outFile}`);
}
console.log(`[v25-capture] OK ${row.file} ${bytes} B sha256=${sha256.slice(0, 16)}… log=${path.relative(REPO_ROOT, logFile).replace(/\\/g, '/')}`);
