#!/usr/bin/env node
/**
 * Fail-closed Android APK verification for BEÜN Academy.
 * Usage: node scripts/release/verify-apk.cjs [path-to.apk]
 */
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const APK = process.argv[2] ?? path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'internal', 'app-internal.apk');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!SDK) throw new Error('ANDROID_HOME/ANDROID_SDK_ROOT is required.');
const buildToolsDir = path.join(SDK, 'build-tools');
const latest = fs.readdirSync(buildToolsDir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
const AAPT2 = path.join(buildToolsDir, latest, 'aapt2.exe');
const APKSIGNER = path.join(buildToolsDir, latest, 'apksigner.bat');
for (const tool of [APK, AAPT2, APKSIGNER]) {
  if (!fs.existsSync(tool)) throw new Error(`Missing: ${tool}`);
}

const run = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const badging = run(`"${AAPT2}" dump badging "${APK}"`);
const resources = run(`"${AAPT2}" dump resources "${APK}"`);
const manifestXml = run(`"${AAPT2}" dump xmltree --file AndroidManifest.xml "${APK}"`);
const certs = run(`"${APKSIGNER}" verify --print-certs "${APK}"`);

const pick = (pattern) => badging.match(pattern)?.[1] ?? null;
const label = pick(/application-label:'([^']*)'/);
const packageName = pick(/package: name='([^']*)'/);
const versionCode = Number(pick(/versionCode='(\d+)'/));
const versionName = pick(/versionName='([^']*)'/);
const minSdk = Number(pick(/minSdkVersion:'(\d+)'/));
const targetSdk = Number(pick(/targetSdkVersion:'(\d+)'/));
const abis = [...badging.matchAll(/native-code: '([^']+)'/g)].flatMap((m) => m[1].split(' '));
const signingCertSha256 = /SHA-256 digest: ([0-9a-f]{64})/i.exec(certs)?.[1]?.toLowerCase() ?? null;
const debuggable = /application-debuggable/.test(badging);

const checks = {
  apkExists: fs.existsSync(APK),
  labelIsBeunAcademy: label === 'BEUN Academy',
  allowedPackage: packageName === 'dev.beun.academy' || packageName === 'dev.beun.academy.qa' || packageName === 'dev.beun.academy.dev',
  versionNameMatchesPackageJson: versionName === pkg.version,
  versionCodeAtLeast3: Number.isFinite(versionCode) && versionCode >= 3,
  hasEmbeddedBundle: /assets\/index\.android\.bundle/.test(
    run(`powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${APK.replace(/'/g, "''")}'); $z.Entries | ForEach-Object { $_.FullName }; $z.Dispose()"`),
  ),
  hasShortcuts: /xml\/shortcuts\b/.test(resources),
  widgetReceivers: ['ContinueLearningWidget', 'LearningStatsWidget', 'DailyLearningWidget', 'QuickAccessWidget']
    .every((name) => manifestXml.includes(name)),
  postNotificationsDeclared: manifestXml.includes('POST_NOTIFICATIONS'),
  deepLinkSchemeDeclared: manifestXml.includes('beunacademy-qa') || manifestXml.includes('beunacademy'),
  noRecordAudio: !manifestXml.includes('RECORD_AUDIO'),
  noCameraPermission: !manifestXml.includes('android.permission.CAMERA'),
  noBroadStorage: !manifestXml.includes('READ_EXTERNAL_STORAGE'),
  signed: Boolean(signingCertSha256),
};
const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('FAIL_CLOSED', JSON.stringify({ failed, checks, label, packageName, versionCode, versionName }, null, 2));
  process.exit(1);
}

const releaseOverride = process.env.BEUN_RELEASE_OUTPUT_DIR;
const verificationOverride = process.env.BEUN_VERIFICATION_OUTPUT_DIR;
const releaseDir = releaseOverride ? path.resolve(ROOT, releaseOverride) : path.join(ROOT, 'artifacts', 'release');
const verificationDir = verificationOverride ? path.resolve(ROOT, verificationOverride) : path.join(ROOT, 'artifacts', 'verification');
if ((releaseOverride && fs.existsSync(releaseDir)) || (verificationOverride && fs.existsSync(verificationDir))) {
  throw new Error('Custom release and verification output directories must be fresh.');
}
fs.mkdirSync(releaseDir, { recursive: true });
fs.mkdirSync(verificationDir, { recursive: true });
const target = path.join(releaseDir, 'BEUN-Academy.apk');
fs.copyFileSync(APK, target);
const hash = sha256(target);
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${hash} *BEUN-Academy.apk\n`);

const result = {
  product: 'BEUN Academy',
  generatedAt: new Date().toISOString(),
  apk: path.relative(ROOT, target),
  sha256: hash,
  sizeBytes: fs.statSync(target).size,
  label,
  packageName,
  versionName,
  versionCode,
  minSdk,
  targetSdk,
  supportedAbis: abis,
  debuggable,
  signingCertSha256,
  internalTestPackage: packageName.endsWith('.qa'),
  checks,
  tools: { buildTools: latest },
};
fs.writeFileSync(path.join(verificationDir, 'verification.json'), `${JSON.stringify(result, null, 2)}\n`);
fs.writeFileSync(
  path.join(verificationDir, 'report.md'),
  [
    '# APK verification',
    '',
    `- Product: ${result.product}`,
    `- Version: ${versionName} (versionCode ${versionCode})`,
    `- Package: ${packageName}${result.internalTestPackage ? ' (internal test)' : ''}`,
    `- Label: ${label}`,
    `- Size: ${result.sizeBytes} bytes`,
    `- SHA-256: ${hash}`,
    `- Signing cert: ${signingCertSha256}`,
    `- minSdk/targetSdk: ${minSdk}/${targetSdk}`,
    `- ABIs: ${abis.join(', ')}`,
    `- Checks: ${Object.entries(checks).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    '',
  ].join('\n'),
);
console.log(JSON.stringify(result, null, 2));
