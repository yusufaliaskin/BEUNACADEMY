import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const apkPath = arg('apk');
if (!apkPath || !existsSync(apkPath)) {
  console.error('Usage: node scripts/release/generate-update-manifest.mjs --apk <app-release.apk> [--notes <file>] [--out <dir>]');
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
const signerCerts = execFileSync(apksigner, ['verify', '--print-certs', apkPath], { encoding: 'utf8', shell: true });
const signingCertSha256 = signerCerts.match(/certificate SHA-256 digest:\s*([a-f0-9]{64})/i)?.[1]?.toLowerCase();
if (!signingCertSha256) {
  console.error('Could not read the APK signing certificate SHA-256 digest; refusing to emit a release manifest.');
  process.exit(1);
}

const badging = execFileSync(aapt, ['dump', 'badging', apkPath], { encoding: 'utf8' });
const pick = (pattern) => badging.match(pattern)?.[1] ?? null;
const packageName = pick(/package: name='([^']+)'/);
const versionCode = Number(pick(/versionCode='(\d+)'/));
const versionName = pick(/versionName='([^']+)'/);
const minSdk = Number(pick(/minSdkVersion:'(\d+)'/));
const abis = [...badging.matchAll(/native-code: '([^']+)'/g)].flatMap((match) => match[1].split(' '));

if (!packageName || !versionCode || !versionName || !minSdk || abis.length === 0) {
  console.error('Could not read APK metadata.');
  process.exit(1);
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
  : [`Sürüm ${versionName}`];

const outDir = arg('out', 'artifacts/release');
mkdirSync(outDir, { recursive: true });
const expectedVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
if (versionName !== expectedVersion) {
  console.error(`APK versionName ${versionName} does not match package.json ${expectedVersion}.`);
  process.exit(1);
}
const apkFileName = 'BEUN-Academy.apk';
copyFileSync(apkPath, path.join(outDir, apkFileName));

const manifest = {
  versionName,
  versionCode,
  packageName,
  channel: packageName.endsWith('.qa') ? 'internal-test' : 'stable',
  apkFileName,
  sha256,
  signingCertSha256,
  sizeBytes: statSync(apkPath).size,
  minSdk,
  supportedAbis: abis,
  publishedAt: new Date().toISOString(),
  releaseNotes,
  releaseNotesUrl: `https://github.com/yusufaliaskin/BEUNACADEMY/releases/tag/v${versionName}`,
  apkUrl: `https://github.com/yusufaliaskin/BEUNACADEMY/releases/download/v${versionName}/${apkFileName}`,
  internalTestPackage: packageName.endsWith('.qa'),
};

writeFileSync(path.join(outDir, 'update-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), `${sha256} *${apkFileName}\n`);
console.log(`Manifest written: ${path.join(outDir, 'update-manifest.json')}`);
console.log(`APK ${manifest.sizeBytes} bytes, SHA-256 ${sha256}, signer ${signingCertSha256}`);
