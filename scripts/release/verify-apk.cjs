#!/usr/bin/env node
/**
 * Fail-closed Android APK verification for BEÜN Academy.
 * Usage: node scripts/release/verify-apk.cjs [path-to.apk]
 */
const { execFileSync, execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { releaseSigningIsNonDebug, classifySigning } = require('./signing-verification.cjs');
const { parseNativeAbis } = require('./apk-badging.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
// Windows paths are case-insensitive, so a destination like ARTIFACTS\RELEASE resolves to the
// same release directory as artifacts/release; compare normalized case-insensitively there.
const samePath = (a, b) => {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
};
const verifyOnly = process.argv.includes('--verify-only');
const positionalApk = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const APK = positionalApk ?? path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'internal', 'app-internal.apk');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!SDK) throw new Error('ANDROID_HOME/ANDROID_SDK_ROOT is required.');
const buildToolsDir = path.join(SDK, 'build-tools');
const latest = fs.readdirSync(buildToolsDir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
const AAPT2 = path.join(buildToolsDir, latest, 'aapt2.exe');
const APKSIGNER = path.join(buildToolsDir, latest, 'apksigner.bat');
const ZIPALIGN = path.join(buildToolsDir, latest, 'zipalign.exe');
for (const tool of [APK, AAPT2, APKSIGNER, ZIPALIGN]) {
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
const abis = parseNativeAbis(badging);
const signingCertSha256 = /SHA-256 digest: ([0-9a-f]{64})/i.exec(certs)?.[1]?.toLowerCase() ?? null;
const debuggable = /application-debuggable/.test(badging);
const nativeCheck = (command, args) => {
  try {
    execFileSync(command, args, { cwd: ROOT, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};
const production = packageName === 'dev.beun.academy';
// The ABI contract file is the shared source of truth (build script + verifier). BEUN_EXPECTED_ABIS
// stays supported for ad hoc single-ABI runs; production always requires every known ABI.
const ABI_CONTRACT = (process.env.BEUN_ABI_CONTRACT ?? '').trim();
const EXPECTED_ABIS = (process.env.BEUN_EXPECTED_ABIS ?? '').trim();
const KNOWN_ABIS = new Set(['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']);
if (ABI_CONTRACT && !fs.existsSync(ABI_CONTRACT)) throw new Error(`BEUN_ABI_CONTRACT points at a missing file: ${ABI_CONTRACT}`);
if (EXPECTED_ABIS) {
  for (const abi of EXPECTED_ABIS.split(',').map((value) => value.trim()).filter(Boolean)) {
    if (!KNOWN_ABIS.has(abi)) throw new Error(`BEUN_EXPECTED_ABIS contains unsupported ABI: ${abi}`);
  }
}
let nativeCompatibilityNotes = '';
let nativeElfAndAbiCompatible = false;
try {
  nativeCompatibilityNotes = execFileSync('python', [path.join(ROOT, 'scripts/release/apk_native_compat.py'), APK,
    ...(production ? ['--production'] : []),
    ...(ABI_CONTRACT ? ['--contract', ABI_CONTRACT] : []),
    ...(EXPECTED_ABIS ? ['--require-abis', EXPECTED_ABIS.replace(/\s+/g, '')] : [])],
  { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }).trim();
  nativeElfAndAbiCompatible = true;
} catch (caught) {
  // Missing Python, unreadable APK, or incompatible libraries fail the check; keep the reason
  // so a failure is reported honestly instead of collapsing into a bare false.
  const detail = [caught?.stdout, caught?.stderr].filter(Boolean).join('\n').trim();
  nativeCompatibilityNotes = detail || `native compatibility check failed (exit ${caught?.status ?? 'unknown'})`;
}
let debugFingerprint = null;
// Read the local debug certificate for every artifact kind, not only production packages: a QA build
// must be labelled debug-signed rather than "unknown signer", or its debug signature goes unreported.
if (fs.existsSync(path.join(ROOT, 'android/app/debug.keystore'))) {
  try {
    const keytool = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'keytool.exe') : 'keytool';
    const debugCert = execFileSync(keytool, [
      '-J-Duser.language=en', '-list', '-v', '-keystore', path.join(ROOT, 'android/app/debug.keystore'),
      '-storepass', 'android', '-alias', 'androiddebugkey',
    ], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
    debugFingerprint = /SHA256:\s*([a-f0-9:]+)/i.exec(debugCert)?.[1]?.replace(/:/g, '').toLowerCase() ?? null;
  } catch {
    // Production verification fails closed if the local debug certificate cannot be compared.
  }
}

const signingClass = classifySigning({
  signingCertSha256,
  debugCertSha256: debugFingerprint,
  approvedReleaseCertSha256: process.env.BEUN_RELEASE_CERT_SHA256,
  productionPackage: production,
});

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
  releaseSigningNotDebug: releaseSigningIsNonDebug(production, signingCertSha256, debugFingerprint, process.env.BEUN_RELEASE_CERT_SHA256),
  zipAligned16KiB: nativeCheck(ZIPALIGN, ['-c', '-P', '16', '4', APK]),
  nativeElfAndAbiCompatible,
};
const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('FAIL_CLOSED', JSON.stringify({ failed, checks, label, packageName, versionCode, versionName }, null, 2));
  process.exit(1);
}

const releaseOverride = process.env.BEUN_RELEASE_OUTPUT_DIR;
const verificationOverride = process.env.BEUN_VERIFICATION_OUTPUT_DIR;
const defaultReleaseDir = path.join(ROOT, 'artifacts', 'release');
const releaseDir = releaseOverride ? path.resolve(ROOT, releaseOverride) : defaultReleaseDir;
const verificationDir = verificationOverride ? path.resolve(ROOT, verificationOverride) : path.join(ROOT, 'artifacts', 'verification');
const isDebugOrQaArtifact = !signingClass.productionSigningVerified || packageName.endsWith('.qa');

if (!verifyOnly && isDebugOrQaArtifact && samePath(releaseDir, defaultReleaseDir)) {
  throw new Error('REFUSE_DEBUG_QA_TO_RELEASE_DIR: debug-signed or QA APKs cannot be written to artifacts/release; pass --verify-only or BEUN_RELEASE_OUTPUT_DIR.');
}

let target = APK;
if (!verifyOnly) {
  if ((releaseOverride && fs.existsSync(releaseDir)) || (verificationOverride && fs.existsSync(verificationDir))) {
    throw new Error('Custom release and verification output directories must be fresh.');
  }
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.mkdirSync(verificationDir, { recursive: true });
  target = path.join(releaseDir, 'BEUN-Academy.apk');
  fs.copyFileSync(APK, target);
}
const hash = sha256(target);
if (!verifyOnly) {
  fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${hash} *BEUN-Academy.apk\n`);
}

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
  artifactKind: signingClass.artifactKind,
  productionSigningVerified: signingClass.productionSigningVerified,
  signingVerdict: signingClass.label,
  internalTestPackage: packageName.endsWith('.qa'),
  nativeCompatibilityNotes,
  checks,
  tools: { buildTools: latest },
};
if (!verifyOnly) {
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
      `- Artifact kind: ${signingClass.artifactKind}`,
      `- Signing verdict: ${signingClass.label}`,
      `- minSdk/targetSdk: ${minSdk}/${targetSdk}`,
      `- ABIs: ${abis.join(', ')}`,
      `- Checks: ${Object.entries(checks).map(([k, v]) => `${k}=${v}`).join(', ')}`,
      '',
    ].join('\n'),
  );
}
console.log(JSON.stringify(result, null, 2));
