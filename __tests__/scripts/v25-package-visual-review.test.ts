import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

/**
 * V25 visual-review packager guardrails (A02 W4, extended W5 + W6).
 *
 * The packager must SHIP full-res app PNGs but refuse anything that could leak or that the
 * directive forbids:
 *   - provenanced, non-personal, non-redaction, integrity-valid app PNG  -> INCLUDED (the point)
 *   - un-provenanced app PNG / capture flagged ok:false / pngMagicOk:false / sizeOk:false
 *                                                        -> exit 1 (failed-capture / unprovenanced)
 *   - a packaged PNG that is truncated or below min-bytes -> exit 1 (truncated-png)
 *   - REDACTION_REQUIRED screen without a redacted export variant -> exit 1 (never ship raw)
 *   - personal DEVICE-screen filename (lockscreen/screenlock/aod/...) -> EXCLUDED, not a violation
 *   - the product /settings/app-lock and /notifications screens -> SHIPPED (no over-block)
 *   - a bare device-serial-shaped token in any included text   -> exit 1 (device-serial-shape)
 *   - a raw per-stage _captures.jsonl (with a serial)          -> EXCLUDED (not scanned)
 *
 * Each test builds a self-contained temp tree (no real PII; identifiers are placeholders), so it
 * never depends on the gitignored real capture dirs. The CLI is spawned as an argv array (no shell),
 * so the spaced "BEUN Academy" path cannot corrupt anything. PNG fixtures are >1 KB so they clear
 * the packager's own truncation gate; the deliberate 12-byte TRUNC constant exists only to prove
 * that gate rejects a truncated file.
 */

const REPO_ROOT = process.cwd();
const CLI = path.join(REPO_ROOT, 'scripts', 'release', 'v25-package-visual-review.cjs');
const SENTINEL = 'FAKE-SERIAL-DEVICE'; // W6: replaces the real device serial (was a P2 tracked leak)

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(b: Buffer) { let c = 0xffffffff; for (let i = 0; i < b.length; i += 1) c = (CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8)); return (c ^ 0xffffffff) >>> 0; }
function chunk(t: string, d: Buffer) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, cr]); }
// A gradient PNG that does not compress to nothing -> comfortably >1 KB, like a real screenshot.
function bigPng(w = 120, h = 160, seed = 3): Buffer {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) { raw[y * (1 + w * 3)] = 0; for (let x = 0; x < w; x += 1) { const o = y * (1 + w * 3) + 1 + x * 3; raw[o] = (x * 31 + y * 7 + seed) & 0xff; raw[o + 1] = (x * 13 + y * 57 + seed * 3) & 0xff; raw[o + 2] = (x * 91 + y * 17 + seed * 5) & 0xff; } }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = bigPng(); // valid, >1 KB
const TRUNC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]); // 12-byte truncated header
const bytes = (b: Buffer) => b.length;

const CAPTURES = [
  { name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', bytes: bytes(PNG), sha256: 'a'.repeat(64), device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true },
  { name: 'student-home__light__default__top', file: 'x/01-before/student-home__light__default__top.png', bytes: bytes(PNG), device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true, redaction: 'cover' },
  { name: 'settings-app-lock__light__default__top', file: 'x/01-before/settings-app-lock__light__default__top.png', bytes: bytes(PNG), device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true },
  { name: 'student-notifications__light__default__top', file: 'x/01-before/student-notifications__light__default__top.png', bytes: bytes(PNG), device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true },
].map((o) => JSON.stringify(o)).join('\n') + '\n';
const CSV = 'screen_id,route,theme,ui_state,scroll_position,required_role,blocker_note\n'
  + 'student-course-detail,/courses/x,light,default,top,student,\n'
  + 'student-home,/home,light,default,top,student,"REDACTION_REQUIRED: cover account e-mail cells"\n';

function buildTree(opts: { orphan?: boolean; dropVariant?: boolean; rawLog?: boolean; failed?: boolean; trunc?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-pkg-'));
  const exp = path.join(dir, '00-index', 'export');
  const before = path.join(dir, '01-before');
  fs.mkdirSync(exp, { recursive: true });
  fs.mkdirSync(before, { recursive: true });
  if (opts.failed) {
    // A capture row that failed its own integrity checks must NOT grant provenance.
    const bad = { name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', bytes: 12, device: SENTINEL, ok: false, pngMagicOk: true, sizeOk: false };
    fs.writeFileSync(path.join(exp, '_captures.jsonl'), JSON.stringify(bad) + '\n');
  } else {
    fs.writeFileSync(path.join(exp, '_captures.jsonl'), CAPTURES);
  }
  fs.writeFileSync(path.join(exp, 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: '<device-serial>' } }) + '\n');
  if (!opts.dropVariant) fs.writeFileSync(path.join(exp, 'student-home__light__default__top.png'), opts.trunc ? TRUNC : PNG);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(dir, '00-index', 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: SENTINEL } }) + '\n'); // raw -> excluded, sentinel-safe
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), opts.trunc ? TRUNC : PNG); // provenanced -> included
  fs.writeFileSync(path.join(before, 'student-home__light__default__top.png'), PNG); // redaction raw -> skipped
  fs.writeFileSync(path.join(before, 'settings-app-lock__light__default__top.png'), PNG); // product screen -> MUST ship
  fs.writeFileSync(path.join(before, 'student-notifications__light__default__top.png'), PNG); // product screen -> MUST ship
  fs.writeFileSync(path.join(before, 'helper-proof__light.png'), PNG); // personal name -> excluded
  fs.writeFileSync(path.join(before, 'notes.txt'), 'clean evidence\n');
  if (opts.orphan) fs.writeFileSync(path.join(before, 'orphan-no-prov.png'), PNG); // no provenance -> exit 1
  if (opts.rawLog) fs.writeFileSync(path.join(before, '_captures.jsonl'),
    JSON.stringify({ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', device: SENTINEL }) + '\n');
  return dir;
}

function pack(dir: string, zipName = 'out.zip') {
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [CLI, '--stage', 'before', '--v25', dir, '--out', out, '--zip-name', zipName, '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { r, zip: path.join(out, zipName) };
}

function packStage(dir: string, stage: string, zipName = 'out.zip') {
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [CLI, '--stage', stage, '--v25', dir, '--out', out, '--zip-name', zipName, '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { r, zip: path.join(out, zipName) };
}

/** Tree for the derived-composite exemption + personal-screen filter on 05-contact-sheets. */
function buildDerivedTree(opts: { alsoInComparisons?: boolean; personalSheet?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-cs-'));
  const exp = path.join(dir, '00-index', 'export');
  const sheets = path.join(dir, '05-contact-sheets');
  const comps = path.join(dir, '04-comparisons');
  fs.mkdirSync(exp, { recursive: true });
  fs.mkdirSync(sheets, { recursive: true });
  fs.writeFileSync(path.join(exp, '_captures.jsonl'), ''); // empty: no provenance rows at all -> only derived may ship
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png'), PNG);
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify({ derived: true, tiles: [] }) + '\n');
  if (opts.personalSheet) fs.writeFileSync(path.join(sheets, 'lockscreen__dark__default__top.png'), PNG); // personal, must be excluded even though 05 is provenance-exempt
  if (opts.alsoInComparisons) { fs.mkdirSync(comps, { recursive: true }); fs.writeFileSync(path.join(comps, 'sheet-comparisons.png'), PNG); }
  return dir;
}

test('ships provenanced app PNG + redacted variant, skips redaction-raw, excludes personal + raw metadata', () => {
  const dir = buildTree();
  try {
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('01-before/student-course-detail__light__default__top.png')).toBe(true);
    expect(names.has('00-index/export/student-home__light__default__top.png')).toBe(true);
    expect(names.has('00-index/export/DEVICE-METADATA.json')).toBe(true);
    expect(names.has('00-index/SCREENSHOT-INDEX.csv')).toBe(true);
    expect(names.has('01-before/student-home__light__default__top.png')).toBe(false);
    expect(names.has('01-before/helper-proof__light.png')).toBe(false);
    expect(names.has('00-index/DEVICE-METADATA.json')).toBe(false);
    expect(j.appPngCount).toBe(3); // course-detail + app-lock + notifications (all product, all shipped)
    expect(j.excluded_personal_png).toContain('01-before/helper-proof__light.png');
    expect(j.skipped_raw_pending_redaction.length).toBe(1);
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6 over-block guard: the product app-lock and notifications screens still ship', () => {
  const dir = buildTree();
  try {
    const { r } = pack(dir);
    expect(r.status).toBe(0);
    const names = new Set(JSON.parse(r.stdout).files.map((f: { name: string }) => f.name));
    expect(names.has('01-before/settings-app-lock__light__default__top.png')).toBe(true);
    expect(names.has('01-before/student-notifications__light__default__top.png')).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('refuses to package an un-provenanced app PNG and writes no ZIP', () => {
  const dir = buildTree({ orphan: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('refuses a REDACTION_REQUIRED screen with no redacted export variant and writes no ZIP', () => {
  const dir = buildTree({ dropVariant: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/missing-redaction/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('EXCLUDES a raw per-stage _captures.jsonl (with a sentinel serial) instead of failing the leak scan', () => {
  const dir = buildTree({ rawLog: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(new Set(j.files.map((f: { name: string }) => f.name)).has('01-before/_captures.jsonl')).toBe(false);
    expect(j.skipped_raw_index_metadata).toContain('01-before/_captures.jsonl');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a capture row flagged ok:false / sizeOk:false is NOT provenance -> failed-capture, no ZIP', () => {
  const dir = buildTree({ failed: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/failed-capture|unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a truncated (<min-bytes) PNG on disk is refused even with a valid provenance row', () => {
  const dir = buildTree({ trunc: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/truncated-png|below min|not a valid png/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a bare device-serial-shaped token in an included text entry fails the leak scan; sentinels pass', () => {
  const dir = buildTree();
  try {
    fs.writeFileSync(path.join(dir, '00-index', 'export', '_probe.txt'), 'device serial Q7W3E9R2T5Y1 seen in prose\n');
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/device-serial-shape|leak:device/i);
    expect(fs.existsSync(zip)).toBe(false);
    // Now replace the leak with the sentinel + placeholder -> must ship (exit 0).
    fs.writeFileSync(path.join(dir, '00-index', 'export', '_probe.txt'), 'device: <device-serial> fallback ' + SENTINEL + '\n');
    const { r: r2 } = pack(dir, 'ok2.zip');
    expect(r2.status).toBe(0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('derived contact sheet under 05-contact-sheets ships with no provenance row', () => {
  const dir = buildDerivedTree();
  try {
    const { r, zip } = packStage(dir, 'comparisons');
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('05-contact-sheets/sheet-comparisons.png')).toBe(true);
    expect(names.has('05-contact-sheets/sheet-comparisons.png.manifest.json')).toBe(true);
    expect(j.derived_contact_sheets).toContain('05-contact-sheets/sheet-comparisons.png');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a personal lockscreen-named PNG is excluded even under the provenance-exempt 05 dir', () => {
  const dir = buildDerivedTree({ personalSheet: true });
  try {
    const { r, zip } = packStage(dir, 'comparisons');
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('05-contact-sheets/lockscreen__dark__default__top.png')).toBe(false);
    expect(j.excluded_personal_png).toContain('05-contact-sheets/lockscreen__dark__default__top.png');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the same un-provenanced PNG under 04-comparisons is refused (exemption scoped to 05 only)', () => {
  const dir = buildDerivedTree({ alsoInComparisons: true });
  try {
    const { r, zip } = packStage(dir, 'comparisons');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
