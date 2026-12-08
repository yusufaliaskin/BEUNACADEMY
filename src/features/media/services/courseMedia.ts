import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { getSupabaseClient } from '@/services/supabase/client';

export const COURSE_MEDIA_BUCKET = 'course-media';
export const MAX_COURSE_VIDEO_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;
const STORAGE_URI_PREFIX = `storage://${COURSE_MEDIA_BUCKET}/`;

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
      type: ['video/mp4', 'video/webm', 'video/quicktime'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || result.assets.length === 0) return ok(null);
    const asset = result.assets[0]!;
    const size = typeof asset.size === 'number' ? asset.size : null;
    if (size !== null && size > MAX_COURSE_VIDEO_BYTES) {
      return err(fail('VALIDATION', 'Video 50 MB sınırını aşıyor. Daha küçük bir dosya seçin.'));
    }
    return ok({
      uri: asset.uri,
      name: asset.name || 'video.mp4',
      mimeType: asset.mimeType || 'video/mp4',
      sizeBytes: size,
      webFile: (asset as { file?: Blob }).file,
    });
  } catch (error) {
    return err(fail('UNKNOWN', error instanceof Error ? error.message : 'Video seçilemedi.'));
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
  try {
    const { data, error } = await client.data.storage
      .from(COURSE_MEDIA_BUCKET)
      .createSignedUrl(path, SIGNED_URL_SECONDS);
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
  },
  onProgress: (percent: number) => void,
): VideoUploadHandle {
  let cancelled = false;
  let cancelImpl: () => void = () => { cancelled = true; };

  const promise = (async (): Promise<Result<UploadedVideo>> => {
    const client = getSupabaseClient();
    if (!client.ok) return err(client.error);
    let path: string;
    try {
      path = courseVideoPath(input.courseId, input.lessonId, input.video.name, input.video.mimeType);
    } catch {
      return err(fail('VALIDATION', 'Video yolu oluşturulamadı.'));
    }

    const { data: signed, error: signedError } = await client.data.storage
      .from(COURSE_MEDIA_BUCKET)
      .createSignedUploadUrl(path);
    if (signedError || !signed?.signedUrl) {
      return err(fail('NETWORK', 'Yükleme izni alınamadı.'));
    }

    const size = input.video.sizeBytes ?? 0;
    try {
      if (Platform.OS === 'web') {
        const blob = input.video.webFile ?? await (await fetch(input.video.uri)).blob();
        const result = await new Promise<Result<void>>((resolve) => {
          const xhr = new XMLHttpRequest();
          cancelImpl = () => {
            cancelled = true;
            xhr.abort();
          };
          xhr.open('PUT', signed.signedUrl, true);
          xhr.setRequestHeader('Content-Type', input.video.mimeType);
          xhr.setRequestHeader('x-upsert', 'true');
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) {
              onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
            }
          };
          xhr.onerror = () => resolve(err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.')));
          xhr.onabort = () => resolve(err(fail('NETWORK', 'Yükleme iptal edildi.')));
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
            headers: { 'Content-Type': input.video.mimeType, 'x-upsert': 'true' },
          },
          (progress) => {
            if (progress.totalBytesExpectedToSend > 0) {
              onProgress(Math.min(100, Math.round((progress.totalBytesSent / progress.totalBytesExpectedToSend) * 100)));
            }
          },
        );
        cancelImpl = () => {
          cancelled = true;
          void task.cancelAsync().catch(() => undefined);
        };
        const response = await task.uploadAsync();
        if (cancelled) return err(fail('NETWORK', 'Yükleme iptal edildi.'));
        if (!response || response.status < 200 || response.status >= 300) {
          return err(fail('NETWORK', 'Video yüklenemedi.'));
        }
      }
    } catch {
      return err(fail('NETWORK', 'Video yüklenemedi. Ağ bağlantısını kontrol edin.'));
    }

    onProgress(100);
    return ok({
      storageUri: storageUriForPath(path),
      path,
      sizeBytes: size,
      mimeType: input.video.mimeType,
    });
  })();

  return {
    promise,
    cancel: () => cancelImpl(),
  };
}
