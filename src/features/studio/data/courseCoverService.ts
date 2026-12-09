import { randomUUID } from 'expo-crypto';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function createCourseCoverKey(courseId: string, id: string, mimeType: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(courseId)) throw new Error('Geçersiz eğitim kimliği.');
  const extension = MIME_EXTENSIONS[mimeType.toLowerCase()];
  if (!extension) throw new Error('Kapak JPEG, PNG veya WebP biçiminde olmalıdır.');
  return `courses/${courseId}/covers/${id}.${extension}`;
}

export interface UploadedCourseCover {
  readonly coverKey: string;
  readonly publicUrl: string;
}

/** Uploads a new immutable asset; previous covers are never overwritten or deleted. */
export async function uploadCourseCover(input: {
  readonly courseId: string;
  readonly uri: string;
  readonly mimeType: string | null | undefined;
  readonly byteSize?: number;
}): Promise<UploadedCourseCover> {
  const mimeType = input.mimeType?.toLowerCase() ?? '';
  if (input.byteSize !== undefined && (input.byteSize <= 0 || input.byteSize > MAX_COVER_BYTES)) {
    throw new Error('Kapak görseli boş olamaz ve 5 MB sınırını aşamaz.');
  }

  const response = await fetch(input.uri);
  if (!response.ok) throw new Error('Seçilen görsel okunamadı.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_COVER_BYTES) {
    throw new Error('Kapak görseli boş olamaz ve 5 MB sınırını aşamaz.');
  }
  const detectedMime = sniffImageMime(bytes);
  if (!detectedMime || (mimeType && mimeType !== detectedMime)) {
    throw new Error('Seçilen dosya JPEG, PNG veya WebP görseli değil.');
  }
  const acceptedMime = detectedMime;
  const coverKey = createCourseCoverKey(input.courseId, randomUUID(), acceptedMime);
  const clientResult = getSupabaseClient();
  if (!clientResult.ok) throw clientResult.error;
  const { error } = await clientResult.data.storage.from('course-covers').upload(coverKey, bytes, {
    contentType: acceptedMime,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw mapSupabaseError(error);
  const { data } = clientResult.data.storage.from('course-covers').getPublicUrl(coverKey);
  return { coverKey, publicUrl: data.publicUrl };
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
