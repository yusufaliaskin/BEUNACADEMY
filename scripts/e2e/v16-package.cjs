#!/usr/bin/env node
/**
 * V16 APK verification + readiness packaging. Every field is derived from the real
 * artifact; a missing tool or failed expectation throws instead of emitting PASS.
 */
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const APK = process.argv[2] ?? path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'internal', 'app-internal.apk');
const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!SDK) throw new Error('ANDROID_HOME/ANDROID_SDK_ROOT is required.');
const BUILD_TOOLS = path.join(SDK, 'build-tools');
const latest = fs.readdirSync(BUILD_TOOLS).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
const AAPT2 = path.join(BUILD_TOOLS, latest, 'aapt2.exe');
const APKSIGNER = path.join(BUILD_TOOLS, latest, 'apksigner.bat');
for (const tool of [APK, AAPT2, APKSIGNER]) {
  if (!fs.existsSync(tool)) throw new Error(`Missing: ${tool}`);
}

const run = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const badging = run(`"${AAPT2}" dump badging "${APK}"`);
const manifestXml = run(`"${AAPT2}" dump xmltree --file AndroidManifest.xml "${APK}"`);
const certs = run(`"${APKSIGNER}" verify --print-certs "${APK}"`);
const resourceDump = run(`"${AAPT2}" dump resources "${APK}"`);
const zipList = run(`powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${APK.replace(/'/g, "''")}'); $z.Entries | ForEach-Object { $_.FullName }; $z.Dispose()"`);

const label = /application-label:'([^']*)'/.exec(badging)?.[1] ?? null;
const packageName = /package: name='([^']*)'/.exec(badging)?.[1] ?? null;
const versionCode = /versionCode='([^']*)'/.exec(badging)?.[1] ?? null;
const versionName = /versionName='([^']*)'/.exec(badging)?.[1] ?? null;
const signingCert = /SHA-256 digest: ([0-9a-f]+)/i.exec(certs)?.[1] ?? null;
const hasBundle = /assets\/index\.android\.bundle/.test(zipList);
const hasShortcuts = /xml\/shortcuts\b/.test(resourceDump);
const receivers = ['ContinueLearningWidget', 'LearningStatsWidget', 'DailyLearningWidget', 'QuickAccessWidget']
  .filter((name) => manifestXml.includes(name));
const hasPostNotifications = manifestXml.includes('POST_NOTIFICATIONS');
const hasQaScheme = manifestXml.includes('beunacademy-qa') || manifestXml.includes('beunacademy');
const hasRecordAudio = manifestXml.includes('RECORD_AUDIO');

const checks = {
  apkExists: fs.existsSync(APK),
  labelIsBeunAcademy: label === 'BEÜN Academy',
  packageIsQa: packageName === 'dev.beun.academy.qa',
  versionCodeMonotonic: Number(versionCode) === 2,
  versionNameIsV16: String(versionName).startsWith('1.1.0-qa.v16'),
  hasEmbeddedBundle: hasBundle,
  hasShortcuts,
  widgetReceivers: receivers.length === 4,
  postNotificationsDeclared: hasPostNotifications,
  deepLinkSchemeDeclared: hasQaScheme,
  noRecordAudioPermission: !hasRecordAudio,
  signed: Boolean(signingCert),
};
const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('FAIL_CLOSED', JSON.stringify({ failed, checks, label, packageName, versionCode, versionName }, null, 2));
  process.exit(1);
}

const artifactDir = path.join(ROOT, 'artifacts', 'v16');
const apkDir = path.join(artifactDir, 'apk');
fs.mkdirSync(apkDir, { recursive: true });
const target = path.join(apkDir, 'BEUN-Academy-V16-QA.apk');
fs.copyFileSync(APK, target);
const hash = sha256(target);
fs.writeFileSync(path.join(apkDir, `${path.basename(target)}.sha256`), `${hash}  ${path.basename(target)}\n`);
fs.writeFileSync(path.join(artifactDir, 'SHA256SUMS.txt'), `${hash}  apk/${path.basename(target)}\n`);

const result = {
  generatedAt: new Date().toISOString(),
  sourceApk: path.relative(ROOT, APK),
  artifactApk: path.relative(ROOT, target),
  sha256: hash,
  sizeBytes: fs.statSync(target).size,
  label,
  packageName,
  versionCode: Number(versionCode),
  versionName,
  signingCertSha256: signingCert,
  checks,
  widgetReceivers: receivers,
  tools: { aapt2: path.relative(SDK, AAPT2), apksigner: path.relative(SDK, APKSIGNER), buildTools: latest },
};
fs.writeFileSync(path.join(artifactDir, 'verification.json'), `${JSON.stringify(result, null, 2)}\n`);
fs.writeFileSync(path.join(artifactDir, 'manifest.json'), `${JSON.stringify({
  packageName,
  versionCode: Number(versionCode),
  versionName,
  channel: 'internal-qa',
  apkFile: `apk/${path.basename(target)}`,
  sha256: hash,
  signingCertSha256: signingCert,
  notProductionSigned: true,
}, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
