import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..', '..');
const buildQaScript = readFileSync(path.join(root, 'scripts', 'android', 'build-internal-qa.ps1'), 'utf8');
const verifyApkScript = readFileSync(path.join(root, 'scripts', 'release', 'verify-apk.cjs'), 'utf8');
const generateManifestScript = readFileSync(path.join(root, 'scripts', 'release', 'generate-update-manifest.mjs'), 'utf8');

describe('APK artifact safety separation (HARDEN-BACKEND-1)', () => {
  test('build-internal-qa.ps1 passes --verify-only to verify-apk.cjs so QA builds never touch artifacts/release', () => {
    expect(buildQaScript).toMatch(/verify-apk\.cjs.*--verify-only/);
  });

  test('verify-apk.cjs supports --verify-only and refuses to write debug/QA APKs into artifacts/release', () => {
    expect(verifyApkScript).toMatch(/--verify-only/);
    expect(verifyApkScript).toMatch(/REFUSE_DEBUG_QA_TO_RELEASE_DIR/);
    expect(verifyApkScript).toMatch(/!signingClass\.productionSigningVerified/);
  });

  test('build-internal-qa.ps1 refuses a QA output directory that resolves into artifacts/release', () => {
    expect(buildQaScript).toMatch(/REFUSE_QA_TO_RELEASE_DIR/);
    expect(buildQaScript).toMatch(/artifacts\\release/);
    expect(buildQaScript).toMatch(/OrdinalIgnoreCase/);
  });

  test('verify-apk.cjs compares the release destination case-insensitively on Windows', () => {
    expect(verifyApkScript).toMatch(/process\.platform === 'win32' \? left\.toLowerCase\(\) === right\.toLowerCase\(\)/);
    expect(verifyApkScript).toMatch(/samePath\(releaseDir, defaultReleaseDir\)/);
  });

  test('generate-update-manifest.mjs fails closed for stable releases when the debug signer is unknown', () => {
    expect(generateManifestScript).toMatch(/!debugCertSha256 && requestedChannel === 'stable'/);
    expect(generateManifestScript).toMatch(/debug-signer guard cannot run/);
  });
});
