import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..', '..');
const workflow = readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8');
const contract = JSON.parse(readFileSync(path.join(root, 'scripts', 'android', 'native-abi-contract.json'), 'utf8')) as {
  packaging: string; abis: string[];
};

describe('release workflow contract (V19-47 / V19-48)', () => {
  test('the universal 4-ABI contract governs the build; no hardcoded single-ABI override', () => {
    expect(contract.packaging).toBe('universal');
    expect([...contract.abis].sort()).toEqual(['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']);
    expect(workflow).not.toMatch(/-PreactNativeArchitectures/);
    expect(workflow).toMatch(/\.\/gradlew assembleRelease --no-daemon\s*$/m);
  });

  test('uploaded and verified asset is the versioned apkFileName from the generated manifest', () => {
    expect(workflow).not.toMatch(/artifacts\/release\/BEUN-Academy\.apk/);
    expect(workflow).toMatch(/\.apkFileName/);
    // Version isolation (F-2): every asset path is rooted in the per-version output directory, never
    // the shared artifacts/release root that holds the archived published provenance.
    expect(workflow).toMatch(/RELEASE_OUT=artifacts\/release\/v\$VERSION/);
    const uses = workflow.match(/\$RELEASE_OUT\/\$APK_NAME/g) ?? [];
    // apksigner verify + verify-apk/assert-release-artifact + the publish and draft `gh release create` calls.
    expect(uses.length).toBeGreaterThanOrEqual(3);
  });

  test('the APK name is exported before the publish step runs', () => {
    expect(workflow.indexOf('GITHUB_ENV')).toBeGreaterThan(-1);
    expect(workflow.indexOf('APK_NAME=')).toBeLessThan(workflow.indexOf('gh release create'));
  });

  test('release workflow requires, propagates and enforces the approved release certificate fingerprint', () => {
    expect(workflow).toMatch(/secrets\.BEUN_RELEASE_CERT_SHA256/);
    // The pin is bound through env: into every step that enforces it (never interpolated into script text).
    const pinBindings =
      workflow.match(/BEUN_RELEASE_CERT_SHA256:\s*\$\{\{\s*secrets\.BEUN_RELEASE_CERT_SHA256\s*\}\}/g) ?? [];
    expect(pinBindings.length).toBeGreaterThanOrEqual(3);
    // Pre-build gate: the keystore certificate must equal the approved pin before Gradle runs.
    expect(workflow).toMatch(/keytool -list -v -keystore "\$BEUN_RELEASE_STORE_FILE"/);
    expect(workflow).toMatch(/\[ "\$actual" = "\$approved" \]/);
    expect(workflow).toMatch(/Keystore certificate does not match the approved pin/);
    expect(workflow).toMatch(/APK signer does not match the approved release certificate/);
  });
});
