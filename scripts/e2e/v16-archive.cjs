#!/usr/bin/env node
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const ART = path.join(ROOT, 'artifacts', 'v16');
const STAGE = path.join(ART, '.stage');
const ZIP = path.join(ART, 'BEUN-Academy-V16-Readiness.zip');

const required = [
  'verification.json',
  'manifest.json',
  'SHA256SUMS.txt',
  'V16_FINAL_REPORT.md',
  'apk/BEUN-Academy-V16-QA.apk',
];
for (const file of required) {
  if (!fs.existsSync(path.join(ART, file))) throw new Error(`Missing artifact: ${file}`);
}

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(path.join(STAGE, 'apk'), { recursive: true });
fs.mkdirSync(path.join(STAGE, 'docs'), { recursive: true });

const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
for (const file of ['verification.json', 'manifest.json', 'SHA256SUMS.txt']) {
  copy(path.join(ART, file), path.join(STAGE, file));
}
copy(path.join(ART, 'apk', 'BEUN-Academy-V16-QA.apk'), path.join(STAGE, 'apk', 'BEUN-Academy-V16-QA.apk'));
for (const file of fs.readdirSync(ART)) {
  if (/^V16_.*\.md$/.test(file)) copy(path.join(ART, file), path.join(STAGE, file));
}
const docsDir = path.join(ROOT, 'docs', 'v16');
for (const file of fs.readdirSync(docsDir)) {
  if (file.endsWith('.md')) copy(path.join(docsDir, file), path.join(STAGE, 'docs', file));
}

fs.rmSync(ZIP, { force: true });
// Python zipfile: PowerShell Compress-Archive is unreliable on this spaced staging path
// (it can print a success token without producing the archive).
const helper = path.join(ART, '.zip-helper.py');
fs.writeFileSync(
  helper,
  [
    'import os, sys, zipfile',
    'stage, target = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:',
    '    for root, _, files in os.walk(stage):',
    '        for name in files:',
    '            full = os.path.join(root, name)',
    '            z.write(full, os.path.relpath(full, stage))',
    '',
  ].join('\n'),
);
execSync(`python "${helper}" "${STAGE}" "${ZIP}"`, { stdio: 'inherit' });
fs.rmSync(helper, { force: true });
if (!fs.existsSync(ZIP) || fs.statSync(ZIP).size === 0) {
  throw new Error('Archive was not produced.');
}
const entries = execSync(`python -c "import zipfile,sys; print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))" ${JSON.stringify(ZIP)}`, {
  encoding: 'utf8',
}).trim().split(/\r?\n/);
const requiredEntries = [
  'apk/BEUN-Academy-V16-QA.apk',
  'verification.json',
  'manifest.json',
  'SHA256SUMS.txt',
  'V16_FINAL_REPORT.md',
];
for (const entry of requiredEntries) {
  if (!entries.includes(entry)) throw new Error(`Archive missing ${entry}`);
}
if (entries.some((entry) => /\.env|\.log$|keystore|google-services\.json|node_modules|\.apk$/i.test(entry) && entry !== 'apk/BEUN-Academy-V16-QA.apk')) {
  throw new Error('Archive contains a disallowed file.');
}
fs.rmSync(STAGE, { recursive: true, force: true });

const bytes = fs.statSync(ZIP).size;
console.log(JSON.stringify({ zip: path.relative(ROOT, ZIP), sizeBytes: bytes }, null, 2));
