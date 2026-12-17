'use strict';

// V25 visual-review packaging line — builds the EXTERNAL review ZIP.
//
//   node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir>
//     [--v25 <dir>] [--idx <dir>] [--csv <file>] [--stage-root <dir>] [--zip-name <file>]
//     [--deny-user <name>] [--require-csv] [--json]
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
//   - every 00-index/export/* scrubbed copy.
//   - the index CSV (00-index/SCREENSHOT-INDEX.csv) and any non-PNG text evidence in the stage dir.
//   - a generated MANIFEST.json.
// EXCLUDED structurally: raw 00-index/{DEVICE-METADATA.json,_captures.jsonl,QA-ACCESS-MATRIX.md,
//   logcat-appscan.txt}, .argon/, secrets, personal-screen PNGs, and un-provenanced app PNGs.
//
// Every included TEXT entry is leak-scanned (device serial, real email, Supabase project ref /
// pooler host, local username derived from os.homedir). Any hit is a non-zero failure.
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

const REPO_ROOT = process.cwd();
const V25 = path.join('artifacts', 'visual-review', 'V25');
const STAGE_DIRS = { before: ['01-before'], after: ['03-after'], comparisons: ['04-comparisons', '05-contact-sheets'] };
const TEXT_EXT = new Set(['.md', '.txt', '.json', '.jsonl', '.csv']);
// Raw originals that must never ship (their scrubbed copies live under export/ instead).
const RAW_EXCLUDE = new Set(['DEVICE-METADATA.json', '_captures.jsonl', 'QA-ACCESS-MATRIX.md', 'logcat-appscan.txt']);
// Personal-device filename markers live in ONE place (scripts/v25/v25-personal-screen.cjs) shared
// with the producer, so the two cannot drift (W6 fixes the W5-1 P1 blind spot).
// Derived composites (montages of already-provenanced comparison PNGs). They carry a sibling
// .manifest.json (per-tile SHA-256) instead of a per-capture _captures.jsonl row, so they are
// exempt from the provenance rule but still personal-filtered, integrity-checked and leak-scanned.
const DERIVED_DIRS = new Set(['05-contact-sheets']);
// A packaged PNG must at least carry the PNG signature and be a plausible image, not a 12-byte
// truncated header. Real screenshots are ~100 KB; 1 KB is a conservative floor that rejects truncation.
const MIN_PNG_BYTES = Math.max(8, Number(arg('min-png', 1024)) || 1024);

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function hasFlag(name) { return process.argv.includes(`--${name}`); }
function usageErr(msg) {
  if (msg) console.error(`[v25-package] ERROR: ${msg}`);
  console.error('usage: node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir> [--v25 <dir>] [--idx <dir>] [--csv <file>] [--stage-root <dir>] [--zip-name <file>] [--deny-user <name>] [--require-csv] [--json]');
  process.exit(2);
}

const stage = arg('stage');
const outDir = arg('out');
if (!stage || !outDir) usageErr('--stage and --out are required');
if (!STAGE_DIRS[stage]) usageErr(`--stage must be one of ${Object.keys(STAGE_DIRS).join('|')}`);

const v25Root = path.resolve(REPO_ROOT, arg('v25', arg('stage-root', V25)));
const idxDir = path.resolve(REPO_ROOT, arg('idx', path.join(v25Root, '00-index')));
const exportDir = path.join(idxDir, 'export');
const csvRawPath = path.resolve(REPO_ROOT, arg('csv', path.join(idxDir, 'SCREENSHOT-INDEX.csv')));
const csvExportPath = path.join(exportDir, 'SCREENSHOT-INDEX.csv');
// Ship the SCRUBBED index copy when the scrubber has produced it; the raw CSV may carry
// real seeded account e-mails and must never be bundled (the leak scan enforces that).
const csvPath = fs.existsSync(csvExportPath) ? csvExportPath : csvRawPath;
if (!fs.existsSync(exportDir) || !fs.statSync(exportDir).isDirectory()) {
  usageErr(`scrubbed export dir not found: ${exportDir} (run the scrubber first)`);
}
const stageDirs = (arg('stagedir') ? [path.resolve(REPO_ROOT, arg('stagedir'))] : STAGE_DIRS[stage].map((d) => path.join(v25Root, d)));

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
const provNames = new Set();
const provFiles = new Set();
const failedNames = new Set();
const failedFiles = new Set();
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
      if (o.name) provNames.add(String(o.name));
      if (o.file) provFiles.add(path.basename(String(o.file)));
    } catch { /* tolerate a malformed provenance line; absence just means no match */ }
  }
}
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
// W6 (closes W5-3): the old rule needed the literal word "serial" + a `["':=]` delimiter, so a
// device serial embedded in a `device` field or in plain prose slipped past. This catches the
// SHAPE: a bare 10-14 char run of [A-Z0-9] that contains both a digit and an uppercase letter
// (the typical Android/Samsung serial form). Placeholders are safe by construction:
// `<device-serial>` has no uppercase-alnum run; hyphenated sentinels split below length 10.
// The allowlist holds ONLY non-identifying placeholders, never a real serial.
const SERIAL_SHAPE_ALLOW = new Set(['NOTAREALSERIAL', 'PLACEHOLDER0000']);
const LEAK_RULES = [
  { label: 'device-serial', re: /\bserial\b\s*["':=]+\s*["']?([A-Za-z0-9-]{8,16})\b/gi, ok: (v) => /^</.test(v) },
  { label: 'device-serial-shape', re: /\b(?=[A-Z0-9]*[0-9])(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,14}\b/g, ok: (v) => SERIAL_SHAPE_ALLOW.has(v) || /^</.test(v) },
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
      if (rule.ok && rule.ok(val)) continue; // safe/placeholder -> skip
      hits.push({ label: rule.label, at: m.index });
      if (m[0].length === 0) rule.re.lastIndex += 1;
    }
  }
  return hits;
}

// --- collection -------------------------------------------------------------
const include = []; // {abs, entry, text, isPng}
const violations = [];
const excludedPersonal = [];
const skippedRedundant = [];
const skippedRawMeta = [];
const derivedPngs = [];
const notes = [];
const exportBasenames = new Set();
for (const abs of walk(exportDir)) exportBasenames.add(path.basename(abs));

// (1) scrubbed export copies (source of truth for all index/metadata/redacted variants)
for (const abs of walk(exportDir)) {
  const base = path.basename(abs);
  const isPng = /\.png$/i.test(base);
  if (isPng && isPersonalFilename(base)) { excludedPersonal.push(`00-index/export/${base}`); continue; }
  const entry = `00-index/export/${path.relative(exportDir, abs).split(path.sep).join('/')}`;
  include.push({ abs, entry, text: TEXT_EXT.has(path.extname(base).toLowerCase()), isPng });
}

// (2) app PNGs + text evidence from the stage dirs (outside 00-index by construction)
for (const sd of stageDirs) {
  for (const abs of walk(sd)) {
    const rel = relFromStage(abs);
    const base = path.basename(abs);
    const stem = base.replace(/\.png$/i, '');
    if (/\.png$/i.test(base)) {
      if (isPersonalFilename(base)) { excludedPersonal.push(rel); continue; }
      if (DERIVED_DIRS.has(path.basename(sd))) {
        // Contact sheet / montage: derived composite, no per-capture provenance row required.
        include.push({ abs, entry: rel, text: false, isPng: true });
        derivedPngs.push(rel);
        continue;
      }
      const screenId = stem.split('__')[0];
      if (redactionScreens.has(screenId)) {
        // REDACTION_REQUIRED: ship only the redacted export variant, never the raw app PNG.
        if (exportBasenames.has(base)) { skippedRedundant.push(`${rel} -> variant under 00-index/export/`); continue; }
        violations.push({ entry: rel, reason: 'missing-redaction: REDACTION_REQUIRED screen has no redacted export variant' });
        continue;
      }
      if (failedNames.has(stem) || failedFiles.has(base)) {
        violations.push({ entry: rel, reason: 'failed-capture: provenance row is flagged ok:false / pngMagicOk:false / sizeOk:false' });
        continue;
      }
      if (!provNames.has(stem) && !provFiles.has(base)) {
        violations.push({ entry: rel, reason: 'unprovenanced: no row in 00-index/export/_captures.jsonl' });
        continue;
      }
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
  for (const h of hits) violations.push({ entry: f.entry, reason: `leak:${h.label}` });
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

fs.mkdirSync(path.resolve(REPO_ROOT, outDir), { recursive: true });
const zipName = arg('zip-name', `BEUN-Academy-V25-${stage.toUpperCase()}-VISUAL-REVIEW.zip`);
const zipPath = path.resolve(REPO_ROOT, outDir, zipName);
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
  for (const s of skippedRedundant) console.log(`  ~ raw PNG skipped, redacted variant shipped: ${s}`);
  for (const s of skippedRawMeta) console.log(`  ~ raw capture log excluded (export copy ships instead): ${s}`);
  for (const s of derivedPngs) console.log(`  * derived contact sheet (provenance-exempt): ${s}`);
  for (const n of notes) console.log(`  ~ ${n}`);
  console.log(`[v25-package] OK ${result.entryCount} entr${result.entryCount === 1 ? 'y' : 'ies'}; app-PNGs=${result.appPngCount}; personal-excluded=${excludedPersonal.length}; leak+provenance scan clean.`);
}
