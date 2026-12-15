import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..', '..');
const buildQaScript = readFileSync(path.join(root, 'scripts', 'android', 'build-internal-qa.ps1'), 'utf8');
const verifyApkScript = readFileSync(path.join(root, 'scripts', 'release', 'verify-apk.cjs'), 'utf8');

describe('APK artifact safety separation (HARDEN-BACKEND-1)', () => {
  test('build-internal-qa.ps1 passes --verify-only to verify-apk.cjs so QA builds never touch artifacts/release', () => {
    expect(buildQaScript).toMatch(/verify-apk\.cjs.*--verify-only/);
  });

  test('verify-apk.cjs supports --verify-only and refuses to write debug/QA APKs into artifacts/release', () => {
    expect(verifyApkScript).toMatch(/--verify-only/);
    expect(verifyApkScript).toMatch(/REFUSE_DEBUG_QA_TO_RELEASE_DIR/);
    expect(verifyApkScript).toMatch(/!signingClass\.productionSigningVerified/);
  });
});
