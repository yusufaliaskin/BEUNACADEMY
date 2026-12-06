import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import * as IntentLauncher from 'expo-intent-launcher';
import { getContentUriAsync } from 'expo-file-system/legacy';
import type { UpdateCandidate } from '../data/githubReleaseRepository';
import { isInAppApkUpdateSupported } from '@/config/distribution';

export interface DownloadController {
  readonly promise: Promise<{ fileUri: string }>;
  cancel(): Promise<void>;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function startApkDownload(
  candidate: UpdateCandidate,
  onProgress: (received: number, total: number) => void,
): DownloadController {
  if (!isInAppApkUpdateSupported()) throw new Error('APK_UPDATE_UNAVAILABLE');
  const directory = new Directory(Paths.cache, 'updates');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, candidate.manifest.apkFileName);
  if (file.exists) file.delete();
  const task = File.createDownloadTask(candidate.apkUrl, file, {
    onProgress: ({ bytesWritten, totalBytes }) => onProgress(bytesWritten, totalBytes),
  });

  const promise = (async () => {
    const downloaded = await task.downloadAsync();
    if (!downloaded) {
      throw new Error('DOWNLOAD_CANCELLED');
    }
    const bytes = new Uint8Array(await downloaded.arrayBuffer());
    if (bytes.byteLength !== candidate.manifest.sizeBytes) {
      downloaded.delete();
      throw new Error('SIZE_MISMATCH');
    }
    const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes);
    if (toHex(digest).toLowerCase() !== candidate.manifest.sha256.toLowerCase()) {
      downloaded.delete();
      throw new Error('CHECKSUM_MISMATCH');
    }
    return { fileUri: downloaded.uri };
  })();

  return {
    promise,
    cancel: async () => {
      await task.pauseAsync().catch(() => undefined);
      try {
        if (file.exists) file.delete();
      } catch {
        // Partial files are best-effort cleanup.
      }
    },
  };
}

export async function openApkInstaller(fileUri: string): Promise<void> {
  if (!isInAppApkUpdateSupported()) throw new Error('APK_UPDATE_UNAVAILABLE');
  if (Platform.OS !== 'android') {
    throw new Error('INSTALL_UNSUPPORTED_PLATFORM');
  }
  const contentUri = await getContentUriAsync(fileUri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    type: 'application/vnd.android.package-archive',
    flags: 1,
  });
}

export async function cleanupDownloadedApk(fileName: string): Promise<void> {
  try {
    const file = new File(Paths.cache, 'updates', fileName);
    if (file.exists) file.delete();
  } catch {
    // Cache cleanup must never break the app.
  }
}
