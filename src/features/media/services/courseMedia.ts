import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { accountAbortedResult, defaultAccountScopeManager, type AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import {
  isNetworkOnline,
  recordNetworkFailure,
  subscribeNetworkStatus,
} from '@/services/supabase/networkStatus';

export const COURSE_MEDIA_BUCKET = 'course-media';
export const MAX_COURSE_VIDEO_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;
const STORAGE_URI_PREFIX = `storage://${COURSE_MEDIA_BUCKET}/`;
const VIDEO_TYPES = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' } as const;
const SUPPORTED_VIDEO_TYPES: readonly string[] = Object.values(VIDEO_TYPES);

const MAX_UPLOAD_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 1000;
const NETWORK_WAIT_TIMEOUT_MS = 60_000;
const UPLOAD_CACHE_TTL_MS = 5 * 60 * 1000;

export interface PickedVideo {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number | null;
  readonly webFile?: Blob;
}

export interface UploadedVideo {
  readonly storageUri: string;
  readonly path: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
}

export interface VideoUploadHandle {
  readonly promise: Promise<Result<UploadedVideo>>;
  cancel(): void;
}

interface CachedUpload {
  readonly result: UploadedVideo;
  readonly timestamp: number;
}

const uploadCache = new Map<string, CachedUpload>();

function fail(code: 'VALIDATION' | 'NETWORK' | 'UNKNOWN', message: string): AppError {
  return new AppError({ code, messageKey: 'media.uploadFailed', safeMessage: message, causeCode: code });
}

function cancelledUpload(): Result<never> {
  return err(new AppError({
    code: 'NETWORK', messageKey: 'media.uploadCancelled', safeMessage: 'Yükleme iptal edildi.',
    retryable: false, causeCode: 'ABORT_ERR',
  }));
}

function validateVideo(mimeType: string, sizeBytes: number | null): AppError | null {
  if (!SUPPORTED_VIDEO_TYPES.includes(mimeType)) {
    return fail('VALIDATION', 'MP4, WebM veya MOV biçiminde bir video seçin.');
  }
  if (sizeBytes !== null && (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0)) {
    return fail('VALIDATION', 'Video dosyası boş veya okunamıyor.');
  }
  if (sizeBytes !== null && sizeBytes > MAX_COURSE_VIDEO_BYTES) {
    return fail('VALIDATION', 'Video 50 MB sınırını aşıyor. Daha küçük bir dosya seçin.');
  }
  return null;
}

export function isStorageMediaUri(uri: string | null | undefined): boolean {
  return typeof uri === 'string' && uri.startsWith(STORAGE_URI_PREFIX);
}

export function storageMediaPath(uri: string): string | null {
  if (!isStorageMediaUri(uri)) return null;
  return uri.slice(STORAGE_URI_PREFIX.length);
}

export function storageUriForPath(path: string): string {
  return `${STORAGE_URI_PREFIX}${path}`;
}

export async function pickCourseVideo(): Promise<Result<PickedVideo | null>> {
  try {
    const result = await DocumentPicker.getDocumentAsync({
      type: [...SUPPORTED_VIDEO_TYPES],
      copyToCacheDirectory: true,
      multiple: false,
      base64: false,
    });
    if (result.canceled || result.assets.length === 0) return ok(null);
    const asset = result.assets[0]!;
    const size = typeof asset.size === 'number' ? asset.size : null;
    const extension = asset.name.split('.').pop()?.toLowerCase() as keyof typeof VIDEO_TYPES;
    const mimeType = asset.mimeType && asset.mimeType !== 'application/octet-stream'
      ? asset.mimeType : VIDEO_TYPES[extension] ?? '';
    const invalid = validateVideo(mimeType, size);
    if (invalid) return err(invalid);
    return ok({
      uri: asset.uri,
      name: asset.name || 'video.mp4',
      mimeType,
      sizeBytes: size,
      webFile: (asset as { file?: Blob }).file,
    });
  } catch {
    return err(fail('UNKNOWN', 'Video seçilemedi.'));
  }
}

function safeFileName(name: string, mimeType: string): string {
  const extension = /\.(mp4|webm|mov)$/i.test(name)
    ? name.slice(name.lastIndexOf('.')).toLowerCase()
    : mimeType === 'video/webm' ? '.webm' : mimeType === 'video/quicktime' ? '.mov' : '.mp4';
  return `${randomUUID()}${extension}`;
}

export function courseVideoPath(courseId: string, lessonId: string, fileName: string, mimeType: string): string {
  const safeCourse = courseId.replace(/[^A-Za-z0-9_-]/g, '');
  const safeLesson = lessonId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeCourse || !safeLesson) throw new Error('invalid_media_path');
  return `courses/${safeCourse}/${safeLesson}/${safeFileName(fileName, mimeType)}`;
}

/** Resolves a private storage:// reference to a short-lived signed URL. Never persist the URL. */
export async function resolveStorageMediaUri(uri: string): Promise<Result<string>> {
  const path = storageMediaPath(uri);
  if (!path) return err(fail('VALIDATION', 'Geçersiz medya adresi.'));
  const client = getSupabaseClient();
  if (!client.ok) return err(client.error);
  const { epoch, signal } = defaultAccountScopeManager.captureRequestContext();
  try {
    const { data, error } = await client.data.storage
      .from(COURSE_MEDIA_BUCKET)
      .createSignedUrl(path, SIGNED_URL_SECONDS);
    if (defaultAccountScopeManager.isStale(epoch, signal)) return accountAbortedResult();
    if (error || !data?.signedUrl) return err(fail('NETWORK', 'Video adresi oluşturulamadı.'));
    return ok(data.signedUrl);
  } catch {
    return err(fail('NETWORK', 'Video adresi oluşturulamadı.'));
  }
}

export async function deleteCourseVideo(storageUri: string): Promise<Result<void>> {
  const path = storageMediaPath(storageUri);
  if (!path) return ok(undefined);
  const client = getSupabaseClient();
  if (!client.ok) return err(client.error);
  const { error } = await client.data.storage.from(COURSE_MEDIA_BUCKET).remove([path]);
  if (error) return err(fail('NETWORK', 'Video kaldırılamadı.'));
  return ok(undefined);
}

function retryDelayMs(attempt: number): number {
  return Math.min(BASE_RETRY_DELAY_MS * 2 ** attempt, 10_000);
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) { resolve(false); return; }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function waitForOnline(signal: AbortSignal, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (isNetworkOnline()) { resolve(true); return; }
    let settled = false;
    const timer = setTimeout(() => cleanup(false), timeoutMs);
    const unsub = subscribeNetworkStatus(() => {
      if (isNetworkOnline()) cleanup(true);
    });
    const onAbort = () => { cleanup(false); };
    signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = (online: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsub();
      signal.removeEventListener('abort', onAbort);
      resolve(online);
    };
  });
}

function waitForForeground(signal: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') cleanup(true);
    });
    const onAbort = () => { cleanup(false); };
    signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = (foreground: boolean) => {
      if (settled) return;
      settled = true;
      sub.remove();
      signal.removeEventListener('abort', onAbort);
      resolve(foreground);
    };
  });
}

function getCacheKey(accountId: string | null, courseId: string, lessonId: string, fileUri: string): string {
  return `${accountId ?? 'anonymous'}:${courseId}:${lessonId}:${fileUri}`;
}

function getCachedUpload(key: string): UploadedVideo | null {
  const entry = uploadCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > UPLOAD_CACHE_TTL_MS) {
    uploadCache.delete(key);
    return null;
  }
  return entry.result;
}

function cacheUploadResult(key: string, result: UploadedVideo): void {
  const now = Date.now();
  for (const [existingKey, entry] of uploadCache) {
    if (now - entry.timestamp > UPLOAD_CACHE_TTL_MS) uploadCache.delete(existingKey);
  }
  uploadCache.set(key, { result, timestamp: now });
}

export function clearUploadCache(): void {
  uploadCache.clear();
}

export function uploadCourseVideo(
  input: {
    readonly courseId: string;
    readonly lessonId: string;
    readonly video: PickedVideo;
    readonly accountScope?: AccountScopeManager;
  },
  onProgress: (percent: number) => void,
): VideoUploadHandle {
  const controller = new AbortController();
  const accountScope = input.accountScope ?? defaultAccountScopeManager;
  const { signal: accountSignal } = accountScope.captureRequestContext();
  const cacheKey = getCacheKey(accountScope.getAccountId(), input.courseId, input.lessonId, input.video.uri);
  const { signal } = controller;
  let cancelTransfer: (() => void) | undefined;
  const cancel = () => {
    if (signal.aborted) return;
    controller.abort();
    cancelTransfer?.();
  };
  accountSignal.addEventListener('abort', cancel, { once: true });
  const reportProgress = (sent: number, total: number) => {
    if (!signal.aborted && total > 0) onProgress(Math.min(99, Math.round((sent / total) * 100)));
  };

  const promise = (async (): Promise<Result<UploadedVideo>> => {
    const invalid = validateVideo(input.video.mimeType, input.video.sizeBytes);
    if (invalid) return err(invalid);

    const cached = getCachedUpload(cacheKey);
    if (cached) {
      onProgress(100);
      return ok(cached);
    }

    const client = getSupabaseClient();
    if (!client.ok) return err(client.error);
    let path: string;
    try {
      path = courseVideoPath(input.courseId, input.lessonId, input.video.name, input.video.mimeType);
    } catch {
      return err(fail('VALIDATION', 'Video yolu oluşturulamıyor.'));
    }

    let size = input.video.sizeBytes;
    let blob: Blob | undefined;
    try {
      if (Platform.OS === 'web') {
        blob = input.video.webFile ?? await (await fetch(input.video.uri, { signal })).blob();
        size = blob.size;
      } else if (size === null) {
        const info = await FileSystem.getInfoAsync(input.video.uri);
        size = info.exists && !info.isDirectory ? info.size : 0;
      }
    } catch {
      if (signal.aborted) return cancelledUpload();
      return err(fail('NETWORK', 'Video dosyası okunamıyor.'));
    }

    if (signal.aborted) return cancelledUpload();
    const invalidSize = validateVideo(input.video.mimeType, size);
    if (invalidSize) return err(invalidSize);

    const performUpload = async (): Promise<Result<void>> => {
      const { data: signed, error: signedError } = await client.data.storage
        .from(COURSE_MEDIA_BUCKET)
        .createSignedUploadUrl(path);
      if (signal.aborted) return cancelledUpload();
      if (signedError || !signed?.signedUrl) {
        return err(fail('NETWORK', 'Yükleme izni alınamadı.'));
      }

      if (blob) {
        return new Promise<Result<void>>((resolve) => {
          const xhr = new XMLHttpRequest();
          cancelTransfer = () => xhr.abort();
          xhr.open('PUT', signed.signedUrl, true);
          xhr.setRequestHeader('Content-Type', input.video.mimeType);
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) reportProgress(event.loaded, event.total);
          };
          xhr.onerror = () => {
            recordNetworkFailure();
            resolve(err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.')));
          };
          xhr.onabort = () => resolve(cancelledUpload());
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve(ok(undefined));
            else resolve(err(fail('NETWORK', `Video yüklenemedi (${xhr.status}).`)));
          };
          xhr.send(blob);
        });
      }

      const task = FileSystem.createUploadTask(
        signed.signedUrl,
        input.video.uri,
        {
          httpMethod: 'PUT',
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: { 'Content-Type': input.video.mimeType },
          sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
        },
        (progress) => {
          reportProgress(progress.totalBytesSent, progress.totalBytesExpectedToSend);
        },
      );
      cancelTransfer = () => {
        void task.cancelAsync().catch(() => undefined);
      };
      const response = await task.uploadAsync().catch(() => null);
      if (signal.aborted) return cancelledUpload();
      if (!response || response.status === 0) {
        recordNetworkFailure();
        return err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.'));
      }
      if (response.status < 200 || response.status >= 300) {
        return err(fail('NETWORK', 'Video yüklenemedi.'));
      }
      return ok(undefined);
    };

    try {
      let lastResult: Result<void> = await performUpload();

      for (let attempt = 1; attempt <= MAX_UPLOAD_RETRIES; attempt++) {
        if (signal.aborted) return cancelledUpload();
        if (lastResult.ok) break;
        if (lastResult.error.causeCode !== 'NETWORK') break;

        if (!isNetworkOnline()) {
          const cameOnline = await waitForOnline(signal, NETWORK_WAIT_TIMEOUT_MS);
          if (signal.aborted) return cancelledUpload();
          if (!cameOnline) return lastResult;
        }

        const delayOk = await sleepWithAbort(retryDelayMs(attempt), signal);
        if (signal.aborted) return cancelledUpload();
        if (!delayOk) continue;

        if (AppState.currentState !== 'active') {
          const foregrounded = await waitForForeground(signal);
          if (signal.aborted) return cancelledUpload();
          if (!foregrounded) return lastResult;
        }

        onProgress(0);
        lastResult = await performUpload();
      }

      if (signal.aborted) {
        // The object may already be stored; account switch/cancel must not leave it orphaned.
        try {
          await client.data.storage.from(COURSE_MEDIA_BUCKET).remove([path]);
        } catch {
          // Best effort: cleanup failure must not mask the cancelled upload result.
        }
        return cancelledUpload();
      }
      if (!lastResult.ok) return lastResult;
    } catch {
      if (signal.aborted) return cancelledUpload();
      return err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.'));
    } finally {
      cancelTransfer = undefined;
    }

    onProgress(100);
    const uploaded: UploadedVideo = {
      storageUri: storageUriForPath(path),
      path,
      sizeBytes: size ?? 0,
      mimeType: input.video.mimeType,
    };
    cacheUploadResult(cacheKey, uploaded);
    return ok(uploaded);
  })().finally(() => accountSignal.removeEventListener('abort', cancel));

  return {
    promise,
    cancel,
  };
}
