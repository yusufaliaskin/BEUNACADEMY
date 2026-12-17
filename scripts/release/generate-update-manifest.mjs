import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { buildUpdateManifest, parseBadging } from './update-manifest-build.cjs';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const apkPath = arg('apk');
if (!apkPath || !existsSync(apkPath)) {
  console.error('Usage: node scripts/release/generate-update-manifest.mjs --apk <app.apk> [--notes <file>] [--out <dir>]'
    + ' [--channel stable|internal-test] [--min-supported-version-code <n>] [--abi-contract <json>]'
    + ' [--debug-cert <sha256>]');
  process.exit(1);
}

const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdkRoot) {
  console.error('ANDROID_HOME/ANDROID_SDK_ROOT is required for aapt.');
  process.exit(1);
}
const buildToolsRoot = path.join(sdkRoot, 'build-tools');
const aaptDir = process.platform === 'win32'
  ? execFileSync('powershell', ['-NoProfile', '-Command', `(Get-ChildItem '${buildToolsRoot}' | Sort-Object Name -Descending | Select-Object -First 1).FullName`], { encoding: 'utf8' }).trim()
  : path.join(buildToolsRoot, readdirSync(buildToolsRoot).sort().at(-1));
const aapt = path.join(aaptDir, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');

const apksigner = process.platform === 'win32'
  ? path.join(aaptDir, 'apksigner.bat')
  : path.join(aaptDir, 'apksigner');
if (!existsSync(apksigner)) {
  console.error('apksigner is required to record the signing certificate fingerprint.');
  process.exit(1);
}
// apksigner.bat cannot be spawned directly (Node refuses .bat without a shell) and shell:true joins
// arguments without quoting, so a path containing a space ("...\BEUN Academy\...") used to split.
// cmd.exe /d /s /c with verbatim arguments and the documented doubled outer quotes keeps the quoted
// batch path and APK path intact; the non-Windows branch calls the binary by argv (no shell at all).
const signerCerts = process.platform === 'win32'
  ? execFileSync(
    process.env.ComSpec || 'cmd.exe',
    ['/d', '/s', '/c', `""${apksigner}" verify --print-certs "${apkPath}""`],
    { encoding: 'utf8', windowsVerbatimArguments: true },
  )
  : execFileSync(apksigner, ['verify', '--print-certs', apkPath], { encoding: 'utf8' });
const signingCertSha256 = signerCerts.match(/certificate SHA-256 digest:\s*([a-f0-9]{64})/i)?.[1]?.toLowerCase();
if (!signingCertSha256) {
  console.error('Could not read the APK signing certificate SHA-256 digest; refusing to emit a release manifest.');
  process.exit(1);
}

const badging = execFileSync(aapt, ['dump', 'badging', apkPath], { encoding: 'utf8' });
const identity = parseBadging(badging);
const abis = identity.abis;

if (!identity.packageName || !identity.versionCode || !identity.versionName || !identity.minSdk || abis.length === 0) {
  console.error('Could not read APK metadata.');
  process.exit(1);
}

/**
 * The debug certificate is the one signingConfig.debug uses. Reading its fingerprint from the
 * keystore the build actually signs with (never a hardcoded value) is what makes a debug-signed
 * "stable" release impossible to publish: the installed app carries the production certificate, so
 * such an APK is rejected by the system installer and the update silently never lands.
 */
function resolveDebugCert() {
  const provided = arg('debug-cert');
  if (provided) return provided.toLowerCase().replace(/[^a-f0-9]/g, '');
  const gradleFile = 'android/app/build.gradle';
  let storeFile = 'android/app/debug.keystore';
  if (existsSync(gradleFile)) {
    const declared = readFileSync(gradleFile, 'utf8')
      .match(/signingConfigs\s*\{\s*debug\s*\{[\s\S]{0,400}?storeFile\s+file\(['"]([^'"]+)['"]\)/)?.[1];
    if (declared) storeFile = path.join('android/app', declared);
  }
  if (!existsSync(storeFile)) return null;
  try {
    const listing = execFileSync('keytool', ['-list', '-v', '-keystore', storeFile, '-storepass', 'android'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return listing.match(/SHA256:\s*([0-9a-f:]+)\s*$/im)?.[1]?.toLowerCase().replace(/[^a-f0-9]/g, '') ?? null;
  } catch {
    return null;
  }
}
const debugCertSha256 = resolveDebugCert();
const requestedChannel = arg('channel') ?? (identity.packageName.endsWith('.qa') ? 'internal-test' : 'stable');
if (!debugCertSha256 && requestedChannel === 'stable') {
  console.error('Refusing to publish a stable release: the debug signing certificate fingerprint could not be resolved, so the debug-signer guard cannot run.');
  process.exit(1);
}
if (!debugCertSha256) {
  console.warn('WARNING: the debug signing certificate fingerprint could not be resolved; the debug-signer guard is inactive.');
}

const contractPath = arg('abi-contract', 'scripts/android/native-abi-contract.json');
let contract = null;
if (contractPath !== 'none') {
  if (!existsSync(contractPath)) {
    console.error(`ABI contract ${contractPath} is required to publish; pass --abi-contract none to opt out.`);
    process.exit(1);
  }
  contract = JSON.parse(readFileSync(contractPath, 'utf8'));
  if (contract.packaging !== 'universal') {
    console.error(`ABI contract ${contractPath} declares packaging "${contract.packaging}"; a single-APK release requires universal.`);
    process.exit(1);
  }
}

const sha256 = await new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  createReadStream(apkPath)
    .on('data', (chunk) => hash.update(chunk))
    .on('end', () => resolve(hash.digest('hex')))
    .on('error', reject);
});

const notesFile = arg('notes');
const releaseNotes = notesFile && existsSync(notesFile)
  ? readFileSync(notesFile, 'utf8').split('\n').map((line) => line.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 30)
  : [`Sürüm ${identity.versionName}`];

const outDir = arg('out', 'artifacts/release');
mkdirSync(outDir, { recursive: true });
const expectedVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
if (identity.versionName !== expectedVersion) {
  console.error(`APK versionName ${identity.versionName} does not match package.json ${expectedVersion}.`);
  process.exit(1);
}
const floor = arg('min-supported-version-code');

let manifest;
try {
  manifest = buildUpdateManifest({
    badging,
    sha256,
    signingCertSha256,
    sizeBytes: statSync(apkPath).size,
    publishedAt: new Date().toISOString(),
    releaseNotes,
    channel: arg('channel'),
    minimumSupportedVersionCode: floor === undefined ? undefined : Number(floor),
  }, {
    contract,
    debugCertSha256,
    warn: (message) => console.warn(`WARNING: ${message}`),
  });
} catch (error) {
  console.error(`Release manifest rejected: ${error.message}`);
  process.exit(1);
}

// The client only recognises BEUN-Academy-vX.Y.Z.apk as the update asset, so the published object
// name must be derived from the version rather than being a fixed file name.
copyFileSync(apkPath, path.join(outDir, manifest.apkFileName));
writeFileSync(path.join(outDir, 'update-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), `${sha256} *${manifest.apkFileName}\n`);
console.log(`Manifest written: ${path.join(outDir, 'update-manifest.json')}`);
console.log(`APK ${manifest.sizeBytes} bytes, SHA-256 ${sha256}, signer ${manifest.signingCertSha256}, ABIs ${manifest.supportedAbis.join(',')}`);
