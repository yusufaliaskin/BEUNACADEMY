import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

/**
 * V25 visual-review packager guardrails (A02 W4, extended W5 + W6, hardened W7).
 *
 * The packager must SHIP full-res app PNGs but refuse anything that could leak or that the
 * directive forbids. W7 (fixes A04's W6 findings) adds the fail-closed layers:
 *   W6-1 --v25/--stagedir/--out/--idx/--csv all resolve INSIDE artifacts/; the derived contact-sheet
 *          exemption is keyed on the CANONICAL <v25Root>/05-contact-sheets (never a basename) and is
 *          EARNED by a valid sibling manifest (schema + sheetSha256 == file on disk + non-personal tiles).
 *   W6-2 a provenanced PNG must match its row's bytes + sha256; a healthy row missing them is refused.
 *   W6-3 --min-png may only raise the 1024-byte floor; below it is a usage refusal (exit 2).
 *   W6-4 the serial-SHAPE rule requires letter/digit INTERLEAVING (benign tokens drop out) and the
 *          matched value is MASKED in the printed violation (first 2 chars + length).
 *   W6-5 zero app/contact-sheet PNGs, or an absent stage dir, is a refusal — no --allow-empty knob.
 *
 * Every fixture tree lives under artifacts/visual-review/V25/__pkgtest-pkg-<pid>/ (gitignored) so it
 * satisfies the artifacts confinement the packager now enforces; the deliberate os.tmpdir() cases
 * exist ONLY to prove out-of-tree paths are refused. No real PII: identifiers are placeholders and
 * SENTINEL replaces the real device serial. PNG fixtures are >1 KB so they clear the truncation gate
 * unless a test deliberately breaks them. The CLI is spawned as an argv array (no shell).
 */

const REPO_ROOT = process.cwd();
const CLI = path.join(REPO_ROOT, 'scripts', 'release', 'v25-package-visual-review.cjs');
const SENTINEL = 'FAKE-SERIAL-DEVICE'; // W6: replaces the real device serial (was a P2 tracked leak)
const PKGROOT = path.join(REPO_ROOT, 'artifacts', 'visual-review', 'V25', `__pkgtest-pkg-${process.pid}`);

const sha256hex = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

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
const PNG = bigPng(); // valid, >1 KB, distinct SHA-256 from any other buffer
const TRUNC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]); // 12-byte truncated header
const CSV = 'screen_id,route,theme,ui_state,scroll_position,required_role,blocker_note\n'
  + 'student-course-detail,/courses/x,light,default,top,student,\n'
  + 'student-home,/home,light,default,top,student,"REDACTION_REQUIRED: cover account e-mail cells"\n';

afterAll(() => { fs.rmSync(PKGROOT, { recursive: true, force: true }); });

function mkTree(tag: string, withBefore = true) {
  const dir = path.join(PKGROOT, tag);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, '00-index', 'export'), { recursive: true });
  if (withBefore) fs.mkdirSync(path.join(dir, '01-before'), { recursive: true });
  return dir;
}
function writeCaptures(expDir: string, rows: unknown[]) {
  fs.writeFileSync(path.join(expDir, '_captures.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
}
const healthyRow = (name: string, buf: Buffer, extra: Record<string, unknown> = {}) => ({
  name, file: `x/01-before/${name}.png`, bytes: buf.length, sha256: sha256hex(buf),
  device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true, ...extra,
});

/** A clean, complete BEFORE tree: 3 shippable product PNGs + a redaction screen with its variant. */
function buildCleanTree(tag: string) {
  const dir = mkTree(tag);
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  const shipped = ['student-course-detail__light__default__top', 'settings-app-lock__light__default__top', 'student-notifications__light__default__top'];
  const rows = shipped.map((n) => healthyRow(n, PNG));
  rows.push(healthyRow('student-home__light__default__top', PNG, { redaction: 'cover' })); // redaction raw -> variant ships
  writeCaptures(exp, rows);
  for (const n of shipped) fs.writeFileSync(path.join(before, `${n}.png`), PNG);
  fs.writeFileSync(path.join(before, 'student-home__light__default__top.png'), PNG); // raw redaction -> skipped
  fs.writeFileSync(path.join(before, 'helper-proof__light.png'), PNG); // personal name -> excluded
  fs.writeFileSync(path.join(before, 'notes.txt'), 'clean evidence\n');
  fs.writeFileSync(path.join(exp, 'student-home__light__default__top.png'), PNG); // redacted variant ships
  fs.writeFileSync(path.join(exp, 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: '<device-serial>' } }) + '\n');
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(dir, '00-index', 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: SENTINEL } }) + '\n'); // raw -> excluded
  return dir;
}

function pack(dir: string, opts: { stage?: string; zipName?: string; extra?: string[] } = {}) {
  const stage = opts.stage ?? 'before';
  const zipName = opts.zipName ?? 'out.zip';
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [CLI, '--stage', stage, '--v25', dir, '--out', out, '--zip-name', zipName, '--json', ...(opts.extra ?? [])], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { r, zip: path.join(out, zipName) };
}

/** Valid sibling manifest for a derived contact sheet (mirrors v25-contact-sheet.cjs output). */
function validSheetManifest(sheetBuf: Buffer, tiles: { label: string }[]) {
  return {
    schema: 'beun-v25-contact-sheet/1', derived: true,
    sheetSha256: sha256hex(sheetBuf),
    tiles: tiles.map((t) => ({ path: `x/${t.label}.png`, label: t.label, bytes: 1, sha256: sha256hex(Buffer.from(t.label)) })),
  };
}
/** Comparisons tree: a CANONICAL 05-contact-sheets derived sheet (optionally broken) + no raw app rows. */
function buildDerivedTree(tag: string, opts: { manifest?: 'valid' | 'absent' | 'tampered' | 'personalTile' | 'badSchema'; alsoInComparisons?: boolean; personalSheet?: boolean } = {}) {
  const dir = mkTree(tag, false);
  fs.mkdirSync(path.join(dir, '04-comparisons'), { recursive: true });
  const sheets = path.join(dir, '05-contact-sheets');
  const exp = path.join(dir, '00-index', 'export');
  fs.mkdirSync(sheets, { recursive: true });
  writeCaptures(exp, []); // no per-capture rows: only derived may ship
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png'), PNG);
  const mode = opts.manifest ?? 'valid';
  if (mode === 'absent') { /* no manifest written -> derived-manifest-missing */ }
  else if (mode === 'tampered') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(Buffer.from('DIFFERENT'), [{ label: 'student-home' }])) + '\n');
  else if (mode === 'personalTile') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, [{ label: 'student-home' }, { label: 'lockscreen' }])) + '\n');
  else if (mode === 'badSchema') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify({ schema: 'wrong/1', derived: true, sheetSha256: sha256hex(PNG), tiles: [] }) + '\n');
  else fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, [{ label: 'student-home' }, { label: 'student-course-detail' }])) + '\n');
  if (opts.personalSheet) fs.writeFileSync(path.join(sheets, 'lockscreen__dark__default__top.png'), PNG);
  if (opts.alsoInComparisons) fs.writeFileSync(path.join(dir, '04-comparisons', 'sheet-comparisons.png'), PNG);
  return dir;
}

// ---------- W6 baseline behaviours (kept) ----------
test('ships provenanced app PNG + redacted variant, skips redaction-raw, excludes personal + raw metadata', () => {
  const dir = buildCleanTree('clean');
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
    expect(j.appPngCount).toBe(3);
    expect(j.excluded_personal_png).toContain('01-before/helper-proof__light.png');
    expect(j.skipped_raw_pending_redaction.length).toBe(1);
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6 over-block guard: the product app-lock and notifications screens still ship', () => {
  const dir = buildCleanTree('overblock');
  try {
    const { r } = pack(dir);
    expect(r.status).toBe(0);
    const names = new Set(JSON.parse(r.stdout).files.map((f: { name: string }) => f.name));
    expect(names.has('01-before/settings-app-lock__light__default__top.png')).toBe(true);
    expect(names.has('01-before/student-notifications__light__default__top.png')).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('refuses to package an un-provenanced app PNG and writes no ZIP', () => {
  const dir = buildCleanTree('orphan');
  try {
    fs.writeFileSync(path.join(dir, '01-before', 'orphan-no-prov.png'), PNG); // no row -> exit 1
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('refuses a REDACTION_REQUIRED screen with no redacted export variant and writes no ZIP', () => {
  const dir = buildCleanTree('redact');
  try {
    fs.rmSync(path.join(dir, '00-index', 'export', 'student-home__light__default__top.png'));
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/missing-redaction/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('EXCLUDES a raw per-stage _captures.jsonl (with a sentinel serial) instead of failing the leak scan', () => {
  const dir = buildCleanTree('rawlog');
  try {
    fs.writeFileSync(path.join(dir, '01-before', '_captures.jsonl'), JSON.stringify({ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', device: SENTINEL }) + '\n');
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(new Set(j.files.map((f: { name: string }) => f.name)).has('01-before/_captures.jsonl')).toBe(false);
    expect(j.skipped_raw_index_metadata).toContain('01-before/_captures.jsonl');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a capture row flagged ok:false / sizeOk:false is NOT provenance -> failed-capture, no ZIP', () => {
  const dir = mkTree('failed');
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  writeCaptures(exp, [{ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', bytes: TRUNC.length, sha256: sha256hex(TRUNC), device: SENTINEL, ok: false, pngMagicOk: true, sizeOk: false }]);
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), PNG); // file is fine but row is unhealthy
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/failed-capture/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6: a truncated (<floor) PNG on disk is refused even when its provenance row matches it', () => {
  const dir = mkTree('trunc');
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  writeCaptures(exp, [healthyRow('student-course-detail__light__default__top', TRUNC)]); // honest row over a 12-byte file
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), TRUNC);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/truncated-png|below min|not a valid png/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W6/W7: a serial-SHAPE token in an included text fails the leak scan AND is masked; benign tokens pass', () => {
  const dir = buildCleanTree('leak');
  try {
    fs.writeFileSync(path.join(dir, '00-index', 'export', '_probe.txt'), 'device serial Q7W3E9R2T5Y1 seen in prose\n');
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/device-serial-shape/i);
    expect(r.stderr).toContain('Q7');            // masked prefix shown
    expect(r.stderr).not.toContain('Q7W3E9R2T5Y1'); // full value never printed
    expect(fs.existsSync(zip)).toBe(false);
    // W6-4 over-block guard: benign tokens must NOT trip the shape rule -> exit 0.
    fs.writeFileSync(path.join(dir, '00-index', 'export', '_probe.txt'),
      'BEUNACADEMY25 QWERTY12345 MANIFEST2025 SCREENSHOT1 20261214090006 arm64-v8a TP1A.220624.014.B1 2026-12-17T12:00:00.000Z <device-serial> ' + SENTINEL + '\n');
    const { r: r2 } = pack(dir, { zipName: 'ok2.zip' });
    expect(r2.status).toBe(0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('derived contact sheet under the canonical 05 dir ships with an earned manifest', () => {
  const dir = buildDerivedTree('derived-ok');
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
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
  const dir = buildDerivedTree('derived-personal', { personalSheet: true });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('05-contact-sheets/lockscreen__dark__default__top.png')).toBe(false);
    expect(j.excluded_personal_png).toContain('05-contact-sheets/lockscreen__dark__default__top.png');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the same un-provenanced PNG under 04-comparisons is refused (exemption scoped to 05 only)', () => {
  const dir = buildDerivedTree('derived-04', { alsoInComparisons: true });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W7: W6-1 confinement + earned derived exemption ----------
test('W7: a --stagedir outside the artifacts tree is refused (no ZIP)', () => {
  const dir = buildCleanTree('ext-stagedir');
  const outside = path.join(os.tmpdir(), `beun-outside-${process.pid}`, '05-contact-sheets');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'sheet.png'), PNG);
  try {
    const out = path.join(dir, 'out');
    const r = spawnSync(process.execPath, [CLI, '--stage', 'comparisons', '--v25', dir, '--out', out, '--stagedir', outside, '--zip-name', 'x.zip'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/outside the artifacts/i);
    expect(fs.existsSync(path.join(out, 'x.zip'))).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(path.dirname(outside), { recursive: true, force: true }); }
});

test('W7: a --v25 root outside the artifacts tree is refused', () => {
  const outside = path.join(os.tmpdir(), `beun-outside-v25-${process.pid}`);
  fs.mkdirSync(path.join(outside, '00-index', 'export'), { recursive: true });
  fs.mkdirSync(path.join(outside, '01-before'), { recursive: true });
  const outIn = path.join(PKGROOT, 'v25-outside-out'); // --out is legit (inside artifacts) so the --v25 refusal is what fires
  try {
    const r = spawnSync(process.execPath, [CLI, '--stage', 'before', '--v25', outside, '--out', outIn, '--zip-name', 'x.zip'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/--v25 resolves outside the artifacts/i);
  } finally { fs.rmSync(outside, { recursive: true, force: true }); fs.rmSync(outIn, { recursive: true, force: true }); }
});

test('W7: a --out outside the artifacts tree is refused', () => {
  const dir = buildCleanTree('ext-out');
  const outEsc = path.join(os.tmpdir(), `beun-esc-out-${process.pid}`);
  try {
    const r = spawnSync(process.execPath, [CLI, '--stage', 'before', '--v25', dir, '--out', outEsc, '--zip-name', 'x.zip'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/--out must resolve inside the artifacts/i);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outEsc, { recursive: true, force: true }); }
});

test('W7: a derived sheet whose manifest sheetSha256 does not match the file is refused (tampered)', () => {
  const dir = buildDerivedTree('derived-tamper', { manifest: 'tampered' });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/derived-sha-mismatch/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a derived sheet with no sibling manifest is refused (unearned exemption)', () => {
  const dir = buildDerivedTree('derived-nomanifest', { manifest: 'absent' });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/derived-manifest-missing/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a derived sheet manifest listing a personal tile is refused', () => {
  const dir = buildDerivedTree('derived-personaltile', { manifest: 'personalTile' });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/derived-tile-personal/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a wrong-schema sibling manifest does not earn the exemption', () => {
  const dir = buildDerivedTree('derived-badschema', { manifest: 'badSchema' });
  try {
    const { r } = pack(dir, { stage: 'comparisons' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/derived-manifest-missing/i);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a folder NAMED 05-contact-sheets but not at the canonical location gets no exemption', () => {
  const dir = mkTree('basename-trick', false);
  const fake = path.join(dir, 'elsewhere', '05-contact-sheets');
  const exp = path.join(dir, '00-index', 'export');
  fs.mkdirSync(fake, { recursive: true });
  writeCaptures(exp, []);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(fake, 'sheet.png'), PNG);
  fs.writeFileSync(path.join(fake, 'sheet.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, [{ label: 'student-home' }])) + '\n');
  try {
    const out = path.join(dir, 'out');
    const r = spawnSync(process.execPath, [CLI, '--stage', 'comparisons', '--v25', dir, '--out', out, '--stagedir', fake, '--zip-name', 'x.zip', '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i); // basename no longer grants exemption
    expect(fs.existsSync(path.join(out, 'x.zip'))).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W7: W6-5 empty / missing stage dir ----------
test('W7: a stage that would ship zero app PNGs is refused (empty-package, no ZIP)', () => {
  const dir = mkTree('empty');
  writeCaptures(path.join(dir, '00-index', 'export'), []);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(dir, '01-before', 'notes.txt'), 'no pngs here\n'); // only text, no shippable PNG
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/empty-package/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a fully missing stage dir is refused (missing-stage-dir)', () => {
  const dir = mkTree('nostagedir', false); // 01-before never created
  writeCaptures(path.join(dir, '00-index', 'export'), []);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/missing-stage-dir/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W7: W6-2 provenance bytes/sha re-verification ----------
test('W7: a small PNG under a row claiming full-res bytes is refused (provenance-bytes-mismatch)', () => {
  const dir = mkTree('bytesmismatch');
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), PNG);
  writeCaptures(exp, [{ ...healthyRow('student-course-detail__light__default__top', PNG), bytes: 2_457_999 }]); // row LIES about size
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/provenance-bytes-mismatch/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a substituted PNG with matching size but wrong SHA is refused (provenance-sha-mismatch)', () => {
  const dir = mkTree('shamismatch');
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  const claimed = bigPng(120, 160, 3); // same bytes as what we will actually write? ensure equal length
  const onDisk = bigPng(120, 160, 7); // different content, same dimensions -> same byte length, different sha
  if (claimed.length !== onDisk.length) { /* keep lengths equal so only the sha differs */ }
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), onDisk);
  writeCaptures(exp, [{ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', bytes: onDisk.length, sha256: sha256hex(claimed), device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true }]);
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/provenance-sha-mismatch/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a healthy row missing bytes/sha256 is refused as provenance-incomplete (not trusted)', () => {
  const dir = mkTree('incomplete');
  const before = path.join(dir, '01-before');
  const exp = path.join(dir, '00-index', 'export');
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), PNG);
  writeCaptures(exp, [{ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', device: '<device-serial>', ok: true, pngMagicOk: true, sizeOk: true }]); // no bytes/sha256
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/provenance-incomplete/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W7: W6-3 floor + arg hygiene ----------
test('W7: --min-png below the 1024 floor is a usage refusal (exit 2)', () => {
  const dir = buildCleanTree('minpng');
  try {
    const { r, zip } = pack(dir, { extra: ['--min-png', '8'] });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/--min-png/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W7: a --zip-name containing a path separator is a usage refusal (exit 2)', () => {
  const dir = buildCleanTree('zipname');
  try {
    const { r } = pack(dir, { zipName: '../evil.zip' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/zip-name/i);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
