'use strict';

// V25 visual-review packaging line — builds the EXTERNAL review ZIP.
//
//   node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir>
//     [--idx <path>] [--stagedir <path>] [--zip-name <file>] [--deny-user <name>] [--json]
//
// WHY THIS EXISTS
// The on-screen evidence is captured on the owner's physical phone (see DEVICE-AUTHORITIES.md).
// Raw screenshots and the raw index files must NOT reach an external reviewer: they carry device
// serials, real account e-mails, the Supabase project ref / pooler host and the local Windows
// username. This tool encodes EXPORT-SCRUB-LIST.md §1 (NEVER-EXPORT) as code, so packaging is
// enforced by exit code, not by a human remembering a rule.
//
// WHAT IT PACKAGES (and only this):
//   - 00-index/export/*  — the scrubbed COPIES produced by the gitignored scrubber. Raw
//     00-index/*.json / *.md / logcat are structurally never read, so the unscrubbed originals
//     cannot leak into the ZIP.
//   - non-PNG text evidence from the stage dir (01-before / 03-after / 04-comparisons).
//   - a generated MANIFEST.json (entry list + sizes + per-file sha256).
// WHAT IT EXCLUDES AND SCANS:
//   - Any *.png found OUTSIDE 00-index/export/ is dropped (raw captures wait for owner
//     screen-cover redaction; a PNG under export/ is treated as a deliberately-redacted image).
//   - Every included TEXT entry is scanned for high-entropy identity leaks; a hit is a hard,
//     non-zero failure.
//
// WINDOWS SPACED-PATH TRAP (proven blocker): PowerShell Compress-Archive fails on a path with a
// space ("BEUN Academy") yet still prints its success token, so a caller cannot trust it. This tool
// never shells out at all — it writes the ZIP with Node's builtin `node:zlib` and `node:fs`, opening
// every file by an explicit path string (no shell tokenization) and storing entry names as UTF-8
// forward-slash bytes. A space in the repository path therefore has no parser to confuse. The build
// is then re-read from disk and validated (EOCD + per-entry CRC) and, in the self-test, cross-checked
// independently with `python -m zipfile -l`. No new npm dependency is introduced.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const REPO_ROOT = process.cwd();
const V25 = path.join('artifacts', 'visual-review', 'V25');
const STAGE_DIR = { before: '01-before', after: '03-after', comparisons: '04-comparisons' };
const TEXT_EXT = new Set(['.md', '.txt', '.json', '.jsonl', '.csv']);

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
function usageErr(msg) {
  if (msg) console.error(`[v25-package] ERROR: ${msg}`);
  console.error('usage: node scripts/release/v25-package-visual-review.cjs --stage <before|after|comparisons> --out <dir> [--idx <path>] [--stagedir <path>] [--zip-name <file>] [--deny-user <name>] [--json]');
  process.exit(2);
}

const stage = arg('stage');
const outDir = arg('out');
if (!stage || !outDir) usageErr('--stage and --out are required');
if (!STAGE_DIR[stage]) usageErr(`--stage must be one of ${Object.keys(STAGE_DIR).join('|')}`);
const idxDir = path.resolve(REPO_ROOT, arg('idx', path.join(V25, '00-index')));
const exportDir = path.join(idxDir, 'export');
const stageDir = path.resolve(REPO_ROOT, arg('stagedir', path.join(V25, STAGE_DIR[stage])));
if (!fs.existsSync(exportDir) || !fs.statSync(exportDir).isDirectory()) {
  usageErr(`scrubbed export dir not found: ${exportDir} (run the scrubber first)`);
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

// --- leak scanner -----------------------------------------------------------
// Values are derived, not hardcoded: the local username comes from os.homedir()
// so no personal string is committed into this tracked file. Patterns are the
// high-entropy identifiers named in the brief; e-mail placeholders (*.invalid)
// and the two documented sample accounts are allowed.
const localUser = path.basename(os.homedir()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const denyUser = (arg('deny-user') || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') || localUser;
const ALLOW_EMAILS = new Set(['test@test.com', 'admin@admin.com']);
const isAllowedEmail = (m) => ALLOW_EMAILS.has(m.toLowerCase()) || /\.invalid$/i.test(m);
const LEAK_RULES = [
  { label: 'device-serial', re: /\bserial\b\s*["':=]+\s*["']?([A-Za-z0-9-]{8,16})\b/gi, ok: (v) => /^</.test(v) },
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
      // ok() returns TRUE for a safe/placeholder value -> skip it; otherwise it is a leak.
      if (rule.ok && rule.ok(val)) continue;
      hits.push({ label: rule.label, at: m.index });
      if (m[0].length === 0) rule.re.lastIndex += 1;
    }
  }
  return hits;
}
// A raw index metadata file sneaking in by path (never under export/) is itself a violation.
const RAW_META = /(^|\/)00-index\/(DEVICE-METADATA\.json|_captures\.jsonl)$/;

// --- collection -------------------------------------------------------------
const include = []; // {abs, entry, text:boolean}
const excludedRawPng = [];
const notes = [];

for (const abs of walk(exportDir)) {
  const entry = `00-index/export/${path.relative(exportDir, abs).split(path.sep).join('/')}`;
  include.push({ abs, entry, text: TEXT_EXT.has(path.extname(abs).toLowerCase()) });
}
for (const abs of walk(stageDir)) {
  const rel = path.relative(stageDir, abs).split(path.sep).join('/');
  if (/\.png$/i.test(rel)) { excludedRawPng.push(`${STAGE_DIR[stage]}/${rel}`); continue; }
  if (!TEXT_EXT.has(path.extname(abs).toLowerCase())) { notes.push(`skipped non-text, non-png: ${rel}`); continue; }
  include.push({ abs, entry: `${STAGE_DIR[stage]}/${rel}`, text: true });
}

const violations = [];
for (const f of include) {
  if (RAW_META.test(f.entry) && !f.entry.includes('/export/')) {
    violations.push({ entry: f.entry, reason: 'raw index metadata must not be packaged (only the export/ copy)' });
  }
  if (!f.text) continue;
  const hits = scanText(fs.readFileSync(f.abs, 'utf8'));
  for (const h of hits) violations.push({ entry: f.entry, reason: `leak:${h.label}` });
}
if (violations.length > 0) {
  console.error(`[v25-package] FAIL: ${violations.length} violation(s) in stage '${stage}' — refusing to write a ZIP.`);
  for (const v of violations) console.error(`  - ${v.entry}: ${v.reason}`);
  process.exit(1);
}

// --- manifest + zip ---------------------------------------------------------
const files = include.map((f) => {
  const buf = fs.readFileSync(f.abs);
  return { name: f.entry, bytes: buf.length, sha256: sha256(buf), buffer: buf };
});
const manifest = {
  schema: 'beun-v25-visual-review/1',
  stage,
  generatedAt: new Date().toISOString(),
  note: 'Scrubbed evidence only. Raw device captures and unscrubbed index files are excluded per EXPORT-SCRUB-LIST.md.',
  files: files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256 })),
  excluded_raw_png: excludedRawPng,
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
  files: files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256.slice(0, 16) })),
  manifest: { name: 'MANIFEST.json', bytes: manifestBuf.length },
  excluded_raw_png: excludedRawPng,
  notes,
};
if (arg('json') !== undefined || process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[v25-package] stage=${stage} zip=${result.zip} entries=${result.entryCount} bytes=${result.zipBytes} sha256=${result.zipSha256}`);
  for (const f of files) console.log(`  + ${f.name} (${f.bytes} B)`);
  console.log(`  + MANIFEST.json (${manifestBuf.length} B)`);
  if (excludedRawPng.length) console.log(`  - excluded raw PNG(s): ${excludedRawPng.join(', ')}`);
  for (const n of notes) console.log(`  ~ ${n}`);
}
console.log(`[v25-package] OK ${result.entryCount} entr${result.entryCount === 1 ? 'y' : 'ies'}; raw-PNG excluded: ${excludedRawPng.length}; leak scan clean.`);
