import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import * as tus from 'tus-js-client';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { accountAbortedResult, defaultAccountScopeManager, type AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { env } from '@/config/env';
import { recordNetworkFailure } from '@/services/supabase/networkStatus';

export const COURSE_MEDIA_BUCKET = 'course-media';
export const MAX_COURSE_VIDEO_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;
const STORAGE_URI_PREFIX = `storage://${COURSE_MEDIA_BUCKET}/`;
const VIDEO_TYPES = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' } as const;
const SUPPORTED_VIDEO_TYPES: readonly string[] = Object.values(VIDEO_TYPES);

const TUS_CHUNK_SIZE = 6 * 1024 * 1024;
const TUS_RETRY_DELAYS = [0, 3000, 5000, 10000, 20000];
const UPLOAD_CACHE_TTL_MS = 5 * 60 * 1000;

// TUS types (not exported from tus-js-client, defined locally)
interface PreviousUpload {
  size: number | null;
  metadata: { [key: string]: string };
  creationTime: string;
  urlStorageKey: string;
  uploadUrl: string | null;
  parallelUploadUrls: string[] | null;
}

interface UrlStorage {
  findAllUploads(): Promise<PreviousUpload[]>;
  findUploadsByFingerprint(fingerprint: string): Promise<PreviousUpload[]>;
  removeUpload(urlStorageKey: string): Promise<void>;
  addUpload(fingerprint: string, upload: PreviousUpload): Promise<string>;
}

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

/**
 * Derives the direct-storage TUS endpoint from the project URL.
 * `https://{id}.supabase.co` → `https://{id}.storage.supabase.co/storage/v1/upload/resumable`
 */
export function getTusEndpoint(): string | null {
  const base = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (!base) return null;
  const match = base.match(/^https:\/\/([^.]+)\.supabase\.co$/);
  if (!match) return `${base}/storage/v1/upload/resumable`;
  return `https://${match[1]}.storage.supabase.co/storage/v1/upload/resumable`;
}

/**
 * In-memory TUS URL storage for React Native (no Web Storage API).
 * Survives mid-session interruptions; does not survive app restarts.
 */
class MemoryUrlStorage implements UrlStorage {
  private uploads: PreviousUpload[] = [];
  private nextKey = 1;

  findAllUploads(): Promise<PreviousUpload[]> {
    return Promise.resolve([...this.uploads]);
  }

  findUploadsByFingerprint(fingerprint: string): Promise<PreviousUpload[]> {
    return Promise.resolve(this.uploads.filter((u) => u.metadata?.fingerprint === fingerprint));
  }

  removeUpload(urlStorageKey: string): Promise<void> {
    this.uploads = this.uploads.filter((u) => u.urlStorageKey !== urlStorageKey);
    return Promise.resolve();
  }

  addUpload(fingerprint: string, upload: PreviousUpload): Promise<string> {
    const key = `upload-${this.nextKey++}`;
    this.uploads.push({ ...upload, urlStorageKey: key, metadata: { ...upload.metadata, fingerprint } });
    return Promise.resolve(key);
  }
}

async function getTusAuthHeaders(): Promise<Record<string, string>> {
  const client = getSupabaseClient();
  if (!client.ok) throw new Error('supabase_unavailable');
  const { data } = await client.data.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('no_session');
  return {
    authorization: `Bearer ${token}`,
    'x-upsert': 'true',
  };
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
  let tusUpload: tus.Upload | undefined;
  const cancel = () => {
    if (signal.aborted) return;
    controller.abort();
    tusUpload?.abort();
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

    const endpoint = getTusEndpoint();
    if (!endpoint) return err(fail('NETWORK', 'Sunucu yapılandırması eksik.'));

    let path: string;
    try {
      path = courseVideoPath(input.courseId, input.lessonId, input.video.name, input.video.mimeType);
    } catch {
      return err(fail('VALIDATION', 'Video yolu oluşturulamıyor.'));
    }

    let size = input.video.sizeBytes;
    let fileInput: Blob | { uri: string; name: string; type: string };
    try {
      if (Platform.OS === 'web') {
        const blob = input.video.webFile ?? await (await fetch(input.video.uri, { signal })).blob();
        size = blob.size;
        fileInput = blob;
      } else {
        if (size === null) {
          const info = await FileSystem.getInfoAsync(input.video.uri);
          size = info.exists && !info.isDirectory ? info.size : 0;
        }
        fileInput = { uri: input.video.uri, name: input.video.name, type: input.video.mimeType };
      }
    } catch {
      if (signal.aborted) return cancelledUpload();
      return err(fail('NETWORK', 'Video dosyası okunamıyor.'));
    }

    if (signal.aborted) return cancelledUpload();
    const invalidSize = validateVideo(input.video.mimeType, size);
    if (invalidSize) return err(invalidSize);

    return new Promise<Result<UploadedVideo>>((resolve) => {
      const urlStorage = new MemoryUrlStorage();

      tusUpload = new tus.Upload(fileInput as any, {
        endpoint,
        retryDelays: TUS_RETRY_DELAYS,
        chunkSize: TUS_CHUNK_SIZE,
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        urlStorage,
        metadata: {
          bucketName: COURSE_MEDIA_BUCKET,
          objectName: path,
          contentType: input.video.mimeType,
          cacheControl: '3600',
        },
        onBeforeRequest: (req) => {
          return getTusAuthHeaders().then((headers) => {
            for (const [key, value] of Object.entries(headers)) {
              req.setHeader(key, value);
            }
          }).catch(() => undefined);
        },
        onError: (error) => {
          if (signal.aborted) {
            resolve(cancelledUpload());
            return;
          }
          recordNetworkFailure();
          resolve(err(fail('NETWORK', `Video yüklenemedi: ${error.message}`)));
        },
        onProgress: (bytesUploaded, bytesTotal) => {
          reportProgress(bytesUploaded, bytesTotal);
        },
        onSuccess: () => {
          if (signal.aborted) {
            try {
              void client.data.storage.from(COURSE_MEDIA_BUCKET).remove([path]);
            } catch {
              // Best effort cleanup
            }
            resolve(cancelledUpload());
            return;
          }
          onProgress(100);
          const uploaded: UploadedVideo = {
            storageUri: storageUriForPath(path),
            path,
            sizeBytes: size ?? 0,
            mimeType: input.video.mimeType,
          };
          cacheUploadResult(cacheKey, uploaded);
          resolve(ok(uploaded));
        },
      });

      if (signal.aborted) {
        resolve(cancelledUpload());
        return;
      }

      tusUpload.findPreviousUploads().then((previousUploads) => {
        if (signal.aborted) {
          resolve(cancelledUpload());
          return;
        }
        if (previousUploads.length > 0) {
          tusUpload!.resumeFromPreviousUpload(previousUploads[0]!);
        }
        tusUpload!.start();
      }).catch(() => {
        if (signal.aborted) {
          resolve(cancelledUpload());
          return;
        }
        resolve(err(fail('NETWORK', 'Yükleme başlatılamadı.')));
      });
    });
  })().finally(() => accountSignal.removeEventListener('abort', cancel));

  return {
    promise,
    cancel,
  };
}
