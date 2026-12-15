import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { getContentUriAsync } from 'expo-file-system/legacy';
import type { UpdateCandidate } from '../data/githubReleaseRepository';
import { isInAppApkUpdateSupported } from '@/config/distribution';
import { verifyApkFileBeforeInstall } from '../../../../modules/beun-apk-inspector/src';
import { ApkUpdateError, classifyApkUpdateError } from '../domain/updateErrors';

export interface DownloadController {
  readonly promise: Promise<{ fileUri: string }>;
  cancel(): Promise<void>;
}

export interface DownloadPolicy {
  /** How long the download may go without a single progress byte before it is abandoned. */
  readonly timeoutMs: number;
  /** Extra attempts after the first one fails. */
  readonly retries: number;
  readonly retryDelayMs: number;
}

const DEFAULT_POLICY: DownloadPolicy = { timeoutMs: 30_000, retries: 1, retryDelayMs: 2_000 };
/** Integrity failures are never retried: a corrupt or unverifiable APK is a hard stop. */
const RETRYABLE = new Set(['DOWNLOAD_FAILED', 'DOWNLOAD_TIMEOUT', 'NETWORK']);
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function classifyDownloadFailure(error: unknown) {
  const code = classifyApkUpdateError(error, 'DOWNLOAD_FAILED');
  return code === 'INSTALL_FAILED' || code === 'INSTALL_PERMISSION_REQUIRED' || code === 'NETWORK' ? 'DOWNLOAD_FAILED' : code;
}

export function startApkDownload(
  candidate: UpdateCandidate,
  onProgress: (received: number, total: number) => void,
  policy: Partial<DownloadPolicy> = {},
): DownloadController {
  if (!isInAppApkUpdateSupported()) throw new ApkUpdateError('APK_UPDATE_UNAVAILABLE');
  const { timeoutMs, retries, retryDelayMs } = { ...DEFAULT_POLICY, ...policy };
  const directory = new Directory(Paths.cache, 'updates');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, candidate.manifest.apkFileName);

  let cancelled = false;
  let active: { pause: () => Promise<unknown>; reject: (error: Error) => void } | null = null;

  const runAttempt = () => new Promise<{ fileUri: string }>((resolve, reject) => {
    if (cancelled) { reject(new ApkUpdateError('DOWNLOAD_CANCELLED')); return; }
    if (file.exists) {
      try { file.delete(); } catch { /* a leftover partial file is replaced below */ }
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastBytes = -1;
    const stopWatchdog = () => { if (timer !== undefined) clearTimeout(timer); };
    const task = File.createDownloadTask(candidate.apkUrl, file, {
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (timer !== undefined && bytesWritten !== lastBytes) {
          lastBytes = bytesWritten;
          clearTimeout(timer);
          timer = setTimeout(stall, timeoutMs);
        }
        onProgress(bytesWritten, totalBytes);
      },
    });
    const settle = (settleDown: () => void) => { stopWatchdog(); active = null; settleDown(); };
    function stall() {
      void Promise.resolve(task.pauseAsync()).catch(() => undefined);
      settle(() => reject(new ApkUpdateError('DOWNLOAD_TIMEOUT')));
    }
    active = { pause: () => Promise.resolve(task.pauseAsync()), reject: (error) => settle(() => reject(error)) };
    timer = setTimeout(stall, timeoutMs);
    task.downloadAsync()
      .then(async (downloaded) => {
        if (!downloaded) { settle(() => reject(new ApkUpdateError('DOWNLOAD_CANCELLED'))); return; }
        let verified = false;
        try {
          verified = await verifyApkFileBeforeInstall(
            downloaded.uri, candidate.manifest.sha256, candidate.manifest.sizeBytes);
        } catch (error) {
          settle(() => reject(new ApkUpdateError(classifyApkUpdateError(error, 'APK_INTEGRITY_UNAVAILABLE'))));
          return;
        }
        if (!verified) {
          try { downloaded.delete(); } catch { /* best effort */ }
          settle(() => reject(new ApkUpdateError('CHECKSUM_MISMATCH')));
          return;
        }
        settle(() => resolve({ fileUri: downloaded.uri }));
      })
      .catch((error: unknown) => settle(() => reject(new ApkUpdateError(classifyDownloadFailure(error)))));
  });

  const promise = (async () => {
    let lastError = new ApkUpdateError('DOWNLOAD_FAILED');
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (cancelled) throw new ApkUpdateError('DOWNLOAD_CANCELLED');
      try {
        return await runAttempt();
      } catch (error) {
        const code = classifyApkUpdateError(error, 'DOWNLOAD_FAILED');
        lastError = new ApkUpdateError(code);
        if (!RETRYABLE.has(code) || attempt === retries) throw lastError;
        await delay(retryDelayMs);
      }
    }
    throw lastError;
  })();

  return {
    promise,
    cancel: async () => {
      cancelled = true;
      const current = active;
      if (current) {
        await current.pause().catch(() => undefined);
        current.reject(new ApkUpdateError('DOWNLOAD_CANCELLED'));
      }
      try {
        if (file.exists) file.delete();
      } catch {
        // Partial files are best-effort cleanup.
      }
    },
  };
}

export async function openApkInstaller(fileUri: string): Promise<void> {
  if (!isInAppApkUpdateSupported()) throw new ApkUpdateError('APK_UPDATE_UNAVAILABLE');
  if (Platform.OS !== 'android') {
    throw new ApkUpdateError('UNSUPPORTED_PLATFORM');
  }
  try {
    const contentUri = await getContentUriAsync(fileUri);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      type: 'application/vnd.android.package-archive',
      flags: 1,
    });
  } catch (error) {
    // Only genuine permission signals may surface as INSTALL_PERMISSION_REQUIRED.
    throw new ApkUpdateError(classifyApkUpdateError(error, 'INSTALL_FAILED'));
  }
}

export async function cleanupDownloadedApk(fileName: string): Promise<void> {
  try {
    const file = new File(Paths.cache, 'updates', fileName);
    if (file.exists) file.delete();
  } catch {
    // Cache cleanup must never break the app.
  }
}
