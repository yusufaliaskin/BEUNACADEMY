import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

/**
 * V25 contact-sheet producer guardrails (A02 W5).
 *
 * The producer montages a folder of app PNGs into one grid sheet for the external review
 * ZIP (the 05-contact-sheets surface the packager consumes). It is Python+Pillow under the
 * hood but Node owns every safety property: it must refuse empty input, refuse output outside
 * the artifacts tree, drop personal-screen filenames, and emit an auditable per-tile manifest.
 *
 * No new npm dependency: Pillow is invoked via spawnSync with an argv array (no shell), so the
 * spaced "BEUN Academy" path cannot be mangled.
 */

const REPO_ROOT = process.cwd();
const CLI = path.join(REPO_ROOT, 'scripts', 'android', 'v25-contact-sheet.cjs');
const T = path.join(REPO_ROOT, 'artifacts', 'visual-review', 'V25', `__pkgtest-${process.pid}`);

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(b: Buffer) { let c = 0xffffffff; for (let i = 0; i < b.length; i += 1) c = (CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8)); return (c ^ 0xffffffff) >>> 0; }
function chunk(t: string, d: Buffer) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]); }
function png(w: number, h: number, rgb: [number, number, number]) {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) { raw[y * (1 + w * 3)] = 0; for (let x = 0; x < w; x += 1) { const o = y * (1 + w * 3) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

beforeAll(() => {
  const probe = spawnSync('python', ['-c', 'import PIL'], { encoding: 'utf8' });
  if (probe.status !== 0) throw new Error('contact-sheet producer requires Python+Pillow; `python -c "import PIL"` failed in this environment');
});

afterAll(() => { fs.rmSync(T, { recursive: true, force: true }); });

function run(args: string[]) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
}

test('refuses an empty input directory and writes nothing', () => {
  const dir = path.join(T, 'empty');
  const out = path.join(T, 'out', 'sheet.png');
  fs.mkdirSync(dir, { recursive: true });
  const r = run(['--in', path.relative(REPO_ROOT, dir), '--out', path.relative(REPO_ROOT, out)]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/no non-personal PNGs|nothing to montage/i);
  expect(fs.existsSync(out)).toBe(false);
});

test('refuses an --out outside the artifacts tree (path confinement)', () => {
  const dir = path.join(T, 'one');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'student-login__light__default__top.png'), png(40, 40, [10, 20, 30]));
  const r = run(['--in', path.relative(REPO_ROOT, dir), '--out', path.join(os.tmpdir(), 'escape.png')]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/inside the artifacts/i);
});

test('W6: refuses an --in directory outside the artifacts tree (input confinement)', () => {
  const dir = path.join(os.tmpdir(), `beun-cs-in-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'student-home__light__default__top.png'), png(40, 40, [9, 9, 9]));
  const outRel = path.join('artifacts', 'visual-review', 'V25', `__pkgtest-${process.pid}`, 'in-confine.png');
  try {
    const r = run(['--in', dir, '--out', outRel]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/inside the artifacts|--in/i);
    expect(fs.existsSync(path.join(REPO_ROOT, outRel))).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: an out-of-artifacts source is never montaged even if a personal marker is present', () => {
  // Locksreen/personal frames must be dropped by the producer regardless of where they came from.
  const dir = path.join(T, 'personaldrop');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'grid-lockscreen__dark__default__top.png'), png(40, 40, [1, 1, 1]));
  fs.writeFileSync(path.join(dir, 'student-home__light__default__top.png'), png(40, 40, [2, 2, 2]));
  const outRel = path.join('artifacts', 'visual-review', 'V25', `__pkgtest-${process.pid}`, 'pd.png');
  const r = run(['--in', path.relative(REPO_ROOT, dir), '--out', outRel]);
  expect(r.status).toBe(0);
  const man = JSON.parse(fs.readFileSync(`${path.join(REPO_ROOT, outRel)}.manifest.json`, 'utf8'));
  expect(man.tiles.length).toBe(1);
  expect(man.tiles.some((t: { label: string }) => /lockscreen/.test(t.label))).toBe(false);
});

test('W8: a junction as --in is refused (containment is physical, not lexical)', () => {
  const ext = path.join(os.tmpdir(), `beun-cs-jn-${process.pid}`);
  fs.rmSync(ext, { recursive: true, force: true });
  fs.mkdirSync(ext, { recursive: true });
  fs.writeFileSync(path.join(ext, 'student-login__light__default__top.png'), png(40, 40, [7, 7, 7]));
  const link = path.join(T, 'jn-in');
  fs.mkdirSync(T, { recursive: true });
  try { fs.mkdirSync(link); fs.rmdirSync(link); } catch { /* fresh */ }
  fs.symlinkSync(ext, link, 'junction');
  const outRel = path.join('artifacts', 'visual-review', 'V25', `__pkgtest-${process.pid}`, 'jn.png');
  try {
    const r = run(['--in', path.relative(REPO_ROOT, link), '--out', outRel]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/junction|symlink|reparse/i);
    expect(fs.existsSync(path.join(REPO_ROOT, outRel))).toBe(false);
    // The junction target (outside the repo) must be untouched by the refusal.
    expect(fs.existsSync(path.join(ext, 'student-login__light__default__top.png'))).toBe(true);
  } finally { try { fs.rmdirSync(link); } catch { /* gone */ } fs.rmSync(ext, { recursive: true, force: true }); }
});

test('montages 1 PNG, emits a valid sheet + derived manifest, and drops a personal filename', () => {
  const dir = path.join(T, 'multi');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'student-login__light__default__top.png'), png(60, 80, [200, 40, 60]));
  fs.writeFileSync(path.join(dir, 'instructor-dashboard__dark__default__top.png'), png(60, 80, [10, 120, 200]));
  fs.writeFileSync(path.join(dir, 'helper-proof__light__default__top.png'), png(40, 40, [0, 0, 0])); // must be dropped
  const outRel = path.join('artifacts', 'visual-review', 'V25', `__pkgtest-${process.pid}`, 'out', 'sheet.png');
  const r = run(['--in', path.relative(REPO_ROOT, dir), '--out', outRel, '--cols', '2']);
  expect(r.status).toBe(0);
  const outAbs = path.join(REPO_ROOT, outRel);
  expect(fs.existsSync(outAbs)).toBe(true);
  expect(fs.readFileSync(outAbs).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  const man = JSON.parse(fs.readFileSync(`${outAbs}.manifest.json`, 'utf8'));
  expect(man.derived).toBe(true);
  expect(man.tiles.length).toBe(2); // 3 files in dir, helper-proof dropped
  expect(man.tiles.some((t: { label: string }) => /helper-proof/.test(t.label))).toBe(false);
  expect(man.tiles.every((t: { sha256: string }) => /^[0-9a-f]{64}$/.test(t.sha256))).toBe(true);
});
