import { randomUUID } from 'expo-crypto';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const VALID_COVER_KEY = /^courses\/[A-Za-z0-9_-]+\/covers\/[A-Za-z0-9_.-]+$/;
const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function coverError(
  code: AppError['code'],
  messageKey: string,
  safeMessage: string,
  causeCode: string,
  retryable = false,
): AppError {
  return new AppError({ code, messageKey, safeMessage, causeCode, retryable });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw coverError(
      'UNKNOWN',
      'studio.coverUploadCancelled',
      'Kapak yükleme işlemi iptal edildi.',
      'COVER_UPLOAD_CANCELLED',
      false,
    );
  }
}

export function createCourseCoverKey(courseId: string, id: string, mimeType: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(courseId)) {
    throw coverError('VALIDATION', 'studio.coverCourseInvalid', 'Geçersiz eğitim kimliği.', 'INVALID_COURSE_ID');
  }
  const extension = MIME_EXTENSIONS[mimeType.toLowerCase()];
  if (!extension) {
    throw coverError(
      'VALIDATION',
      'studio.coverTypeInvalid',
      'Kapak JPEG, PNG veya WebP biçiminde olmalıdır.',
      'INVALID_COVER_MIME',
    );
  }
  return `courses/${courseId}/covers/${id}.${extension}`;
}

export interface UploadedCourseCover {
  readonly coverKey: string;
  readonly publicUrl: string;
}

/**
 * Pending cover upload state for studio forms (`StudioCoverField` / `CourseRevisionEditor` / `StudioCourseScreen`)
 * so a failed course save retains `coverKey` for retry and can clean up abandoned uploads.
 */
export interface PendingCoverUpload extends UploadedCourseCover {
  readonly courseId: string;
}

/** Uploads a new immutable asset; previous covers are never overwritten or deleted. */
export async function uploadCourseCover(input: {
  readonly courseId: string;
  readonly uri: string;
  readonly mimeType: string | null | undefined;
  readonly byteSize?: number;
  readonly signal?: AbortSignal;
  readonly retries?: number;
}): Promise<UploadedCourseCover> {
  throwIfAborted(input.signal);
  const mimeType = input.mimeType?.toLowerCase() ?? '';
  if (input.byteSize !== undefined && (input.byteSize <= 0 || input.byteSize > MAX_COVER_BYTES)) {
    throw coverError(
      'VALIDATION',
      'studio.coverSizeInvalid',
      'Kapak görseli boş olamaz ve 5 MB sınırını aşamaz.',
      'INVALID_COVER_SIZE',
    );
  }

  let response: Response;
  try {
    response = await fetch(input.uri, input.signal ? { signal: input.signal } : undefined);
  } catch (caught) {
    throwIfAborted(input.signal);
    throw mapSupabaseError(caught);
  }
  if (!response.ok) {
    throw coverError(
      'UNKNOWN',
      'studio.coverReadFailed',
      'Seçilen görsel okunamadı.',
      'COVER_READ_FAILED',
      true,
    );
  }
  const bytes = await response.arrayBuffer();
  throwIfAborted(input.signal);

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_COVER_BYTES) {
    throw coverError(
      'VALIDATION',
      'studio.coverSizeInvalid',
      'Kapak görseli boş olamaz ve 5 MB sınırını aşamaz.',
      'INVALID_COVER_SIZE',
    );
  }
  const detectedMime = sniffImageMime(bytes);
  if (!detectedMime || (mimeType && mimeType !== detectedMime)) {
    throw coverError(
      'VALIDATION',
      'studio.coverTypeInvalid',
      'Seçilen dosya JPEG, PNG veya WebP görseli değil.',
      'INVALID_COVER_TYPE',
    );
  }
  const acceptedMime = detectedMime;
  const coverKey = createCourseCoverKey(input.courseId, randomUUID(), acceptedMime);
  const clientResult = getSupabaseClient();
  if (!clientResult.ok) throw clientResult.error;

  const maxRetries = Math.max(0, input.retries ?? 1);
  let lastError: AppError | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    throwIfAborted(input.signal);
    try {
      const { error } = await clientResult.data.storage.from('course-covers').upload(coverKey, bytes, {
        contentType: acceptedMime,
        cacheControl: '31536000',
        upsert: false,
      });
      if (!error) {
        const { data } = clientResult.data.storage.from('course-covers').getPublicUrl(coverKey);
        return { coverKey, publicUrl: data.publicUrl };
      }
      lastError = mapSupabaseError(error);
    } catch (caught) {
      throwIfAborted(input.signal);
      lastError = mapSupabaseError(caught);
    }
    if (lastError.code !== 'NETWORK' || attempt === maxRetries) {
      throw lastError;
    }
  }
  throw lastError ?? coverError('UNKNOWN', 'studio.coverUploadFailed', 'Kapak yüklenemedi.', 'COVER_UPLOAD_FAILED', true);
}

/**
 * Best-effort cleanup of an unpersisted cover upload when the user discards or replaces it
 * before saving the course. Validates the key format so unrelated storage objects cannot be targeted.
 */
export async function cleanupAbandonedCourseCover(coverKey: string): Promise<Result<void>> {
  if (!VALID_COVER_KEY.test(coverKey) || coverKey.includes('..')) {
    return err(
      coverError('VALIDATION', 'studio.coverKeyInvalid', 'Geçersiz kapak anahtarı.', 'INVALID_COVER_KEY'),
    );
  }
  const clientResult = getSupabaseClient();
  if (!clientResult.ok) return err(clientResult.error);
  try {
    const { error } = await clientResult.data.storage.from('course-covers').remove([coverKey]);
    if (error) return err(mapSupabaseError(error));
    return ok(undefined);
  } catch (caught) {
    return err(mapSupabaseError(caught));
  }
}

function sniffImageMime(buffer: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
