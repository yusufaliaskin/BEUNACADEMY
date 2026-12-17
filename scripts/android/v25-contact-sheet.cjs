#!/usr/bin/env node
'use strict';

// V25 contact-sheet producer — montages a folder of app PNGs into ONE grid sheet for the
// external visual review ZIP (the 05-contact-sheets surface the packager consumes but had
// no producer). A contact sheet lets the reviewer scan many screens in one image instead of
// opening dozens of full-res files.
//
//   node scripts/android/v25-contact-sheet.cjs --in <dir> --out <sheet.png> [--cols 4] [--cell 300] [--title <text>]
//
//   --in   directory of source PNGs (read-only; never modified). Non-recursive.
//   --out  sheet PNG to write (typically under artifacts/visual-review/V25/05-contact-sheets/)
//   --cols grid columns (default 4)
//   --cell max tile box in px (default 300; images are fit inside, aspect preserved)
//   --title optional header line drawn above the grid
//
// WHY PYTHON+PILLOW (no new npm dependency): this machine has NO ffmpeg and NO OpenCV, but
// Python 3.12 with Pillow + numpy is installed and proven to import. A correct, auditable
// PNG decode/paste/encode is what a designer will actually read back, and hand-rolling PNG
// filter reconstruction (all 5 filter types, color types, bit depths) in Node zlib is both
// error-prone and unverifiable here. The Python is invoked via spawnSync with an argv ARRAY
// (never a shell) and reads its file list from a JSON manifest, so the spaced "BEUN Academy"
// path cannot be tokenized or mangled. Node does all path confinement, input enumeration,
// sanitization and integrity checks; Python only draws.
//
// Refuses (exit non-zero) on: empty input, unreadable source, python/Pillow failure. Writes
// a sibling <out>.manifest.json recording every source tile path + SHA-256 + dimensions so
// the montage is independently auditable (contact sheets are DERIVED composites, exempt from
// the per-capture provenance rule in EXPORT-SCRUB-LIST.md §1 — see the packager).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { isPersonalFilename } = require('../v25/v25-personal-screen.cjs');
// W8 (closes W7-1): ONE shared physical containment guard for all three V25 tools, so a junction
// placed at --in or --out can neither feed a montage from outside the tree nor deposit one there.
const { physicalInsideArtifacts } = require('../v25/v25-path-guard.cjs');

const REPO_ROOT = process.cwd();
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Personal/probe frames are dropped by the SHARED matcher (scripts/v25/v25-personal-screen.cjs) so
// the producer and the packager can never drift on what counts as a personal device screen (W6).

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function fail(msg, code = 1) {
  console.error(`[v25-contact-sheet] ERROR: ${msg}`);
  process.exit(code);
}
function insideArtifacts(abs) {
  const rel = path.relative(path.join(REPO_ROOT, 'artifacts'), abs);
  return !(rel.startsWith('..') || path.isAbsolute(rel));
}
// W8: the lexical test alone is not containment (A04 W7-1: a `mklink /J` at the flag path defeats it),
// so every end is additionally checked for reparse components and realpath escape.
function physicalGuard(abs, label) {
  if (!insideArtifacts(abs)) fail(`${label} must resolve inside the artifacts tree: ${abs}`);
  const g = physicalInsideArtifacts(abs, REPO_ROOT);
  if (!g.ok) fail(`${label} is not physically inside the artifacts tree (${g.reason})`);
}

const inDirRaw = arg('in');
const outRaw = arg('out');
if (!inDirRaw || !outRaw) fail('both --in <dir> and --out <sheet.png> are required', 2);
const cols = Math.max(1, Number(arg('cols', 4)) || 4);
const cell = Math.max(16, Number(arg('cell', 300)) || 300);
const title = arg('title', '');

const inDir = path.resolve(REPO_ROOT, inDirRaw);
const outPath = path.resolve(REPO_ROOT, outRaw);
if (!fs.existsSync(inDir) || !fs.statSync(inDir).isDirectory()) fail(`--in is not a directory: ${inDirRaw}`);
// W6: confine BOTH ends to the artifacts tree, so a montage can never be assembled from, nor
// written outside, the sanctioned evidence area (the packager only ever ships artifacts/-scoped sheets).
// W8: that confinement is physical, not just textual.
physicalGuard(inDir, '--in');
physicalGuard(outPath, '--out');
if (/\.png$/i.test(outRaw) === false) fail('--out must end in .png');

const sources = fs.readdirSync(inDir, { withFileTypes: true })
  .filter((e) => e.isFile() && /\.png$/i.test(e.name) && !isPersonalFilename(e.name))
  .map((e) => e.name)
  .sort();
if (sources.length === 0) fail(`no non-personal PNGs found in ${inDirRaw} — nothing to montage`);

const manifestItems = sources.map((name) => {
  const abs = path.join(inDir, name);
  const buf = fs.readFileSync(abs);
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) fail(`source is not a valid PNG: ${name}`);
  return {
    path: path.relative(REPO_ROOT, abs).split(path.sep).join('/'),
    abs,
    label: name.replace(/\.png$/i, ''),
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
});

// Write the manifest to a temp JSON (Python reads it; avoids huge argv and quoting issues).
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const tmpManifest = path.join(os.tmpdir(), `v25-cs-${process.pid}.json`);
fs.writeFileSync(tmpManifest, JSON.stringify(manifestItems));

const PY = String.raw`
import sys, json, os
from PIL import Image, ImageDraw
manifest, outp, cols_s, cell_s, title = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
items = json.load(open(manifest, encoding='utf-8'))
n = len(items)
if n == 0:
    sys.stderr.write('no items\n'); sys.exit(3)
cols = min(int(cols_s), n)
rows = (n + cols - 1) // cols
pad, hdr, top = 10, 20, (30 if title else 0)
cw = ch = int(cell_s)
W = cols * cw + (cols + 1) * pad
H = top + rows * (ch + hdr + pad) + pad
sheet = Image.new('RGB', (W, H), (18, 20, 26))
d = ImageDraw.Draw(sheet)
if title:
    d.text((pad, pad), title[:200], fill=(235, 235, 240))
for i, it in enumerate(items):
    r, c = divmod(i, cols)
    x = pad + c * (cw + pad)
    y = top + pad + r * (ch + hdr + pad)
    d.text((x, y - hdr + 4), it['label'][:56], fill=(210, 214, 224))
    try:
        img = Image.open(it['abs']).convert('RGB')
    except Exception as e:
        sys.stderr.write('open failed %s: %s\n' % (it['path'], e)); sys.exit(4)
    img.thumbnail((cw, ch))
    sheet.paste(img, (x, y))
sheet.save(outp, 'PNG')
sys.stdout.write('%dx%d tiles=%d bytes=%d\n' % (sheet.width, sheet.height, n, os.path.getsize(outp)))
`;

const py = spawnSync('python', ['-c', PY, tmpManifest, outPath, String(cols), String(cell), title], { encoding: 'utf8' });
fs.rmSync(tmpManifest, { force: true });
if (py.error) fail(`python spawn failed: ${py.error.message}`);
if (py.status !== 0) fail(`python exited ${py.status}: ${(py.stderr || '').trim()}`);
if (!fs.existsSync(outPath)) fail('python reported success but wrote no sheet');

const outBuf = fs.readFileSync(outPath);
if (!outBuf.subarray(0, 8).equals(PNG_MAGIC)) fail(`produced sheet is not a valid PNG: ${outPath}`);

const manifestOut = `${outPath}.manifest.json`;
const sha256 = crypto.createHash('sha256').update(outBuf).digest('hex');
fs.writeFileSync(manifestOut, `${JSON.stringify({
  schema: 'beun-v25-contact-sheet/1',
  generatedAt: new Date().toISOString(),
  sheet: path.relative(REPO_ROOT, outPath).split(path.sep).join('/'),
  sheetBytes: outBuf.length,
  sheetSha256: sha256,
  cols, cell, title,
  derived: true,
  note: 'Montage of source tiles below; each tile SHA-256 lets a reviewer confirm the sheet shows exactly the shipped comparison PNGs. Contact sheets are derived composites, exempt from the per-capture provenance row (EXPORT-SCRUB-LIST.md §1).',
  tiles: manifestItems.map((m) => ({ path: m.path, label: m.label, bytes: m.bytes, sha256: m.sha256 })),
}, null, 2)}\n`);

console.log(`[v25-contact-sheet] OK ${path.relative(REPO_ROOT, outPath).replace(/\\/g, '/')} <- ${sources.length} tiles; ${(py.stdout || '').trim()}`);
console.log(`[v25-contact-sheet] manifest ${path.relative(REPO_ROOT, manifestOut).replace(/\\/g, '/')} sha256=${sha256.slice(0, 16)}…`);
