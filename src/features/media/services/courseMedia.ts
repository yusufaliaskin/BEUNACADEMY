import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { accountAbortedResult, defaultAccountScopeManager, type AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';

export const COURSE_MEDIA_BUCKET = 'course-media';
export const MAX_COURSE_VIDEO_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;
const STORAGE_URI_PREFIX = `storage://${COURSE_MEDIA_BUCKET}/`;
const VIDEO_TYPES = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' } as const;
const SUPPORTED_VIDEO_TYPES: readonly string[] = Object.values(VIDEO_TYPES);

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
  const { signal: accountSignal } = (input.accountScope ?? defaultAccountScopeManager).captureRequestContext();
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
    const client = getSupabaseClient();
    if (!client.ok) return err(client.error);
    let path: string;
    try {
      path = courseVideoPath(input.courseId, input.lessonId, input.video.name, input.video.mimeType);
    } catch {
      return err(fail('VALIDATION', 'Video yolu oluşturulamadı.'));
    }

    let size = input.video.sizeBytes;
    try {
      let blob: Blob | undefined;
      if (Platform.OS === 'web') {
        blob = input.video.webFile ?? await (await fetch(input.video.uri, { signal })).blob();
        size = blob.size;
      } else if (size === null) {
        const info = await FileSystem.getInfoAsync(input.video.uri);
        size = info.exists && !info.isDirectory ? info.size : 0;
      }
      if (signal.aborted) return cancelledUpload();
      const invalidSize = validateVideo(input.video.mimeType, size);
      if (invalidSize) return err(invalidSize);
      const { data: signed, error: signedError } = await client.data.storage
        .from(COURSE_MEDIA_BUCKET)
        .createSignedUploadUrl(path);
      if (signal.aborted) return cancelledUpload();
      if (signedError || !signed?.signedUrl) {
        return err(fail('NETWORK', 'Yükleme izni alınamadı.'));
      }

      if (blob) {
        const result = await new Promise<Result<void>>((resolve) => {
          const xhr = new XMLHttpRequest();
          cancelTransfer = () => xhr.abort();
          xhr.open('PUT', signed.signedUrl, true);
          xhr.setRequestHeader('Content-Type', input.video.mimeType);
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) reportProgress(event.loaded, event.total);
          };
          xhr.onerror = () => resolve(err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.')));
          xhr.onabort = () => resolve(cancelledUpload());
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve(ok(undefined));
            else resolve(err(fail('NETWORK', `Video yüklenemedi (${xhr.status}).`)));
          };
          xhr.send(blob);
        });
        if (!result.ok) return result;
      } else {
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
        const response = await task.uploadAsync();
        if (!response || response.status < 200 || response.status >= 300) {
          if (signal.aborted) return cancelledUpload();
          return err(fail('NETWORK', 'Video yüklenemedi.'));
        }
      }
    } catch {
      if (signal.aborted) return cancelledUpload();
      return err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.'));
    } finally {
      cancelTransfer = undefined;
    }

    if (signal.aborted) return cancelledUpload();
    onProgress(100);
    return ok({
      storageUri: storageUriForPath(path),
      path,
      sizeBytes: size ?? 0,
      mimeType: input.video.mimeType,
    });
  })().finally(() => accountSignal.removeEventListener('abort', cancel));

  return {
    promise,
    cancel,
  };
}
