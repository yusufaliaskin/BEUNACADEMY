import { isNewerVersionCode, isSemver, normalizeReleaseTag, parseVersionCode } from '@/features/updates/domain/version';
import { isTrustedGithubDownloadUrl, parseReleaseManifest, ReleaseManifestSchema } from '@/features/updates/domain/releaseManifest';
import { fetchLatestStableRelease, UPDATE_REPOSITORY } from '@/features/updates/data/githubReleaseRepository';

const validManifest = {
  versionName: '1.1.0',
  versionCode: 3,
  packageName: 'dev.beun.academy',
  channel: 'stable',
  apkFileName: 'BEUN-Academy-v1.1.0.apk',
  sha256: 'a'.repeat(64),
  sizeBytes: 37_000_000,
  minSdk: 24,
  supportedAbis: ['arm64-v8a'],
  publishedAt: '2026-12-04T10:00:00.000Z',
  releaseNotes: ['Yeni özellikler'],
};

describe('version helpers', () => {
  it('compares by monotonic versionCode only', () => {
    expect(isNewerVersionCode(3, 1)).toBe(true);
    expect(isNewerVersionCode(1, 3)).toBe(false);
    expect(isNewerVersionCode(1, 1)).toBe(false);
    expect(parseVersionCode('12')).toBe(12);
    expect(parseVersionCode('abc')).toBeNull();
  });

  it('validates semver names and release tags', () => {
    expect(isSemver('1.0.0')).toBe(true);
    expect(isSemver('1.2.3-beta.1')).toBe(true);
    expect(isSemver('1.0')).toBe(false);
    expect(normalizeReleaseTag('v1.1.0')).toBe('1.1.0');
  });
});

describe('release manifest', () => {
  it('accepts a strict stable manifest', () => {
    expect(parseReleaseManifest(validManifest)).toMatchObject({ versionCode: 3, channel: 'stable' });
  });

  it('rejects prerelease channels, bad hashes and foreign apk names', () => {
    expect(ReleaseManifestSchema.safeParse({ ...validManifest, channel: 'beta' }).success).toBe(false);
    expect(ReleaseManifestSchema.safeParse({ ...validManifest, sha256: 'xyz' }).success).toBe(false);
    expect(ReleaseManifestSchema.safeParse({ ...validManifest, apkFileName: 'app.apk' }).success).toBe(false);
  });

  it('accepts an optional signing certificate fingerprint and rejects malformed values', () => {
    const signer = 'b'.repeat(64);
    expect(parseReleaseManifest({ ...validManifest, signingCertSha256: signer }).signingCertSha256).toBe(signer);
    expect(ReleaseManifestSchema.safeParse({ ...validManifest, signingCertSha256: 'not-a-hash' }).success).toBe(false);
  });

  it('only trusts https github release download urls', () => {
    const base = `https://github.com/${UPDATE_REPOSITORY.owner}/${UPDATE_REPOSITORY.repo}/releases/download/v1.1.0/update-manifest.json`;
    expect(isTrustedGithubDownloadUrl(base)).toBe(true);
    expect(isTrustedGithubDownloadUrl(base.replace('https://', 'http://'))).toBe(false);
    expect(isTrustedGithubDownloadUrl('https://evil.example/releases/download/x')).toBe(false);
  });
});

describe('github release check', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('keeps the request timeout when the caller also supplies a cancellation signal', async () => {
    jest.useFakeTimers();
    const external = new AbortController();
    let requestSignal: AbortSignal | undefined;
    global.fetch = jest.fn((_url, options) => new Promise((_resolve, reject) => {
      requestSignal = options?.signal as AbortSignal;
      requestSignal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as typeof fetch;
    const request = fetchLatestStableRelease(external.signal);
    jest.advanceTimersByTime(12_000);
    const abortedByTimeout = requestSignal?.aborted;
    external.abort();
    await request;
    expect(abortedByTimeout).toBe(true);
  });

  function mockFetchSequence(release: unknown, manifest: unknown) {
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/')) {
        return { ok: true, status: 200, json: async () => release } as Response;
      }
      return { ok: true, status: 200, json: async () => manifest } as Response;
    }) as unknown as typeof fetch;
  }

  it('returns a stable update candidate with trusted assets', async () => {
    mockFetchSequence(
      {
        tag_name: 'v1.1.0', html_url: 'https://github.com/r/releases/tag/v1.1.0', draft: false, prerelease: false,
        assets: [
          { name: 'update-manifest.json', browser_download_url: 'https://github.com/o/r/releases/download/v1.1.0/update-manifest.json', size: 400 },
          { name: 'BEUN-Academy-v1.1.0.apk', browser_download_url: 'https://github.com/o/r/releases/download/v1.1.0/BEUN-Academy-v1.1.0.apk', size: 37_000_000 },
        ],
      },
      validManifest,
    );
    const result = await fetchLatestStableRelease();
    expect(result.kind).toBe('update');
    if (result.kind === 'update') {
      expect(result.candidate.manifest.versionCode).toBe(3);
      expect(result.candidate.apkUrl).toContain('/releases/download/');
    }
  });

  it('ignores prerelease and missing-asset releases', async () => {
    mockFetchSequence({ tag_name: 'v1.1.0', draft: false, prerelease: true, assets: [] }, validManifest);
    expect((await fetchLatestStableRelease()).kind).toBe('no-release');

    mockFetchSequence(
      { tag_name: 'v1.1.0', draft: false, prerelease: false, assets: [{ name: 'update-manifest.json', browser_download_url: 'https://github.com/o/r/releases/download/v1.1.0/update-manifest.json' }] },
      validManifest,
    );
    const missing = await fetchLatestStableRelease();
    expect(missing.kind).toBe('error');
  });

  it('rejects a size mismatch between manifest and asset', async () => {
    mockFetchSequence(
      {
        tag_name: 'v1.1.0', draft: false, prerelease: false,
        assets: [
          { name: 'update-manifest.json', browser_download_url: 'https://github.com/o/r/releases/download/v1.1.0/update-manifest.json', size: 400 },
          { name: 'BEUN-Academy-v1.1.0.apk', browser_download_url: 'https://github.com/o/r/releases/download/v1.1.0/BEUN-Academy-v1.1.0.apk', size: 1 },
        ],
      },
      validManifest,
    );
    const result = await fetchLatestStableRelease();
    expect(result.kind).toBe('error');
  });
});
