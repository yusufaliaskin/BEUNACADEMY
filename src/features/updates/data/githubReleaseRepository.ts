import { isTrustedGithubDownloadUrl, parseReleaseManifest, type ReleaseManifest } from '../domain/releaseManifest';
import { isInAppApkUpdateSupported } from '@/config/distribution';

export const UPDATE_REPOSITORY = { owner: 'yusufaliaskin', repo: 'BEUNACADEMY' } as const;
const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY.owner}/${UPDATE_REPOSITORY.repo}/releases/latest`;

export interface ReleaseAsset {
  readonly name: string;
  readonly downloadUrl: string;
  readonly size: number;
}

export interface UpdateCandidate {
  readonly manifest: ReleaseManifest;
  readonly apkUrl: string;
  readonly releaseTag: string;
  readonly releaseUrl: string;
}

export type ReleaseCheckResult =
  | { readonly kind: 'no-release' }
  | { readonly kind: 'update'; readonly candidate: UpdateCandidate }
  | { readonly kind: 'error'; readonly message: string; readonly retryable: boolean };

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name?: string; browser_download_url?: string; size?: number }[];
}

export async function fetchLatestStableRelease(signal?: AbortSignal): Promise<ReleaseCheckResult> {
  if (!isInAppApkUpdateSupported()) {
    return { kind: 'error', message: 'Güncellemeler bu sürümde mağaza üzerinden yönetilir.', retryable: false };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const abortSignal = controller.signal;
  try {
    const response = await fetch(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BEUN-Academy-App' },
      signal: abortSignal,
    });
    if (response.status === 404) return { kind: 'no-release' };
    if (response.status === 403 || response.status === 429) {
      return { kind: 'error', message: 'GitHub rate limitine ulaşıldı. Daha sonra tekrar deneyin.', retryable: true };
    }
    if (!response.ok) {
      return { kind: 'error', message: `Güncelleme sunucusu yanıt vermedi (${response.status}).`, retryable: true };
    }
    const release = (await response.json()) as GitHubReleaseResponse;
    if (!release || release.draft || release.prerelease) return { kind: 'no-release' };
    const assets = release.assets ?? [];
    const manifestAsset = assets.find((asset) => asset.name === 'update-manifest.json');
    const apkAsset = assets.find((asset) => typeof asset.name === 'string' && /^BEUN-Academy-v\d+\.\d+\.\d+\.apk$/.test(asset.name));
    if (!manifestAsset?.browser_download_url || !apkAsset?.browser_download_url) {
      return { kind: 'error', message: 'Sürüm dosyaları eksik (manifest veya APK).', retryable: false };
    }
    if (!isTrustedGithubDownloadUrl(manifestAsset.browser_download_url) || !isTrustedGithubDownloadUrl(apkAsset.browser_download_url)) {
      return { kind: 'error', message: 'Güncelleme adresi doğrulanamadı.', retryable: false };
    }
    const manifestResponse = await fetch(manifestAsset.browser_download_url, { signal: abortSignal });
    if (!manifestResponse.ok) {
      return { kind: 'error', message: 'Güncelleme manifesti indirilemedi.', retryable: true };
    }
    let manifest: ReleaseManifest;
    try {
      manifest = parseReleaseManifest(await manifestResponse.json());
    } catch {
      return { kind: 'error', message: 'Güncelleme manifesti geçersiz.', retryable: false };
    }
    if (manifest.apkFileName !== apkAsset.name) {
      return { kind: 'error', message: 'Manifest ile APK dosyası uyuşmuyor.', retryable: false };
    }
    if (apkAsset.size && Math.abs(apkAsset.size - manifest.sizeBytes) > 0) {
      return { kind: 'error', message: 'APK boyutu manifest ile uyuşmuyor.', retryable: false };
    }
    return {
      kind: 'update',
      candidate: {
        manifest,
        apkUrl: apkAsset.browser_download_url,
        releaseTag: release.tag_name ?? '',
        releaseUrl: release.html_url ?? '',
      },
    };
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    return {
      kind: 'error',
      message: aborted ? 'Güncelleme kontrolü zaman aşımına uğradı.' : 'Güncelleme sunucusuna ulaşılamadı.',
      retryable: true,
    };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}
