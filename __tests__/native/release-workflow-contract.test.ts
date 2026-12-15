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
    expect(workflow).toMatch(/\.\/gradlew assembleRelease\s*$/m);
  });

  test('uploaded and verified asset is the versioned apkFileName from the generated manifest', () => {
    expect(workflow).not.toMatch(/artifacts\/release\/BEUN-Academy\.apk/);
    expect(workflow).toMatch(/\.apkFileName/);
    const uses = workflow.match(/artifacts\/release\/\$APK_NAME/g) ?? [];
    // apksigner verify + the publish and draft `gh release create` calls.
    expect(uses.length).toBeGreaterThanOrEqual(3);
  });

  test('the APK name is exported before the publish step runs', () => {
    expect(workflow.indexOf('GITHUB_ENV')).toBeGreaterThan(-1);
    expect(workflow.indexOf('APK_NAME=')).toBeLessThan(workflow.indexOf('gh release create'));
  });

  test('release workflow requires, propagates and enforces the approved release certificate fingerprint', () => {
    expect(workflow).toMatch(/secrets\.BEUN_RELEASE_CERT_SHA256/);
    expect(workflow).toMatch(/echo "BEUN_RELEASE_CERT_SHA256=.*>> "\$GITHUB_ENV"/);
    expect(workflow).toMatch(/APK signer does not match the approved release certificate/);
  });
});
