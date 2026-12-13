import { parseReleaseManifest } from '@/features/updates/domain/releaseManifest';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildUpdateManifest, deriveApkFileName, parseBadging } = require(
  '../../scripts/release/update-manifest-build.cjs',
);

const DEBUG_CERT = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
const RELEASE_CERT = '9b3f0a2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8';

const badgingFor = (abis: string[]) => [
  "package: name='dev.beun.academy' versionCode='10' versionName='0.1.3' platformBuildVersionName='16'",
  "sdkVersion:'24'",
  "targetSdkVersion:'36'",
  `native-code: ${abis.map((abi) => `'${abi}'`).join(' ')} `,
].join('\n');

const FOUR = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];
const CONTRACT = { abis: FOUR };

const base = (abis: string[] = FOUR, packageName = 'dev.beun.academy') => ({
  badging: badgingFor(abis).replace('dev.beun.academy', packageName),
  sha256: 'a'.repeat(64),
  signingCertSha256: RELEASE_CERT,
  sizeBytes: 39_401_812,
  publishedAt: '2026-12-13T10:00:00.000Z',
  releaseNotes: ['Fix'],
});

describe('published release apk asset name satisfies the client contract', () => {
  it('is versioned, never a bare BEUN-Academy.apk', () => {
    expect(deriveApkFileName('0.1.3')).toBe('BEUN-Academy-v0.1.3.apk');
  });

  it('refuses a version name the client regex cannot match', () => {
    expect(() => deriveApkFileName('0.1')).toThrow(/versionName/);
    expect(() => deriveApkFileName('v0.1.3')).toThrow(/versionName/);
  });
});

describe('aapt badging parsing', () => {
  it('reads identity, sdk levels and the native ABI list', () => {
    expect(parseBadging(badgingFor(FOUR))).toEqual({
      packageName: 'dev.beun.academy',
      versionCode: 10,
      versionName: '0.1.3',
      minSdk: 24,
      targetSdk: 36,
      abis: FOUR,
    });
  });

  it('deduplicates repeated native-code lines', () => {
    const doubled = `${badgingFor(FOUR)}\n${badgingFor(FOUR)}`;
    expect(parseBadging(doubled).abis).toEqual(FOUR);
  });

  it('returns nulls for unreadable metadata', () => {
    expect(parseBadging('nonsense')).toMatchObject({ packageName: null, versionCode: null });
  });

  it('parses real build-tools r37 output (minSdkVersion spelling, CRLF, long package line)', () => {
    const real = [
      "package: name='dev.beun.academy.qa' versionCode='8' versionName='0.1.2' platformBuildVersionName='17'"
        + " platformBuildVersionCode='37' compileSdkVersion='37' compileSdkVersionCodename='17'",
      "minSdkVersion:'24'",
      "targetSdkVersion:'36'",
      "uses-permission: name='android.permission.INTERNET'",
      "application-label:'BEUN Academy'",
      "native-code: 'arm64-v8a'",
    ].join('\r\n') + '\r\n';
    expect(parseBadging(real)).toEqual({
      packageName: 'dev.beun.academy.qa',
      versionCode: 8,
      versionName: '0.1.2',
      minSdk: 24,
      targetSdk: 36,
      abis: ['arm64-v8a'],
    });
  });
});

describe('update manifest publication builder', () => {
  it('emits a manifest the shipped client parser accepts', () => {
    const manifest = buildUpdateManifest(base(), { contract: CONTRACT });
    expect(() => parseReleaseManifest(manifest)).not.toThrow();
    expect(manifest.apkFileName).toBe('BEUN-Academy-v0.1.3.apk');
    expect(manifest.targetSdk).toBe(36);
    expect(manifest.supportedAbis).toEqual(FOUR);
    expect(manifest.apkUrl.endsWith('/BEUN-Academy-v0.1.3.apk')).toBe(true);
    expect(manifest.signingCertSha256).toBe(RELEASE_CERT);
  });

  it('carries the mandatory-update floor through to the client', () => {
    const manifest = buildUpdateManifest({ ...base(), minimumSupportedVersionCode: 8 }, { contract: CONTRACT });
    expect(parseReleaseManifest(manifest).minimumSupportedVersionCode).toBe(8);
  });

  it('rejects a floor above the published version code', () => {
    expect(() => buildUpdateManifest({ ...base(), minimumSupportedVersionCode: 11 }, { contract: CONTRACT }))
      .toThrow(/minimumSupportedVersionCode/);
  });

  it('publishes internal-test packages with their own channel and still parses', () => {
    const manifest = buildUpdateManifest({ ...base(FOUR, 'dev.beun.academy.qa'), signingCertSha256: DEBUG_CERT }, {
      contract: CONTRACT, debugCertSha256: DEBUG_CERT,
    });
    expect(manifest.channel).toBe('internal-test');
    expect(manifest.internalTestPackage).toBe(true);
    expect(() => parseReleaseManifest(manifest)).not.toThrow();
  });

  it('fails closed when a stable release is signed with the debug certificate', () => {
    expect(() => buildUpdateManifest({ ...base(), signingCertSha256: DEBUG_CERT },
      { contract: CONTRACT, debugCertSha256: DEBUG_CERT })).toThrow(/debug certificate/i);
  });

  it('accepts a colon-formatted fingerprint and demotes nothing: stable stays rejected', () => {
    const colon = DEBUG_CERT.replace(/([a-f0-9]{2})(?=[a-f0-9])/g, '$1:').toUpperCase();
    expect(() => buildUpdateManifest({ ...base(), signingCertSha256: colon },
      { contract: CONTRACT, debugCertSha256: colon })).toThrow(/debug certificate/i);
    expect(() => buildUpdateManifest({ ...base(), signingCertSha256: colon, channel: 'internal-test' },
      { contract: CONTRACT, debugCertSha256: colon })).not.toThrow();
  });

  it('rejects an archive whose ABIs do not match the canonical contract', () => {
    expect(() => buildUpdateManifest(base(['arm64-v8a']), { contract: CONTRACT })).toThrow(/armeabi-v7a/);
    expect(() => buildUpdateManifest(base([...FOUR, 'mips']), { contract: CONTRACT })).toThrow(/mips/);
  });

  it('surfaces rather than hides a narrow QA archive, and keeps its real ABI list', () => {
    const warnings: string[] = [];
    const manifest = buildUpdateManifest({ ...base(['arm64-v8a']), channel: 'internal-test' }, {
      contract: CONTRACT, warn: (message: string) => warnings.push(message),
    });
    expect(manifest.supportedAbis).toEqual(['arm64-v8a']);
    expect(warnings.join(' ')).toMatch(/missing contract ABI: armeabi-v7a, x86, x86_64/);
  });

  it('refuses unreadable metadata instead of emitting a partial manifest', () => {
    expect(() => buildUpdateManifest(base([]), { contract: CONTRACT })).toThrow(/metadata/i);
    expect(() => buildUpdateManifest({ ...base(), badging: badgingFor(FOUR).replace('targetSdk', 'bogus') },
      { contract: CONTRACT })).toThrow(/metadata/i);
  });
});
