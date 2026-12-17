import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

/**
 * V25 visual-review packager guardrails (A02 W4).
 *
 * The packager must SHIP full-res app PNGs but refuse to ship anything that could leak
 * or that the directive forbids:
 *   - provenanced, non-personal, non-redaction app PNG  -> INCLUDED (the whole point)
 *   - un-provenanced app PNG                            -> exit 1 (no blind screenshots)
 *   - REDACTION_REQUIRED screen without a redacted export variant -> exit 1 (never ship raw)
 *   - personal-screen filename (helper-proof/lock/aod/selftest)   -> EXCLUDED, not a violation
 *   - raw (non-export) 00-index metadata                -> EXCLUDED (only export/ copy ships)
 *
 * Each test builds a self-contained temp tree (no personal content, identifiers masked) so
 * it never depends on the gitignored real capture dirs existing on disk. The CLI is spawned
 * as an argv array (no shell), so the spaced "BEUN Academy" path cannot corrupt anything.
 */

const REPO_ROOT = process.cwd();
const CLI = path.join(REPO_ROOT, 'scripts', 'release', 'v25-package-visual-review.cjs');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const CAPTURES = [
  { name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', device: '<device-serial>', ok: true },
  { name: 'student-home__light__default__top', file: 'x/01-before/student-home__light__default__top.png', device: '<device-serial>', ok: true, redaction: 'cover' },
].map((o) => JSON.stringify(o)).join('\n') + '\n';
const CSV = 'screen_id,route,theme,ui_state,scroll_position,required_role,blocker_note\n'
  + 'student-course-detail,/courses/x,light,default,top,student,\n'
  + 'student-home,/home,light,default,top,student,"REDACTION_REQUIRED: cover account e-mail cells"\n';

function buildTree(opts: { orphan?: boolean; dropVariant?: boolean; rawLog?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-pkg-'));
  const exp = path.join(dir, '00-index', 'export');
  const before = path.join(dir, '01-before');
  fs.mkdirSync(exp, { recursive: true });
  fs.mkdirSync(before, { recursive: true });
  fs.writeFileSync(path.join(exp, '_captures.jsonl'), CAPTURES);
  fs.writeFileSync(path.join(exp, 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: '<device-serial>' } }) + '\n');
  if (!opts.dropVariant) fs.writeFileSync(path.join(exp, 'student-home__light__default__top.png'), PNG); // redacted variant
  fs.writeFileSync(path.join(dir, '00-index', 'SCREENSHOT-INDEX.csv'), CSV);
  fs.writeFileSync(path.join(dir, '00-index', 'DEVICE-METADATA.json'), JSON.stringify({ device: { serial: 'RAWORIGINAL' } }) + '\n'); // raw -> excluded
  fs.writeFileSync(path.join(before, 'student-course-detail__light__default__top.png'), PNG); // provenanced -> included
  fs.writeFileSync(path.join(before, 'student-home__light__default__top.png'), PNG); // redaction raw -> skipped
  fs.writeFileSync(path.join(before, 'helper-proof__light.png'), PNG); // personal name -> excluded
  fs.writeFileSync(path.join(before, 'notes.txt'), 'clean evidence\n');
  if (opts.orphan) fs.writeFileSync(path.join(before, 'orphan-no-prov.png'), PNG); // no provenance -> exit 1
  // A raw per-stage capture log left beside the PNGs (the device-capture default location).
  // It embeds a real serial, so it must be EXCLUDED outright, not leak-scanned-and-failed.
  if (opts.rawLog) fs.writeFileSync(path.join(before, '_captures.jsonl'),
    JSON.stringify({ name: 'student-course-detail__light__default__top', file: 'x/01-before/student-course-detail__light__default__top.png', device: 'R5GL533BN4E' }) + '\n');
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

/**
 * Tree for the derived-composite exemption: a contact sheet under 05-contact-sheets ships with
 * no provenance row, but the SAME png under 04-comparisons is still refused (A02 W5).
 */
function buildDerivedTree(opts: { alsoInComparisons?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-cs-'));
  const exp = path.join(dir, '00-index', 'export');
  const sheets = path.join(dir, '05-contact-sheets');
  const comps = path.join(dir, '04-comparisons');
  fs.mkdirSync(exp, { recursive: true });
  fs.mkdirSync(sheets, { recursive: true });
  fs.writeFileSync(path.join(exp, '_captures.jsonl'), ''); // present but empty: no provenance rows at all
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png'), PNG);
  fs.writeFileSync(path.join(sheets, 'sheet-comparisons.png.manifest.json'),
    JSON.stringify({ schema: 'beun-v25-contact-sheet/1', derived: true, tiles: [] }) + '\n');
  if (opts.alsoInComparisons) {
    fs.mkdirSync(comps, { recursive: true });
    fs.writeFileSync(path.join(comps, 'sheet-comparisons.png'), PNG); // non-derived dir -> must be refused
  }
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
    expect(j.appPngCount).toBe(1);
    expect(j.excluded_personal_png).toContain('01-before/helper-proof__light.png');
    expect(j.skipped_raw_pending_redaction.length).toBe(1);
    expect(fs.existsSync(zip)).toBe(true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refuses to package an un-provenanced app PNG and writes no ZIP', () => {
  const dir = buildTree({ orphan: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refuses a REDACTION_REQUIRED screen with no redacted export variant and writes no ZIP', () => {
  const dir = buildTree({ dropVariant: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/missing-redaction/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EXCLUDES a raw per-stage _captures.jsonl (with a real serial) instead of failing the leak scan', () => {
  const dir = buildTree({ rawLog: true });
  try {
    const { r, zip } = pack(dir);
    expect(r.status).toBe(0); // the raw log is skipped, never scanned/shipped, so its serial cannot fail the run
    const j = JSON.parse(r.stdout);
    const names = new Set(j.files.map((f: { name: string }) => f.name));
    expect(names.has('01-before/_captures.jsonl')).toBe(false);
    expect(j.skipped_raw_index_metadata).toContain('01-before/_captures.jsonl');
    expect(fs.existsSync(zip)).toBe(true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the same un-provenanced PNG under 04-comparisons is refused (exemption scoped to 05 only)', () => {
  const dir = buildDerivedTree({ alsoInComparisons: true });
  try {
    const { r, zip } = packStage(dir, 'comparisons');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/unprovenanced/i);
    expect(fs.existsSync(zip)).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
