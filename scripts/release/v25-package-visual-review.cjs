'use strict';

// V25 visual-review packaging line — builds the EXTERNAL review ZIP.
//
//   node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir>
//     [--v25 <dir>] [--idx <dir>] [--csv <file>] [--stage-root <dir>] [--stagedir <dir>]
//     [--zip-name <file>] [--min-png <bytes>] [--deny-user <name>] [--require-csv] [--json]
//   All --v25/--idx/--csv/--stagedir/--out MUST resolve inside the artifacts tree AND be physically
//   inside it (no junction/symlink component, no realpath escape) — see scripts/v25/v25-path-guard.cjs.
//   --zip-name must be a bare, WINDOWS-LEGAL filename: no separator, no NTFS stream colon, no <>|?",
//   no control character, no edge dot/space (W9 closes A04 W8-2: an ADS name shipped a 0-byte non-ZIP).
//   The ZIP target must NOT already exist — not as a hard link (nlink>1) nor as any other file — because
//   this tool may only create its own artifact (W9 closes A04 W8-1: a linked target let the whole ZIP be
//   written through into a file outside artifacts/ at exit 0).
//   --min-png may only raise the 1024-byte integrity floor. A package with 0 app/contact-sheet PNGs
//   is refused. There is no --force/--allow-* escape hatch; a refusal writes no ZIP.
//
// PURPOSE (directive-aligned): ChatGPT/external review needs the FULL-RESOLUTION app
// screenshots, so the BEFORE ZIP must contain `01-before/**` PNGs (and `03-after/**` /
// `04-comparisons/**` in the later rounds). What must NEVER ship is: secrets/tokens/signing
// material, PERSONAL device imagery (lockscreen/AOD — already deleted), real user PII, and the
// UN-scrubbed originals. This tool encodes that rule as code and fails non-zero on a violation.
//
// INCLUDED per stage:
//   - app PNGs under 01-before/03-after/04-comparisons/05-contact-sheets (outside 00-index/),
//     ONLY if (i) the filename is not a personal-screen marker (lock/aod/helper-proof/selftest),
//     (ii) it has a matching provenance row in 00-index/export/_captures.jsonl, and
//     (iii) it is not a REDACTION_REQUIRED screen without a redacted export variant.
//   - 05-contact-sheets montages ONLY with a verified side-car manifest: schema + sheet SHA-256 +
//     non-empty tiles, and every tile must exist on disk inside the artifacts tree with a matching
//     SHA-256 and a non-personal basename (W7-3). An unearned manifest is refused.
//   - every 00-index/export/* scrubbed copy, EXCEPT a PNG there that has no healthy provenance row
//     and is not a <stem>__redacted.png of a REDACTION_REQUIRED screen (W7-4: export-png-unprovenanced).
//   - the index CSV (00-index/SCREENSHOT-INDEX.csv) and any non-PNG text evidence in the stage dir.
//   - a generated MANIFEST.json.
// EXCLUDED structurally: raw 00-index/{DEVICE-METADATA.json,_captures.jsonl,QA-ACCESS-MATRIX.md,
//   logcat-appscan.txt}, .argon/, secrets, personal-screen PNGs, un-provenanced app PNGs, and the
//   side-car metadata of any dropped personal PNG (W7-2: excluded_personal_sidecar).
//
// Every included TEXT entry is leak-scanned (device serial by shared SHAPE rule from
// scripts/v25/v25-secret-shape.cjs, real email, Supabase project ref / pooler host, local username
// derived from os.homedir). Any hit is a non-zero failure; reported hits are masked, never echoed.
//
// WINDOWS SPACED-PATH TRAP (proven): PowerShell Compress-Archive fails on "BEUN Academy" yet prints
// a success token. This tool never shells out — it writes the ZIP with builtin node:zlib/node:fs,
// opening each path as ONE string (no tokenizer) and storing UTF-8 forward-slash entry names, then
// re-reads and CRC-verifies the archive in-process. Cross-checked externally with `python -m zipfile`.
// No new npm dependency.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { isPersonalFilename } = require('../v25/v25-personal-screen.cjs');
// W8 (closes W7-1): containment must be PHYSICAL. One shared guard for all three V25 tools.
const { physicalInsideArtifacts } = require('../v25/v25-path-guard.cjs');
// W8: the serial-SHAPE rule lives in ONE place, shared with the local scrubber, so a masking tool
// and the gate it feeds can never drift apart.
const { isSerialShape, maskSecret } = require('../v25/v25-secret-shape.cjs');

const REPO_ROOT = process.cwd();
const V25 = path.join('artifacts', 'visual-review', 'V25');
const STAGE_DIRS = { before: ['01-before', '05-contact-sheets'], after: ['03-after'], comparisons: ['04-comparisons', '05-contact-sheets'] };
const TEXT_EXT = new Set(['.md', '.txt', '.json', '.jsonl', '.csv']);
// Raw originals that must never ship (their scrubbed copies live under export/ instead).
const RAW_EXCLUDE = new Set(['DEVICE-METADATA.json', '_captures.jsonl', 'QA-ACCESS-MATRIX.md', 'logcat-appscan.txt']);
// Personal-device filename markers live in ONE place (scripts/v25/v25-personal-screen.cjs) shared
// with the producer, so the two cannot drift (W6 fixes the W5-1 P1 blind spot).
// Derived composites (montages) are the contact-sheet producer's output. W7 (closes W6-1): the
// provenance exemption is no longer keyed on an arbitrary folder BASENAME — it applies ONLY to the
// canonical `<v25Root>/05-contact-sheets` the tool itself derives, and it must be EARNED by a valid
// sibling `<file>.png.manifest.json` (schema beun-v25-contact-sheet/1, sheetSha256 == bytes on disk,
// every tile non-personal). Absent/invalid manifest -> derived-manifest-missing; sha mismatch ->
// derived-sha-mismatch; a personal tile -> derived-tile-personal. All are exit-1 refusals, no ZIP. W8 (closes W7-3) makes "earned" mean
// filesystem-verified rather than self-asserted: tiles must be non-empty, and every tile path must
// exist, sit physically inside artifacts/, match its recorded SHA-256, and have a non-personal
// basename, so relabelling a device frame as "tile-1" no longer hides it.
const DERIVED_DIRNAME = '05-contact-sheets';
const DERIVED_SCHEMA = 'beun-v25-contact-sheet/1';
// W7 (closes W6-3): hard integrity floor. --min-png may only RAISE it, never lower it below PNG_FLOOR;
// a value below the floor is a usage refusal (exit 2), so an operator cannot drop the gate to 8 bytes.
// Real screenshots are ~100 KB; 1 KB is a conservative floor that rejects a truncated header.
const PNG_FLOOR = 1024;
let MIN_PNG_BYTES = PNG_FLOOR;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function hasFlag(name) { return process.argv.includes(`--${name}`); }
function usageErr(msg) {
  if (msg) console.error(`[v25-package] ERROR: ${msg}`);
  console.error('usage: node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir> [--v25 <dir>] [--idx <dir>] [--csv <file>] [--stage-root <dir>] [--stagedir <dir>] [--zip-name <file>] [--min-png <bytes>=1024 floor] [--deny-user <name>] [--require-csv] [--json]');
  process.exit(2);
}
// W7 (closes W6-1): a security refusal (path outside the sanctioned area, empty/missing package)
// exits 1 and writes no ZIP, distinct from a usage error (exit 2) and a leak violation (exit 1).
function refuse(msg) { console.error(`[v25-package] REFUSE: ${msg}`); process.exit(1); }
function insideArtifacts(abs) { const rel = path.relative(path.join(REPO_ROOT, 'artifacts'), abs); return !(rel.startsWith('..') || path.isAbsolute(rel)); }
function isWithin(parent, abs) { const r = path.relative(parent, abs); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); }
// W8 (closes W7-1 P2): the lexical test above is necessary but NOT sufficient — A04 showed an NTFS
// junction placed at a flag path makes a string check meaningless in both directions. Every path this
// tool reads from or writes to is therefore checked physically too: no reparse component, and a
// realpath that stays under realpath(<repo>/artifacts). Called BEFORE any mkdirSync/writeFileSync.
function requirePhysical(abs, flagLabel) {
  const g = physicalInsideArtifacts(abs, REPO_ROOT);
  if (!g.ok && g.kind !== 'lexical') refuse(`${flagLabel} is not physically inside the artifacts tree: ${g.reason}`);
}

const stage = arg('stage');
const outDir = arg('out');
if (!stage || !outDir) usageErr('--stage and --out are required');
if (!STAGE_DIRS[stage]) usageErr(`--stage must be one of ${Object.keys(STAGE_DIRS).join('|')}`);

// W7 (closes W6-3): --min-png may only RAISE the integrity floor, never lower it below PNG_FLOOR.
const minPngArg = arg('min-png');
if (minPngArg !== undefined) {
  const n = Number(minPngArg);
  if (!Number.isInteger(n) || n < PNG_FLOOR) usageErr(`--min-png must be an integer >= ${PNG_FLOOR} (got ${minPngArg}); the floor cannot be lowered`);
  MIN_PNG_BYTES = n;
}
// W7 (closes W6-1 + finding 6): the output ZIP must also land inside artifacts/, and a --zip-name
// must be a bare filename (no path separator) so it cannot escape the --out directory.
const outAbs = path.resolve(REPO_ROOT, outDir);
if (!insideArtifacts(outAbs)) refuse(`--out must resolve inside the artifacts tree: ${outDir}`);
requirePhysical(outAbs, '--out');
// W9 (closes A04 W8-2): the name must be a BARE, WINDOWS-LEGAL filename. A colon is not a separator, so
// the W7 rule let `--zip-name review.zip:hidden` through and NTFS read the suffix as an ALTERNATE DATA
// STREAM: A04 measured exit 0 with "6 entries" reported while the visible artifact was 0 bytes and python
// raised BadZipFile. A "successful" package that is not a package. One validator covers every name this
// tool uses to address the output filesystem (the ZIP; no other output name is derived from a flag).
function assertBareArtifactName(name, label) {
  const bad = (why) => usageErr(`${label} must be a bare, Windows-legal filename (${why}): ${JSON.stringify(name)}`);
  if (!name) bad('empty');
  if (/[\\/:]/.test(name)) bad('no path separator and no NTFS stream colon');
  if (/[<>|?*"]/.test(name)) bad('no Windows-reserved character');
  // Code points rather than an escape range: a guard against control characters must not need to
  // contain one in its own source.
  for (let i = 0; i < name.length; i += 1) if (name.charCodeAt(i) < 32 || name.charCodeAt(i) === 127) bad('no control characters');
  if (name !== name.trim()) bad('no leading or trailing whitespace');
  if (name.startsWith('.') || name.endsWith('.')) bad('no leading or trailing dot');
}
const zipNameRaw = arg('zip-name', `BEUN-Academy-V25-${stage.toUpperCase()}-VISUAL-REVIEW.zip`);
assertBareArtifactName(zipNameRaw, '--zip-name');

const v25Root = path.resolve(REPO_ROOT, arg('v25', arg('stage-root', V25)));
const idxDir = path.resolve(REPO_ROOT, arg('idx', path.join(v25Root, '00-index')));
const exportDir = path.join(idxDir, 'export');
const csvRawPath = path.resolve(REPO_ROOT, arg('csv', path.join(idxDir, 'SCREENSHOT-INDEX.csv')));
const csvExportPath = path.join(exportDir, 'SCREENSHOT-INDEX.csv');
// Ship the SCRUBBED index copy when the scrubber has produced it; the raw CSV may carry
// real seeded account e-mails and must never be bundled (the leak scan enforces that).
const csvPath = fs.existsSync(csvExportPath) ? csvExportPath : csvRawPath;
// W7 (closes W6-1): everything a package draws from must live inside the sanctioned artifacts tree,
// regardless of which override flag pointed there. A root that escapes artifacts is refused outright.
if (!insideArtifacts(v25Root)) refuse(`--v25 resolves outside the artifacts tree: ${arg('v25') || arg('stage-root') || V25}`);
if (!insideArtifacts(idxDir)) refuse(`--idx resolves outside the artifacts tree: ${arg('idx')}`);
if (!insideArtifacts(csvPath)) refuse(`--csv resolves outside the artifacts tree: ${arg('csv')}`);
requirePhysical(v25Root, '--v25');
requirePhysical(idxDir, '--idx');
requirePhysical(csvPath, '--csv');
requirePhysical(exportDir, '00-index/export');
if (!fs.existsSync(exportDir) || !fs.statSync(exportDir).isDirectory()) {
  usageErr(`scrubbed export dir not found: ${exportDir} (run the scrubber first)`);
}
const stageDirs = (arg('stagedir') ? [path.resolve(REPO_ROOT, arg('stagedir'))] : STAGE_DIRS[stage].map((d) => path.join(v25Root, d)));
// W7 (closes W6-1): an explicit --stagedir is subject to the same artifacts confinement; the derived
// exemption keys on the CANONICAL <v25Root>/05-contact-sheets, never on an arbitrary folder basename.
for (const sd of stageDirs) {
  if (!insideArtifacts(sd)) refuse(`stage dir resolves outside the artifacts tree: ${sd}`);
  requirePhysical(sd, 'stage dir');
}
const CANON_DERIVED_DIR = path.join(v25Root, DERIVED_DIRNAME);
requirePhysical(CANON_DERIVED_DIR, 'the canonical contact-sheet dir');
// W7 (closes W6-5): an absent stage dir must be a refusal, not a silent empty pass.
if (!stageDirs.some((sd) => fs.existsSync(sd) && fs.statSync(sd).isDirectory())) {
  refuse(`missing-stage-dir: none of the stage dirs exist for --stage ${stage}: ${stageDirs.map((s) => path.relative(REPO_ROOT, s)).join(', ')}`);
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const walk = (dir) => {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(abs));
    else if (ent.isFile()) out.push(abs);
  }
  return out;
};
const relFromStage = (abs) => {
  for (const sd of stageDirs) {
    if (abs === sd || abs.startsWith(sd + path.sep)) {
      const seg = path.relative(sd, abs).split(path.sep).join('/');
      return `${path.basename(sd)}/${seg}`;
    }
  }
  return path.basename(abs);
};

// --- provenance + redaction index ------------------------------------------
// A capture row only grants provenance when the capture tool itself marked the frame healthy:
// ok===true AND pngMagicOk===true AND sizeOk===true. Rows that failed those checks are recorded
// separately so a stage PNG matching them becomes an explicit `failed-capture` refusal rather than
// silently shipping a truncated / flagged-bad screenshot (W6 closes W5-4).
// A capture row only grants provenance when the capture tool itself marked the frame healthy:
// ok===true AND pngMagicOk===true AND sizeOk===true. W7 (closes W6-2): a healthy row must ALSO carry
// bytes + sha256 (v25-device-capture.mjs writes both, lines 159-160) so they can be re-verified
// against the file on disk; a healthy row missing them is INCOMPLETE provenance, refused not trusted.
const provByName = new Map(); // stem -> { bytes, sha256 }  (complete, healthy rows only)
const provByFile = new Map(); // basename -> { bytes, sha256 }
const failedNames = new Set();
const failedFiles = new Set();
const incompleteNames = new Set();
const incompleteFiles = new Set();
const provRow = path.join(exportDir, '_captures.jsonl');
if (fs.existsSync(provRow)) {
  for (const line of fs.readFileSync(provRow, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      const healthy = o.ok === true && o.pngMagicOk === true && o.sizeOk === true;
      if (!healthy) {
        if (o.name) failedNames.add(String(o.name));
        if (o.file) failedFiles.add(path.basename(String(o.file)));
        continue;
      }
      const hasBytes = Number.isInteger(o.bytes) && o.bytes > 0;
      const hasSha = typeof o.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(o.sha256);
      if (!hasBytes || !hasSha) {
        if (o.name) incompleteNames.add(String(o.name));
        if (o.file) incompleteFiles.add(path.basename(String(o.file)));
        continue;
      }
      const rec = { bytes: o.bytes, sha256: String(o.sha256).toLowerCase() };
      if (o.name) provByName.set(String(o.name), rec);
      if (o.file) provByFile.set(path.basename(String(o.file)), rec);
    } catch { /* tolerate a malformed provenance line; absence just means no match */ }
  }
}
const provHas = (stem, base) => provByName.has(stem) || provByFile.has(base);
const provGet = (stem, base) => provByName.get(stem) || provByFile.get(base);
const redactionScreens = new Set();
const csvPresent = fs.existsSync(csvPath);
if (csvPresent) {
  for (const line of fs.readFileSync(csvPath, 'utf8').split(/\r?\n/)) {
    if (!/REDACTION_REQUIRED/i.test(line)) continue;
    const comma = line.indexOf(',');
    if (comma > 0) redactionScreens.add(line.slice(0, comma).trim());
  }
} else if (hasFlag('require-csv')) {
  usageErr(`--require-csv but index CSV missing: ${csvPath}`);
}

// --- leak scanner -----------------------------------------------------------
const localUser = path.basename(os.homedir()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const denyUser = (arg('deny-user') || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') || localUser;
const ALLOW_EMAILS = new Set(['test@test.com', 'admin@admin.com']);
const isAllowedEmail = (m) => ALLOW_EMAILS.has(m.toLowerCase()) || /\.invalid$/i.test(m);
// W6 (closes W5-3): the old rule needed the literal word "serial" + a `["':=]` delimiter, so a serial
// embedded in a bare `device` field or in plain prose slipped past; the shape rule catches it.
// Placeholders are safe by construction: `<device-serial>` has no uppercase-alnum run, and hyphenated
// sentinels split below length 10. The allowlist (scripts/v25/v25-secret-shape.cjs) holds ONLY
// non-identifying placeholders — never a real serial.
// W7 (closes W6-4) / W8: the shape rule is a serial-like INTERLEAVING of letters and digits, shared
// with the local scrubber through scripts/v25/v25-secret-shape.cjs (which also owns SERIAL_SHAPE_ALLOW;
// the scrubber imports the same predicate to build its mask keys at runtime — W7-7).
// Benign build tokens (BEUNACADEMY25, QWERTY12345, MANIFEST2025, SCREENSHOT1, a 14-digit timestamp,
// TP1A.220624.014.B1, arm64-v8a, ISO timestamps) pass; a Samsung-style interleaved id does not.
// DOCUMENTED RESIDUAL (A04 W7-5, P4): a NON-interleaved serial form (ABCDEFG123456 / 12345678ABCD) is
// not caught by shape, so scrubbing by explicit value stays the primary control (§2 of the scrub list).
// Masking keeps the tool's own stderr from becoming a second copy of a serial: first 2 chars + length.
const LEAK_RULES = [
  { label: 'device-serial', re: /\bserial\b\s*["':=]+\s*["']?([A-Za-z0-9-]{8,16})\b/gi, ok: (v) => /^</.test(v), mask: true },
  { label: 'device-serial-shape', re: /\b[A-Z0-9]{10,14}\b/g, ok: (v) => !isSerialShape(v), mask: true },
  { label: 'real-email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ok: (m) => isAllowedEmail(m) },
  { label: 'supabase-ref', re: /\b([a-z0-9]{18,24})\.supabase\.(?:co|in)\b/g, ok: (v) => /^</.test(v) },
  { label: 'supabase-pooler-host', re: /\b[a-z0-9.-]*pooler\.supabase\.com\b/gi, ok: (v) => /^</.test(v) },
  { label: 'local-username-path', re: new RegExp(`Users[\\\\/]{1,2}${denyUser}\\b`, 'gi') },
];
function scanText(text) {
  const hits = [];
  for (const rule of LEAK_RULES) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text)) !== null) {
      const val = m[1] != null ? m[1] : m[0];
      if (rule.ok && rule.ok(val)) continue; // safe/placeholder/non-interleaved -> skip
      hits.push({ label: rule.label, at: m.index, masked: rule.mask ? maskSecret(val) : '' });
      if (m[0].length === 0) rule.re.lastIndex += 1;
    }
  }
  return hits;
}

// --- collection -------------------------------------------------------------
// W8 (closes W7-2): dropping a personal PNG while shipping its sidecar manifest leaked the frame's
// SCREEN IDENTITY plus a content hash to the external reviewer (A04 found
// 05-contact-sheets/lockscreen-grid.png.manifest.json inside a shipping ZIP). A text entry named
// after a personal frame is now dropped through the SAME shared matcher, and recorded separately.
const stemOfText = (base) => base
  .replace(/\.manifest\.json$/i, '').replace(/\.json$/i, '')
  .replace(/\.jsonl$/i, '').replace(/\.csv$/i, '').replace(/\.md$/i, '').replace(/\.txt$/i, '')
  .replace(/\.png$/i, '');
// W8 (closes W7-4): the redaction convention EXPORT-SCRUB-LIST.md §4 uses for a masked frame.
const REDACTED_RE = /^(.+)__redacted$/i;

const include = []; // {abs, entry, text, isPng}
const violations = [];
const excludedPersonal = [];
const excludedPersonalSidecar = [];
const skippedRedundant = [];
const skippedRawMeta = [];
const derivedPngs = [];
const notes = [];
const exportBasenames = new Set();
for (const abs of walk(exportDir)) exportBasenames.add(path.basename(abs));

/**
 * W8 (closes W7-4): a PNG under 00-index/export/ is NOT automatically captured evidence — A04
 * dropped a 7.7 MB frame there with no capture row and it shipped. It must be accounted for either as
 * the frame a healthy provenance row describes (bytes + SHA-256 equal) or as a `<stem>__redacted.png`
 * variant whose BASE stem has a healthy row and whose screen is REDACTION_REQUIRED.
 */
function exportPngVerdict(stem, base, abs) {
  if (provHas(stem, base)) {
    const exp = provGet(stem, base);
    let size;
    try { size = fs.statSync(abs).size; } catch { return { ok: false, why: 'it matches a capture row but cannot be stat-ed' }; }
    if (size !== exp.bytes) return { ok: false, why: `its capture row claims ${exp.bytes} B but the file is ${size} B` };
    if (sha256(fs.readFileSync(abs)) !== exp.sha256) return { ok: false, why: 'its SHA-256 does not match the capture row' };
    return { ok: true };
  }
  const red = REDACTED_RE.exec(stem);
  if (red) {
    const baseStem = red[1];
    const healthy = provHas(baseStem, `${baseStem}.png`);
    const screened = redactionScreens.has(baseStem.split('__')[0]);
    if (healthy && screened) return { ok: true };
    return { ok: false, why: healthy ? `the base screen ${baseStem} is not flagged REDACTION_REQUIRED` : 'its base frame has no healthy capture row' };
  }
  return { ok: false, why: 'no capture row in 00-index/export/_captures.jsonl describes it and it is not a <stem>__redacted variant of a redaction-screened frame' };
}

// (1) scrubbed export copies (source of truth for all index/metadata/redacted variants)
for (const abs of walk(exportDir)) {
  const base = path.basename(abs);
  const isPng = /\.png$/i.test(base);
  const entry = `00-index/export/${path.relative(exportDir, abs).split(path.sep).join('/')}`;
  if (isPersonalFilename(isPng ? base : stemOfText(base))) {
    if (isPng) excludedPersonal.push(entry); else excludedPersonalSidecar.push(entry);
    continue;
  }
  if (isPng) {
    const verdict = exportPngVerdict(base.replace(/\.png$/i, ''), base, abs);
    if (!verdict.ok) { violations.push({ entry, reason: `export-png-unprovenanced: ${verdict.why}` }); continue; }
  }
  include.push({ abs, entry, text: TEXT_EXT.has(path.extname(base).toLowerCase()), isPng });
}

// (2) app PNGs + text evidence from the stage dirs (outside 00-index by construction)
for (const sd of stageDirs) {
  for (const abs of walk(sd)) {
    const rel = relFromStage(abs);
    const base = path.basename(abs);
    const stem = base.replace(/\.png$/i, '');
    const isPng = /\.png$/i.test(base);
    if (isPersonalFilename(isPng ? base : stemOfText(base))) {
      if (isPng) excludedPersonal.push(rel); else excludedPersonalSidecar.push(rel);
      continue;
    }
    if (isPng) {
      // W7 (closes W6-1): the derived exemption applies ONLY to the canonical 05-contact-sheets dir
      // (never a folder that merely shares the basename), and it must be EARNED by a valid,
      // un-tampered sibling manifest whose tiles are all non-personal.
      if (isWithin(CANON_DERIVED_DIR, abs) && path.dirname(abs) === CANON_DERIVED_DIR) {
        const mfPath = `${abs}.manifest.json`;
        let mf = null;
        if (fs.existsSync(mfPath)) { try { mf = JSON.parse(fs.readFileSync(mfPath, 'utf8')); } catch { mf = null; } }
        if (!mf || mf.schema !== DERIVED_SCHEMA || !Array.isArray(mf.tiles) || typeof mf.sheetSha256 !== 'string') {
          violations.push({ entry: rel, reason: 'derived-manifest-missing: no valid sibling <file>.png.manifest.json (absent/unparseable/wrong schema) earns the contact-sheet exemption' });
          continue;
        }
        if (sha256(fs.readFileSync(abs)) !== String(mf.sheetSha256).toLowerCase()) {
          violations.push({ entry: rel, reason: 'derived-sha-mismatch: manifest sheetSha256 does not match the sheet bytes on disk' });
          continue;
        }
        const personalTile = mf.tiles.find((t) => isPersonalFilename(String((t && (t.label || t.path)) || '')));
        if (personalTile) {
          violations.push({ entry: rel, reason: `derived-tile-personal: contact-sheet manifest lists a personal-source tile (${String(personalTile.label || personalTile.path)})` });
          continue;
        }
        // W8 (closes W7-3 P3): "earned" can no longer mean self-asserted. A04 shipped a sheet with a
        // garbage tile hash, with tiles: [], and with personal frames relabelled tile-1/tile-2, all at
        // exit 0. Every tile is now re-verified against the FILESYSTEM: non-empty list, path present,
        // path physically inside artifacts, on-disk SHA-256 equal, and a non-personal basename. That
        // makes the composite auditable from disk instead of from the manifest author's honesty.
        if (mf.tiles.length === 0) {
          violations.push({ entry: rel, reason: 'derived-tile-empty: the contact-sheet manifest lists no source tiles, so nothing proves what the montage shows' });
          continue;
        }
        let tileBad = false;
        for (const t of mf.tiles) {
          const tp = typeof (t && t.path) === 'string' ? t.path : '';
          const label = String((t && t.label) || tp || '(unnamed tile)');
          if (!tp) { violations.push({ entry: rel, reason: `derived-tile-missing: tile ${label} has no path` }); tileBad = true; break; }
          const tileAbs = path.resolve(REPO_ROOT, tp);
          if (!insideArtifacts(tileAbs)) { violations.push({ entry: rel, reason: `derived-tile-outside: tile ${label} resolves outside the artifacts tree (${tp})` }); tileBad = true; break; }
          const g = physicalInsideArtifacts(tileAbs, REPO_ROOT);
          if (!g.ok) { violations.push({ entry: rel, reason: `derived-tile-outside: tile ${label} ${g.reason}` }); tileBad = true; break; }
          let ts;
          try { ts = fs.statSync(tileAbs); } catch { violations.push({ entry: rel, reason: `derived-tile-missing: tile ${label} is not on disk (${tp})` }); tileBad = true; break; }
          if (!ts.isFile()) { violations.push({ entry: rel, reason: `derived-tile-missing: tile ${label} is not a regular file` }); tileBad = true; break; }
          const tbuf = fs.readFileSync(tileAbs);
          if (sha256(tbuf) !== String(t.sha256 || '').toLowerCase()) { violations.push({ entry: rel, reason: `derived-tile-sha-mismatch: tile ${label} SHA-256 does not match the file on disk` }); tileBad = true; break; }
          if (isPersonalFilename(path.basename(tileAbs))) { violations.push({ entry: rel, reason: `derived-tile-personal-file: tile ${label} is a personal device frame on disk (${path.basename(tileAbs)})` }); tileBad = true; break; }
        }
        if (tileBad) continue;
        include.push({ abs, entry: rel, text: false, isPng: true });
        derivedPngs.push(rel);
        continue;
      }
      const screenId = stem.split('__')[0];
      if (redactionScreens.has(screenId)) {
        // REDACTION_REQUIRED: ship only the redacted export variant, never the raw app PNG. Either the
        // same-name scrubbed copy or the §4 <stem>__redacted.png convention satisfies the requirement.
        const hasVariant = exportBasenames.has(base) || exportBasenames.has(`${stem}__redacted.png`);
        if (hasVariant) { skippedRedundant.push(`${rel} -> variant under 00-index/export/`); continue; }
        violations.push({ entry: rel, reason: 'missing-redaction: REDACTION_REQUIRED screen has no redacted export variant' });
        continue;
      }
      if (failedNames.has(stem) || failedFiles.has(base)) {
        violations.push({ entry: rel, reason: 'failed-capture: provenance row is flagged ok:false / pngMagicOk:false / sizeOk:false' });
        continue;
      }
      if (incompleteNames.has(stem) || incompleteFiles.has(base)) {
        violations.push({ entry: rel, reason: 'provenance-incomplete: capture row is healthy but lacks a valid bytes/sha256 to re-verify (the capture tool is required to write both)' });
        continue;
      }
      if (!provHas(stem, base)) {
        violations.push({ entry: rel, reason: 'unprovenanced: no row in 00-index/export/_captures.jsonl' });
        continue;
      }
      // W7 (closes W6-2): a provenanced PNG must match the bytes + SHA-256 its row claims, so a
      // small/substituted frame cannot ride on a full-resolution row.
      const exp = provGet(stem, base);
      let psz;
      try { psz = fs.statSync(abs).size; } catch { violations.push({ entry: rel, reason: 'unreadable-png: cannot stat provenanced source' }); continue; }
      if (psz !== exp.bytes) { violations.push({ entry: rel, reason: `provenance-bytes-mismatch: file is ${psz} B but the capture row claims ${exp.bytes} B` }); continue; }
      if (sha256(fs.readFileSync(abs)) !== exp.sha256) { violations.push({ entry: rel, reason: 'provenance-sha-mismatch: file SHA-256 does not match the capture row' }); continue; }
      include.push({ abs, entry: rel, text: false, isPng: true });
    } else if (TEXT_EXT.has(path.extname(base).toLowerCase())) {
      // A per-stage _captures.jsonl (or other raw index name) is normal working metadata that
      // the operator leaves beside the PNGs; it is EXCLUDED from the ZIP (the scrubbed export
      // copy ships instead) rather than treated as a violation.
      if (RAW_EXCLUDE.has(base)) { skippedRawMeta.push(rel); continue; }
      include.push({ abs, entry: rel, text: true, isPng: false });
    } else {
      notes.push(`skipped non-text/non-png: ${rel}`);
    }
  }
}

// (3) the index CSV (plan/evidence; not in the raw-exclude set). When a scrubbed export
// copy is shipping it already appears under 00-index/export/ from step (1), so only add a
// canonical top-level entry when we are forced to read the raw CSV.
const csvShippedViaExport = csvPath === csvExportPath;
if (csvPresent && !csvShippedViaExport) {
  include.push({ abs: csvPath, entry: '00-index/SCREENSHOT-INDEX.csv', text: true, isPng: false });
} else if (!csvPresent) {
  notes.push('index CSV not found; packaged without it');
}

// --- refuse an empty review package (W7, closes W6-5) -----------------------
// Before this, a stage with 0 shippable app/contact-sheet PNGs still wrote a CRC-valid ZIP (A04:
// entryCount 3, appPngCount 0). That defeats the purpose of the review set, so it is now a refusal.
// Deliberately NO --allow-empty/--force escape hatch — a downgrade knob is exactly what created W6-3.
const appPngIncluded = include.filter((f) => f.isPng && !f.entry.startsWith('00-index/export/')).length;
if (appPngIncluded < 1) {
  violations.push({ entry: `(${stage} stage)`, reason: 'empty-package: 0 app/contact-sheet PNGs would ship — refusing to write an empty review ZIP' });
}

// --- per-PNG integrity gate (W6, closes W5-4) -------------------------------
// Every PNG that would enter the ZIP must carry the PNG signature and be a plausible image, not a
// truncated header. This is defense-in-depth beyond the provenance ok/sizeOk flags: it catches a
// file that was truncated/corrupted on disk AFTER a healthy capture recorded it. Checked pre-write.
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
for (const f of include) {
  if (!f.isPng) continue;
  let size;
  try { size = fs.statSync(f.abs).size; } catch { violations.push({ entry: f.entry, reason: 'unreadable-png: cannot stat source' }); continue; }
  if (size < MIN_PNG_BYTES) { violations.push({ entry: f.entry, reason: `truncated-png: ${size} B < min ${MIN_PNG_BYTES} B` }); continue; }
  const fd = fs.openSync(f.abs, 'r');
  const head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  fs.closeSync(fd);
  if (!head.equals(PNG_MAGIC)) violations.push({ entry: f.entry, reason: 'truncated-png: not a valid PNG signature' });
}

// --- validate every included text entry for leaks --------------------------
for (const f of include) {
  if (!f.text) continue;
  const hits = scanText(fs.readFileSync(f.abs, 'utf8'));
  for (const h of hits) violations.push({ entry: f.entry, reason: `leak:${h.label}${h.masked ? ` [${h.masked}]` : ''}` });
}
// structural guard: never package a raw (non-export) DEVICE-METADATA/_captures/QA/logcat
for (const f of include) {
  if (RAW_EXCLUDE.has(f.entry.split('/').pop()) && !f.entry.includes('/export/')) {
    violations.push({ entry: f.entry, reason: 'raw index metadata must not ship (only the export/ copy)' });
  }
}
if (violations.length > 0) {
  console.error(`[v25-package] FAIL: ${violations.length} violation(s) in stage '${stage}' — refusing to write a ZIP.`);
  for (const v of violations) console.error(`  - ${v.entry}: ${v.reason}`);
  process.exit(1);
}

include.sort((a, b) => a.entry.localeCompare(b.entry));

// --- manifest + zip ---------------------------------------------------------
const files = include.map((f) => {
  const buf = fs.readFileSync(f.abs);
  return { name: f.entry, bytes: buf.length, sha256: sha256(buf), buffer: buf };
});
const manifest = {
  schema: 'beun-v25-visual-review/2',
  stage,
  generatedAt: new Date().toISOString(),
  note: 'Full-res app PNGs (provenanced, non-redaction, non-personal) + scrubbed export copies + index CSV. Raw originals, secrets and personal imagery excluded per EXPORT-SCRUB-LIST.md §1.',
  files: files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256 })),
  excluded_personal_png: excludedPersonal,
  excluded_personal_sidecar: excludedPersonalSidecar,
  skipped_raw_pending_redaction: skippedRedundant,
  skipped_raw_index_metadata: skippedRawMeta,
  redaction_required_screens: [...redactionScreens],
  notes,
};
const manifestBuf = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
const zipEntries = [...files.map((f) => ({ name: f.name, data: f.buffer })), { name: 'MANIFEST.json', data: manifestBuf }];

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
function buildZip(entries) {
  const { time, date } = dosDateTime(new Date(2020, 0, 1, 0, 0, 0));
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const crc = crc32(e.data);
    const defl = zlib.deflateRawSync(e.data, { level: 9 });
    const useDeflate = defl.length < e.data.length;
    const method = useDeflate ? 8 : 0;
    const cdata = useDeflate ? defl : e.data;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 names
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(time, 10);
    lfh.writeUInt16LE(date, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(cdata.length, 18);
    lfh.writeUInt32LE(e.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    parts.push(lfh, nameBuf, cdata);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(time, 12);
    cdh.writeUInt16LE(date, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(cdata.length, 20);
    cdh.writeUInt32LE(e.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cdh, nameBuf]));

    offset += lfh.length + nameBuf.length + cdata.length;
  }
  const localBuf = Buffer.concat(parts);
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localBuf.length, 16);
  return Buffer.concat([localBuf, centralBuf, eocd]);
}
function verifyZip(buf, expectedEntries) {
  if (buf.length < 22 || buf.readUInt32LE(buf.length - 22) !== 0x06054b50) {
    throw new Error('bad EOCD signature (zip truncated or malformed)');
  }
  const total = buf.readUInt16LE(buf.length - 12);
  if (total !== expectedEntries) throw new Error(`EOCD entry count ${total} != ${expectedEntries}`);
  let p = 0; let count = 0;
  while (p + 4 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const compLen = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extraLen = buf.readUInt16LE(p + 28);
    const dataStart = p + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compLen);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString('utf8');
    const storedCrc = buf.readUInt32LE(p + 14);
    const method = buf.readUInt16LE(p + 8);
    const raw = method === 8 ? zlib.inflateRawSync(data) : data;
    if (crc32(raw) !== storedCrc) throw new Error(`CRC mismatch in ${name}`);
    count += 1;
    p = dataStart + compLen;
  }
  if (count !== expectedEntries) throw new Error(`parsed ${count} locals != ${expectedEntries}`);
  return count;
}

const zipBuf = buildZip(zipEntries);
verifyZip(zipBuf, zipEntries.length);

const zipPath = path.join(outAbs, zipNameRaw); // zipNameRaw is confinement-validated (bare filename)
// W8/W9 (closes A04 W7-1 destination leg + W8-1 P3): the ZIP is the ONE file this tool is allowed to
// create, so it must prove it owns the target before writing. Three separate link classes have to be
// considered, and only two are visible to the W8 directory guard:
//   - junction/symlink: a reparse point; `lstat().isSymbolicLink()` sees it, realpath containment sees it.
//   - HARD LINK (W8-1): NOT a reparse point and `realpath` is the identity for it, so the directory legs
//     are blind. A04 measured the packager writing the whole 1,084,357-byte ZIP THROUGH a pre-created
//     `fs.linkSync` target into a file outside `artifacts/` — `writeFileSync` truncates, so that external
//     file was destroyed while the tool reported exit 0. Node exposes the class as `nlink > 1`, which is
//     why the second check exists.
//   - any other pre-existing file: silently replacing a shipped ZIP makes a run non-reproducible and is
//     the same overwrite channel without the link, so it is refused too. The operator picks a fresh
//     `--out` (or removes the file deliberately); the tool NEVER unlinks a file it did not create,
//     because refusing is reversible and unlinking is not.
// Honest limit: an attacker who can create a link at that path can also create the file, so the
// guarantee is "the packager never writes through a target it did not create", not "no external file can
// ever be affected". The guard runs BEFORE mkdirSync and before any byte is written, so a refusal leaves
// no partial artifact.
const zipTarget = fs.lstatSync(zipPath, { throwIfNoEntry: false });
if (zipTarget) {
  if (zipTarget.isSymbolicLink()) refuse(`the ZIP target is a junction/symlink, refusing to write through it: ${zipPath}`);
  const zn = fs.statSync(zipPath, { throwIfNoEntry: false });
  if (zn && zn.nlink > 1) refuse(`zip-target-hardlinked: the ZIP target ${zipPath} is a hard link with ${zn.nlink} names (nlink>1); writing would truncate a file this run did not create, possibly outside the artifacts tree. Use a fresh --out/--zip-name.`);
  refuse(`zip-target-exists: the ZIP target ${zipPath} already exists (${zipTarget.size} B); refusing to overwrite or clobber a file this run did not create. Use a fresh --out/--zip-name.`);
}
requirePhysical(zipPath, 'the ZIP target path');
fs.mkdirSync(outAbs, { recursive: true });
fs.writeFileSync(zipPath, zipBuf);

const result = {
  stage,
  zip: path.relative(REPO_ROOT, zipPath).split(path.sep).join('/'),
  zipBytes: zipBuf.length,
  zipSha256: sha256(zipBuf),
  entryCount: zipEntries.length,
  appPngCount: files.filter((f) => /\.png$/i.test(f.name) && !f.name.startsWith('00-index/export/')).length,
  files: files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256.slice(0, 16) })),
  excluded_personal_png: excludedPersonal,
  excluded_personal_sidecar: excludedPersonalSidecar,
  skipped_raw_pending_redaction: skippedRedundant,
  skipped_raw_index_metadata: skippedRawMeta,
  derived_contact_sheets: derivedPngs,
  notes,
};
if (hasFlag('json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[v25-package] stage=${stage} zip=${result.zip} entries=${result.entryCount} appPNGs=${result.appPngCount} bytes=${result.zipBytes} sha256=${result.zipSha256}`);
  for (const f of files) console.log(`  + ${f.name} (${f.bytes} B)`);
  console.log(`  + MANIFEST.json (${manifestBuf.length} B)`);
  for (const e of excludedPersonal) console.log(`  ! personal-name PNG excluded: ${e}`);
  for (const e of excludedPersonalSidecar) console.log(`  ! personal-frame metadata excluded (sidecar/note): ${e}`);
  for (const s of skippedRedundant) console.log(`  ~ raw PNG skipped, redacted variant shipped: ${s}`);
  for (const s of skippedRawMeta) console.log(`  ~ raw capture log excluded (export copy ships instead): ${s}`);
  for (const s of derivedPngs) console.log(`  * derived contact sheet (provenance-exempt): ${s}`);
  for (const n of notes) console.log(`  ~ ${n}`);
  console.log(`[v25-package] OK ${result.entryCount} entr${result.entryCount === 1 ? 'y' : 'ies'}; app-PNGs=${result.appPngCount}; personal-excluded=${excludedPersonal.length}+${excludedPersonalSidecar.length} sidecar; leak+provenance scan clean.`);
}
