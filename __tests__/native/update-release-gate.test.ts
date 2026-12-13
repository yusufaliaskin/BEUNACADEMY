import { parseReleaseManifest, evaluateUpdateGate, isSigningCertificateTrusted,
  type ReleaseManifest } from '@/features/updates/domain/releaseManifest';

const baseManifest = {
  versionName: '0.1.3',
  versionCode: 10,
  packageName: 'dev.beun.academy',
  channel: 'stable',
  apkFileName: 'BEUN-Academy-v0.1.3.apk',
  sha256: 'a'.repeat(64),
  sizeBytes: 39_401_812,
  minSdk: 24,
  supportedAbis: ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'],
  publishedAt: '2026-12-13T10:00:00.000Z',
  releaseNotes: ['Fix'],
};

describe('release manifest carries the full update contract', () => {
  it('accepts a legacy manifest without the new optional fields', () => {
    const parsed = parseReleaseManifest(baseManifest);
    expect(parsed.minimumSupportedVersionCode).toBeUndefined();
    expect(parsed.targetSdk).toBeUndefined();
  });

  it('carries minimumSupportedVersionCode, targetSdk and the signing certificate', () => {
    const parsed = parseReleaseManifest({
      ...baseManifest,
      minimumSupportedVersionCode: 8,
      targetSdk: 36,
      signingCertSha256: 'b'.repeat(64),
    });
    expect(parsed.minimumSupportedVersionCode).toBe(8);
    expect(parsed.targetSdk).toBe(36);
    expect(parsed.signingCertSha256).toBe('b'.repeat(64));
  });

  it('rejects non-integer or non-positive gating values', () => {
    expect(() => parseReleaseManifest({ ...baseManifest, minimumSupportedVersionCode: 0 })).toThrow();
    expect(() => parseReleaseManifest({ ...baseManifest, minimumSupportedVersionCode: '8' })).toThrow();
    expect(() => parseReleaseManifest({ ...baseManifest, targetSdk: 1.5 })).toThrow();
    expect(() => parseReleaseManifest({ ...baseManifest, signingCertSha256: 'nope' })).toThrow();
  });

  it('rejects a minimum above the published version (uninstallable contract)', () => {
    expect(() => parseReleaseManifest({ ...baseManifest, minimumSupportedVersionCode: 11 })).toThrow();
  });

  it('accepts the informational keys the publisher emits and still rejects unknown keys', () => {
    const published = parseReleaseManifest({
      ...baseManifest,
      releaseNotesUrl: 'https://github.com/yusufaliaskin/BEUNACADEMY/releases/tag/v0.1.3',
      internalTestPackage: false,
    });
    expect(published.internalTestPackage).toBe(false);
    expect(() => parseReleaseManifest({ ...baseManifest, apkUrlOverride: 'x' })).toThrow();
  });

  it('parses an internal-test channel but never lets it satisfy a stable install', () => {
    const qa = parseReleaseManifest({ ...baseManifest, channel: 'internal-test' });
    expect(qa.channel).toBe('internal-test');
    expect(() => parseReleaseManifest({ ...baseManifest, channel: 'beta' })).toThrow();
  });
});

describe('update gate', () => {
  const manifest = { ...baseManifest, minimumSupportedVersionCode: 8 } as ReleaseManifest;

  it('offers an update only for a strictly newer version code', () => {
    expect(evaluateUpdateGate(manifest, 10)).toEqual({ updateAvailable: false, mandatory: false });
    expect(evaluateUpdateGate(manifest, 9)).toEqual({ updateAvailable: true, mandatory: false });
  });

  it('marks the update mandatory when the installed build is below the floor', () => {
    expect(evaluateUpdateGate(manifest, 7)).toEqual({ updateAvailable: true, mandatory: true });
    expect(evaluateUpdateGate(manifest, 8)).toEqual({ updateAvailable: true, mandatory: false });
  });

  it('never treats a missing floor as mandatory', () => {
    expect(evaluateUpdateGate({ ...baseManifest } as ReleaseManifest, 1)).toEqual(
      { updateAvailable: true, mandatory: false },
    );
  });
});

describe('signing certificate cross-check', () => {
  const cert = 'b'.repeat(64);

  it('is permissive only when the manifest declares no certificate', () => {
    expect(isSigningCertificateTrusted({ ...baseManifest } as ReleaseManifest, [cert])).toBe(true);
  });

  it('accepts the certificate when the APK reports it', () => {
    expect(isSigningCertificateTrusted({ ...baseManifest, signingCertSha256: cert } as ReleaseManifest,
      ['c'.repeat(64), cert])).toBe(true);
  });

  it('rejects a rotated or absent certificate set', () => {
    expect(isSigningCertificateTrusted({ ...baseManifest, signingCertSha256: cert } as ReleaseManifest,
      ['c'.repeat(64)])).toBe(false);
    expect(isSigningCertificateTrusted({ ...baseManifest, signingCertSha256: cert } as ReleaseManifest,
      [])).toBe(false);
  });
});

type DownloadOptions = { onProgress?: (info: { bytesWritten: number; totalBytes: number }) => void };
const mockTask: { downloadAsync: jest.Mock; pauseAsync: jest.Mock; options?: DownloadOptions } = {
  downloadAsync: jest.fn(),
  pauseAsync: jest.fn(),
};
const mockVerify = jest.fn();

jest.mock('@/config/distribution', () => ({ isInAppApkUpdateSupported: () => true }));
jest.mock('../../modules/beun-apk-inspector/src', () => ({
  verifyApkFileBeforeInstall: (...args: unknown[]) => mockVerify(...args),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  Directory: class { exists = true; create() {} },
  File: class {
    static createDownloadTask(_url: string, _file: unknown, options?: DownloadOptions) {
      mockTask.options = options;
      return mockTask;
    }
    exists = false;
    delete() {}
  },
}));
jest.mock('expo-file-system/legacy', () => ({ getContentUriAsync: jest.fn() }));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startApkDownload } = require('@/features/updates/services/apkUpdateService');

const candidate = {
  apkUrl: 'https://github.example/app.apk',
  manifest: { apkFileName: 'BEUN-Academy-v0.1.3.apk', sha256: 'a'.repeat(64), sizeBytes: 10 },
};

const progress = (received: number, total: number) =>
  mockTask.options?.onProgress?.({ bytesWritten: received, totalBytes: total });

describe('download timeout and retry', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockTask.downloadAsync.mockReset();
    mockTask.pauseAsync.mockReset();
    mockTask.options = undefined;
    mockVerify.mockReset();
  });

  afterEach(() => jest.useRealTimers());

  it('rejects a stalled download instead of hanging forever', async () => {
    mockTask.downloadAsync.mockReturnValue(new Promise(() => {}));
    const controller = startApkDownload(candidate, () => {}, { timeoutMs: 5000, retries: 0 });
    const assertion = expect(controller.promise).rejects.toThrow('DOWNLOAD_TIMEOUT');
    await jest.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(mockTask.pauseAsync).toHaveBeenCalledTimes(1);
  });

  it('does not time out while bytes keep arriving', async () => {
    let resolveDownload: (value: { uri: string }) => void = () => undefined;
    mockTask.downloadAsync.mockReturnValue(new Promise((resolve) => { resolveDownload = resolve; }));
    mockVerify.mockResolvedValue(true);
    const seen: number[] = [];
    const controller = startApkDownload(candidate, (received: number) => seen.push(received),
      { timeoutMs: 5000, retries: 0 });
    for (let tick = 0; tick < 4; tick += 1) {
      await jest.advanceTimersByTimeAsync(4000);
      progress((tick + 1) * 2, 10);
    }
    resolveDownload({ uri: 'file:///done.apk' });
    await expect(controller.promise).resolves.toEqual({ fileUri: 'file:///done.apk' });
    expect(seen).toEqual([2, 4, 6, 8]);
    expect(mockTask.pauseAsync).not.toHaveBeenCalled();
  });

  it('retries a transient failure and fails closed once retries are exhausted', async () => {
    mockVerify.mockResolvedValue(true);
    mockTask.downloadAsync
      .mockRejectedValueOnce(new Error('NETWORK'))
      .mockResolvedValueOnce({ uri: 'file:///retry.apk' });
    const controller = startApkDownload(candidate, () => {}, { timeoutMs: 5000, retries: 1 });
    const recovered = expect(controller.promise).resolves.toEqual({ fileUri: 'file:///retry.apk' });
    await jest.advanceTimersByTimeAsync(10_000);
    await recovered;
    expect(mockTask.downloadAsync).toHaveBeenCalledTimes(2);

    mockTask.downloadAsync.mockRejectedValue(new Error('NETWORK'));
    const failing = startApkDownload(candidate, () => {}, { timeoutMs: 5000, retries: 1 });
    const exhausted = expect(failing.promise).rejects.toThrow('DOWNLOAD_FAILED');
    await jest.advanceTimersByTimeAsync(30_000);
    await exhausted;
    expect(mockTask.downloadAsync).toHaveBeenCalledTimes(4);
  });

  it('defaults to a bounded timeout and one retry when the caller passes no policy', async () => {
    mockTask.downloadAsync.mockReturnValue(new Promise(() => {}));
    const controller = startApkDownload(candidate, () => {});
    const assertion = expect(controller.promise).rejects.toThrow('DOWNLOAD_TIMEOUT');
    await jest.advanceTimersByTimeAsync(90_000);
    await assertion;
    expect(mockTask.downloadAsync).toHaveBeenCalledTimes(2);
  });
});
