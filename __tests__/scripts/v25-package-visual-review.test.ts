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
 * satisfies the artifacts confinement the packager enforces; the deliberate os.tmpdir() cases exist
 * ONLY to prove out-of-tree paths are refused. No real PII: identifiers are placeholders and
 * SENTINEL replaces the real device serial. PNG fixtures are >1 KB so they clear the truncation gate
 * unless a test deliberately breaks them. The CLI is spawned as an argv array (no shell).
 *
 * W8 (fixes A04's W7 findings) adds:
 *   W7-1 containment is PHYSICAL, not lexical: an NTFS junction (fs.symlinkSync type 'junction',
 *          which needs no admin and no developer mode) given as --stagedir/--v25/--out is refused at
 *          exit 1, and a junction NESTED inside a stage dir is skipped by walk() so it can never ship.
 *   W7-2 a personal PNG's sidecar manifest is excluded too (excluded_personal_sidecar).
 *   W7-3 the earned contact-sheet manifest is verified against files on disk: non-empty tiles,
 *          each tile path present + inside artifacts + SHA-256 equal + non-personal basename.
 *   W7-4 a PNG under 00-index/export/ must be accounted for (healthy row, or a <stem>__redacted.png
 *          variant of a REDACTION_REQUIRED screen) — otherwise export-png-unprovenanced, exit 1.
 */

const REPO_ROOT = process.cwd();
const CLI = path.join(REPO_ROOT, 'scripts', 'release', 'v25-package-visual-review.cjs');
const SENTINEL = 'FAKE-SERIAL-DEVICE'; // W6: replaces the real device serial (was a P2 tracked leak)
const PKGROOT = path.join(REPO_ROOT, 'artifacts', 'visual-review', 'V25', `__pkgtest-pkg-${process.pid}`);
const JUNCTIONS: string[] = []; // created junction links, removed with plain rmdir in afterAll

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

afterAll(() => {
  for (const j of JUNCTIONS) { try { fs.rmdirSync(j); } catch { /* already gone */ } }
  fs.rmSync(PKGROOT, { recursive: true, force: true });
});

/**
 * A junction is NOT a symlink that can be rmSync'd away: removing it must not traverse into the
 * target, so each one is tracked and dropped with a plain rmdir before the tree sweep.
 */
function mkJunction(linkPath: string, target: string) {
  try { fs.mkdirSync(linkPath, { recursive: true }); fs.rmdirSync(linkPath); } catch { /* fresh */ }
  fs.symlinkSync(target, linkPath, 'junction');
  JUNCTIONS.push(linkPath);
}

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

/**
 * Real tile files under 04-comparisons, so a contact-sheet manifest can be EARNED rather than
 * asserted (W8/W7-3): every tile must exist on disk with the SHA-256 the manifest claims.
 * Returns repo-relative tile objects shaped exactly like v25-contact-sheet.cjs output.
 */
function mkRealTiles(dir: string, labels: string[]) {
  const cmp = path.join(dir, '04-comparisons');
  fs.mkdirSync(cmp, { recursive: true });
  return labels.map((label, i) => {
    const buf = bigPng(60, 80, i + 2);
    const abs = path.join(cmp, `${label}.png`);
    fs.writeFileSync(abs, buf);
    return { path: path.relative(REPO_ROOT, abs).split(path.sep).join('/'), label, bytes: buf.length, sha256: sha256hex(buf) };
  });
}

/** Valid sibling manifest for a derived contact sheet (mirrors v25-contact-sheet.cjs output). */
function validSheetManifest(sheetBuf: Buffer, tiles: { path: string; label: string; bytes: number; sha256: string }[]) {
  return {
    schema: 'beun-v25-contact-sheet/1', derived: true,
    sheetSha256: sha256hex(sheetBuf),
    tiles: tiles.map((t) => ({ path: t.path, label: t.label, bytes: t.bytes, sha256: t.sha256 })),
  };
}
// Deliberately NOT 'student-home': the shared CSV fixture flags that screen REDACTION_REQUIRED,
// so its comparison frame would need a redacted variant before it could ship at all.
const LEGAL_TILES = ['student-course-detail__light__default__top', 'student-notifications__light__default__top'];

/** Comparisons tree: a CANONICAL 05-contact-sheets derived sheet + real tile files on disk. */
type DerivedMode = 'valid' | 'absent' | 'tampered' | 'personalTile' | 'personalTileFile'
  | 'badSchema' | 'garbageTileSha' | 'emptyTiles' | 'missingTile' | 'outsideTile';
function buildDerivedTree(tag: string, opts: { manifest?: DerivedMode; alsoInComparisons?: boolean; personalSheet?: boolean } = {}) {
  const dir = mkTree(tag, false);
  const sheets = path.join(dir, '05-contact-sheets');
  const exp = path.join(dir, '00-index', 'export');
  fs.mkdirSync(sheets, { recursive: true });
  const mode = opts.manifest ?? 'valid';
  const tileLabels = mode === 'personalTileFile' ? [...LEGAL_TILES, 'grid-lockscreen'] : LEGAL_TILES;
  let tiles = mkRealTiles(dir, tileLabels);
  // The comparison frames a sheet is montaged from are real captures, so they carry healthy rows.
  writeCaptures(exp, tiles.map((t) => healthyRow(t.label, fs.readFileSync(path.join(REPO_ROOT, t.path)))));
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png'), PNG);
  if (mode === 'absent') { /* no manifest written -> derived-manifest-missing */ }
  else if (mode === 'tampered') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(Buffer.from('DIFFERENT'), tiles)) + '\n');
  else if (mode === 'personalTile') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, [...tiles, { ...tiles[0]!, label: 'lockscreen' }])) + '\n');
  else if (mode === 'personalTileFile') {
    // A04's exact bypass: honest hashes, tile-1/tile-2 labels, and one tile whose FILE on disk is a
    // device frame. Only reading the filesystem can catch it.
    const benign = tiles.map((t, i) => ({ ...t, label: `tile-${i + 1}` }));
    fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, benign)) + '\n');
  } else if (mode === 'garbageTileSha') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, tiles.map((t) => ({ ...t, sha256: 'deadbeef'.repeat(8) })))) + '\n');
  else if (mode === 'emptyTiles') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, [])) + '\n');
  else if (mode === 'missingTile') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, tiles.map((t) => ({ ...t, path: t.path.replace(`${t.label}.png`, 'no-such-tile.png') })))) + '\n');
  else if (mode === 'outsideTile') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify({ ...validSheetManifest(PNG, tiles), tiles: [{ path: '../../outside-tile.png', label: 'student-home', bytes: 1, sha256: sha256hex(Buffer.from('x')) }] }) + '\n');
  else if (mode === 'badSchema') fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify({ schema: 'wrong/1', derived: true, sheetSha256: sha256hex(PNG), tiles: [] }) + '\n');
  else fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'), JSON.stringify(validSheetManifest(PNG, tiles)) + '\n');
  if (opts.personalSheet) {
    // A personal frame that a producer was never allowed to montage, plus its sidecar manifest.
    for (const n of ['lockscreen-grid', 'system-lockscreen__dark__default__top']) {
      fs.writeFileSync(path.join(sheets, `${n}.png`), PNG);
      fs.writeFileSync(path.join(sheets, `${n}.png.manifest.json`), JSON.stringify(validSheetManifest(PNG, [{ path: `${LEGAL_TILES[0]!}.png`, label: LEGAL_TILES[0]!, bytes: 1, sha256: sha256hex(Buffer.from(LEGAL_TILES[0]!)) }])) + '\n');
    }
  }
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
    expect(names.has('05-contact-sheets/lockscreen-grid.png')).toBe(false);
    expect(names.has('05-contact-sheets/system-lockscreen__dark__default__top.png')).toBe(false);
    expect(j.excluded_personal_png).toContain('05-contact-sheets/lockscreen-grid.png');
    expect(j.excluded_personal_png).toContain('05-contact-sheets/system-lockscreen__dark__default__top.png');
    expect(names.has('05-contact-sheets/sheet-comparisons.png')).toBe(true);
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
  fs.writeFileSync(path.join(fake, 'sheet.png.manifest.json'), JSON.stringify({ schema: 'beun-v25-contact-sheet/1', derived: true, sheetSha256: sha256hex(PNG), tiles: [] }) + '\n');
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

// ---------- W8: W7-1 PHYSICAL containment (junctions defeat a lexical test) ----------
function mkExtTree(tag: string) {
  const ext = path.join(os.tmpdir(), `beun-w8-${tag}-${process.pid}`);
  fs.rmSync(ext, { recursive: true, force: true });
  fs.mkdirSync(path.join(ext, '05-contact-sheets'), { recursive: true });
  fs.writeFileSync(path.join(ext, 'smuggled.png'), PNG);
  fs.writeFileSync(path.join(ext, '05-contact-sheets', 'sheet-external.png'), PNG);
  fs.writeFileSync(path.join(ext, '05-contact-sheets', 'sheet-external.png.manifest.json'), JSON.stringify({ schema: 'beun-v25-contact-sheet/1', derived: true, sheetSha256: sha256hex(PNG), tiles: [] }) + '\n');
  return ext;
}

test('W8: a junction as --stagedir is refused and the external frame never ships', () => {
  const dir = buildCleanTree('jn-stagedir');
  const ext = mkExtTree('stagedir');
  const link = path.join(dir, '05-contact-sheets');
  mkJunction(link, path.join(ext, '05-contact-sheets'));
  try {
    const out = path.join(dir, 'out');
    const r = spawnSync(process.execPath, [CLI, '--stage', 'comparisons', '--v25', dir, '--out', out, '--stagedir', link, '--zip-name', 'jn.zip', '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/junction|symlink|reparse/i);
    expect(fs.existsSync(path.join(out, 'jn.zip'))).toBe(false);
    // The junction TARGET must survive: removing a link must never destroy files outside the repo.
    expect(fs.existsSync(path.join(ext, '05-contact-sheets', 'sheet-external.png'))).toBe(true);
  } finally { fs.rmdirSync(link); JUNCTIONS.splice(JUNCTIONS.indexOf(link), 1); fs.rmSync(ext, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: a junction as the --v25 root is refused (no ZIP anywhere)', () => {
  const ext = mkExtTree('v25root');
  fs.mkdirSync(path.join(ext, '00-index', 'export'), { recursive: true });
  fs.mkdirSync(path.join(ext, '01-before'), { recursive: true });
  fs.writeFileSync(path.join(ext, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  const link = path.join(PKGROOT, 'jn-v25root');
  fs.mkdirSync(PKGROOT, { recursive: true });
  mkJunction(link, ext);
  const out = path.join(PKGROOT, 'jn-v25-out'); // inside artifacts, so the --v25 refusal is what fires
  try {
    const r = spawnSync(process.execPath, [CLI, '--stage', 'before', '--v25', link, '--out', out, '--zip-name', 'x.zip'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/junction|symlink|reparse/i);
    expect(fs.existsSync(path.join(ext, 'x.zip'))).toBe(false);
    expect(fs.existsSync(out)).toBe(false);
  } finally { fs.rmdirSync(link); JUNCTIONS.splice(JUNCTIONS.indexOf(link), 1); fs.rmSync(out, { recursive: true, force: true }); fs.rmSync(ext, { recursive: true, force: true }); }
});

test('W8: a junction as --out is refused and no ZIP lands in the external target', () => {
  const dir = buildCleanTree('jn-out');
  const ext = mkExtTree('out');
  const link = path.join(dir, 'jn-outlink');
  mkJunction(link, ext);
  try {
    const r = spawnSync(process.execPath, [CLI, '--stage', 'before', '--v25', dir, '--out', link, '--zip-name', 'leak.zip', '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/junction|symlink|reparse/i);
    expect(fs.readdirSync(ext).filter((f) => f.endsWith('.zip'))).toEqual([]);
  } finally { fs.rmdirSync(link); JUNCTIONS.splice(JUNCTIONS.indexOf(link), 1); fs.rmSync(ext, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: a junction NESTED inside a stage dir is skipped by walk(), so the package stays clean', () => {
  const dir = buildCleanTree('jn-nested');
  const ext = mkExtTree('nested');
  const link = path.join(dir, '01-before', 'sub-link');
  mkJunction(link, ext);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0); // confirms A04's finding: a nested link is neither a file nor a dir to walk()
    const j = JSON.parse(r.stdout);
    const names = j.files.map((f: { name: string }) => f.name).join('\n');
    expect(names).not.toMatch(/smuggled|sheet-external/);
    expect(j.appPngCount).toBe(3);
    expect(fs.existsSync(path.join(ext, 'smuggled.png'))).toBe(true);
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmdirSync(link); JUNCTIONS.splice(JUNCTIONS.indexOf(link), 1); fs.rmSync(ext, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: a symlinked ZIP path inside --out is refused rather than followed out of the tree', () => {
  const dir = buildCleanTree('jn-ziplink');
  const ext = mkExtTree('ziplink');
  const out = path.join(dir, 'out');
  fs.mkdirSync(out, { recursive: true });
  const link = path.join(out, 'hook.zip');
  fs.writeFileSync(link, 'PLACEHOLDER');
  try {
    fs.unlinkSync(link);
    fs.symlinkSync(path.join(ext, 'hook.zip'), link, 'file');
  } catch {
    // File symlinks need developer mode; without it this vector is UNTESTED here (recorded in W7 (g)).
    expect(fs.existsSync(link)).toBe(false);
    fs.writeFileSync(link, 'PLACEHOLDER');
    return;
  }
  JUNCTIONS.push(link);
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/reparse|symlink|junction/i);
    expect(fs.existsSync(zip)).toBe(false);
    expect(fs.existsSync(path.join(ext, 'hook.zip'))).toBe(false);
  } finally { fs.unlinkSync(link); JUNCTIONS.splice(JUNCTIONS.indexOf(link), 1); fs.rmSync(ext, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W8: W7-2 personal sidecar metadata ----------
test('W8: a personal PNG under 05 ships NO sidecar manifest (excluded_personal_sidecar)', () => {
  const dir = buildDerivedTree('sidecar', { personalSheet: true });
  try {
    const { r, zip } = pack(dir, { stage: 'comparisons' });
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = j.files.map((f: { name: string }) => f.name);
    expect(names).not.toContain('05-contact-sheets/lockscreen-grid.png.manifest.json');
    expect(names).not.toContain('05-contact-sheets/system-lockscreen__dark__default__top.png.manifest.json');
    expect(j.excluded_personal_sidecar.length).toBeGreaterThan(0);
    expect(j.excluded_personal_sidecar.some((s: string) => /lockscreen/.test(s))).toBe(true);
    expect(names).toContain('05-contact-sheets/sheet-comparisons.png.manifest.json'); // legal sidecar still ships
    expect(names.filter((n: string) => /lockscreen/i.test(n))).toEqual([]); // no entry, png or text, names a device frame
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: a personal-named text note in a stage dir is excluded as metadata, not shipped', () => {
  const dir = buildCleanTree('personalnote');
  try {
    fs.writeFileSync(path.join(dir, '01-before', 'system-lockscreen-notes.md'), 'device frame context\n');
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = j.files.map((f: { name: string }) => f.name);
    expect(names).not.toContain('01-before/system-lockscreen-notes.md');
    expect(j.excluded_personal_sidecar).toContain('01-before/system-lockscreen-notes.md');
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W8: W7-3 the earned manifest is verified against files on disk ----------
for (const [mode, pattern, label] of [
  ['garbageTileSha', /derived-tile-sha-mismatch/i, 'a tile whose SHA-256 does not match the file on disk'],
  ['emptyTiles', /derived-tile-empty/i, 'a manifest declaring no tiles at all'],
  ['missingTile', /derived-tile-missing/i, 'a tile path that does not exist'],
  ['outsideTile', /derived-tile-outside/i, 'a tile path that leaves the artifacts tree'],
  ['personalTileFile', /derived-tile-personal-file/i, 'a tile whose FILE is a personal device frame despite benign labels'],
] as [DerivedMode, RegExp, string][]) {
  test(`W8: a contact-sheet manifest with ${label} is refused (no ZIP)`, () => {
    const dir = buildDerivedTree(`tiles-${mode}`, { manifest: mode });
    try {
      const { r, zip } = pack(dir, { stage: 'comparisons' });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(pattern);
      expect(fs.existsSync(zip)).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

// ---------- W8: W7-4 the export dir is not a provenance-free image channel ----------
test('W8: an arbitrary PNG dropped into 00-index/export with no capture row is refused', () => {
  const dir = buildCleanTree('export-png');
  try {
    fs.writeFileSync(path.join(dir, '00-index', 'export', 'arbitrary-fullres.png'), bigPng(200, 400, 11));
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/export-png-unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: an export PNG whose bytes differ from its row is refused too', () => {
  const dir = buildCleanTree('export-png-sha');
  try {
    fs.rmSync(path.join(dir, '00-index', 'export', 'student-home__light__default__top.png'));
    fs.writeFileSync(path.join(dir, '00-index', 'export', 'student-home__light__default__top.png'), bigPng(121, 160, 9)); // same stem, different frame
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/export-png-unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: a <stem>__redacted.png variant of a REDACTION_REQUIRED screen ships', () => {
  const dir = buildCleanTree('redacted-form');
  try {
    fs.rmSync(path.join(dir, '00-index', 'export', 'student-home__light__default__top.png'));
    fs.writeFileSync(path.join(dir, '00-index', 'export', 'student-home__light__default__top__redacted.png'), bigPng(120, 160, 21));
    const { r, zip } = pack(dir, { zipName: 'red.zip' });
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('00-index/export/student-home__light__default__top__redacted.png')).toBe(true);
    expect(names.has('01-before/student-home__light__default__top.png')).toBe(false); // raw frame never ships
    expect(j.skipped_raw_pending_redaction.length).toBe(1);
    expect(fs.existsSync(zip)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W8: an unaccounted redacted-shaped PNG whose base has no row is refused', () => {
  const dir = buildCleanTree('redacted-orphan');
  try {
    fs.writeFileSync(path.join(dir, '00-index', 'export', 'instructor-dashboard__dark__default__top__redacted.png'), bigPng(120, 160, 31));
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/export-png-unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- W9: write-side guards (A04 W8-1 P3 hard-linked ZIP target, W8-2 P4 ADS name) ----------
// The junction work in W8 confined every path the packager READS and the directories it writes into,
// but the ZIP target itself was only tested for being a reparse point. A04 pre-created it as an NTFS
// HARD LINK and the tool exited 0 while writing the whole archive through the link, truncating a file
// outside artifacts/. A hard link is invisible to lstat().isSymbolicLink() and to realpath, so the
// target must be refused on ownership grounds: it may not exist at all before this run creates it.
const EXTERNALS: string[] = []; // same-volume temp files standing in for data outside artifacts/
afterAll(() => { for (const f of EXTERNALS) { try { fs.rmSync(f, { recursive: true, force: true }); } catch { /* gone */ } } });
const shaOf = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const SEED = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(596, 0x58)]); // 600 B

test('W9: a hard-linked ZIP target is refused and the external file survives byte-identical (W8-1)', () => {
  const dir = buildCleanTree('w9-hardlink');
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w9-ext-'));
  const ext = path.join(extDir, 'external_preseed.zip');
  EXTERNALS.push(extDir);
  try {
    fs.writeFileSync(ext, SEED);
    const out = path.join(dir, 'out');
    fs.mkdirSync(out, { recursive: true });
    const target = path.join(out, 'hardlinked.zip');
    fs.linkSync(ext, target); // same volume, no elevation: exactly A04\'s fixture
    expect(fs.statSync(ext).nlink).toBe(2); // proof the link really exists before the run
    const beforeSha = shaOf(ext);
    const { r } = pack(dir, { zipName: 'hardlinked.zip' });
    const afterSha = shaOf(ext);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/zip-target-hardlinked/i);
    // The packager must not have written 1 MB of ZIP through the link: same size, same bytes, same magic.
    expect(fs.statSync(ext).size).toBe(SEED.length);
    expect(afterSha).toBe(beforeSha);
    expect([...fs.readFileSync(ext).subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(fs.statSync(ext).nlink).toBe(2); // the tool did not unlink-and-recreate to fake a pass
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(extDir, { recursive: true, force: true }); }
});

test('W9: a plain pre-existing file at the ZIP target is refused, never overwritten (no silent clobber)', () => {
  const dir = buildCleanTree('w9-exists');
  try {
    const out = path.join(dir, 'out');
    const zip = path.join(out, 'exists.zip'); // the path pack() would target, without running it
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(zip, 'PRE-EXISTING CONTENT');
    const before = fs.readFileSync(zip, 'utf8');
    const r = pack(dir, { zipName: 'exists.zip' }).r;
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/zip-target-exists/i);
    expect(fs.readFileSync(zip, 'utf8')).toBe(before); // untouched, not truncated
    expect(fs.readdirSync(out)).toEqual(['exists.zip']); // no partial artifact beside it
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W9: a completed run is not silently replaced by a second run onto the same target', () => {
  const dir = buildCleanTree('w9-rerun');
  try {
    const { r, zip } = pack(dir, { zipName: 'twice.zip' });
    expect(r.status).toBe(0);
    expect(fs.existsSync(zip)).toBe(true);
    const firstSha = shaOf(zip);
    const again = pack(dir, { zipName: 'twice.zip' }).r;
    expect(again.status).toBe(1);
    expect(again.stderr).toMatch(/zip-target-exists/i);
    expect(shaOf(zip)).toBe(firstSha); // the shipped artifact is byte-identical after the refused re-run
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('W9: a fresh target still packages cleanly (the guard blocks targets, not the pipeline)', () => {
  const dir = buildCleanTree('w9-fresh');
  try {
    const { r, zip } = pack(dir, { zipName: 'fresh.zip' });
    expect(r.status).toBe(0);
    expect(fs.existsSync(zip)).toBe(true);
    expect([...fs.readFileSync(zip).subarray(0, 2)]).toEqual([0x50, 0x4b]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// W8-2: a colon is not a path separator, so the W7 bare-name rule let an NTFS ALTERNATE DATA STREAM
// through: A04 measured exit 0 with "6 entries" reported while the visible artifact was 0 bytes and
// python raised BadZipFile. Control characters, <>|?"* and edge dots/spaces are illegal in a Windows
// filename for the same reason (shell/redirector reinterpretation), so all are usage refusals.
test('W9: an alternate-data-stream --zip-name is a usage refusal and writes nothing (W8-2)', () => {
  const dir = buildCleanTree('w9-ads');
  try {
    const out = path.join(dir, 'out');
    const r = pack(dir, { zipName: 'review.zip:hidden' }).r;
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/zip-name.*bare.*Windows-legal/i);
    expect(fs.existsSync(out)).toBe(false); // refused at argument time, before any write or mkdir
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test.each([
  ['double quote', 'bad"name.zip'],
  ['angle brackets', 'a<b>c.zip'],
  ['pipe', 'a|b.zip'],
  ['question mark', 'a?b.zip'],
  ['asterisk', 'a*b.zip'],
  ['trailing space', 'out '],
  ['leading dot', '.hidden.zip'],
  ['trailing dot', 'trailing.zip.'],
  ['control character', `tab\there.zip`],
  ['empty', ''],
])('W9: --zip-name with %s is a usage refusal (exit 2)', (_label, name) => {
  const dir = buildCleanTree(`w9-name-${Buffer.from(name).toString('hex') || 'empty'}`);
  try {
    const out = path.join(dir, 'out');
    const r = pack(dir, { zipName: name }).r;
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/zip-name/i);
    expect(fs.existsSync(out)).toBe(false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
