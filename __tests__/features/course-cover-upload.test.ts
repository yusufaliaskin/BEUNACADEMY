/* eslint-disable import/first */
const mockUpload = jest.fn();
const mockGetPublicUrl = jest.fn();
const mockRemove = jest.fn();
const mockClientHolder: { result: unknown } = { result: null };

jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1234' }));
jest.mock('@/services/supabase/client', () => ({
  getSupabaseClient: () => mockClientHolder.result,
}));

import {
  cleanupAbandonedCourseCover,
  createCourseCoverKey,
  uploadCourseCover,
} from '@/features/studio/data/courseCoverService';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).buffer;

function installClient() {
  mockClientHolder.result = {
    ok: true,
    data: {
      storage: {
        from: () => ({
          upload: mockUpload,
          getPublicUrl: mockGetPublicUrl,
          remove: mockRemove,
        }),
      },
    },
  };
}

beforeEach(() => {
  mockUpload.mockReset().mockResolvedValue({ error: null });
  mockGetPublicUrl.mockReset().mockReturnValue({ data: { publicUrl: 'https://cdn.test/cover.png' } });
  mockRemove.mockReset().mockResolvedValue({ error: null });
  installClient();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    arrayBuffer: async () => PNG_BYTES,
  }) as unknown as typeof fetch;
});

test('createCourseCoverKey rejects invalid courseId with typed VALIDATION AppError', () => {
  expect(() => createCourseCoverKey('../bad', 'id', 'image/png')).toThrow(
    expect.objectContaining({ name: 'AppError', code: 'VALIDATION', messageKey: 'studio.coverCourseInvalid' }),
  );
});

test('createCourseCoverKey builds a course-scoped key with the MIME extension and rejects unsupported MIME types', () => {
  expect(createCourseCoverKey('course-abc_2', 'uuid-1', 'image/webp')).toBe(
    'courses/course-abc_2/covers/uuid-1.webp',
  );
  expect(() => createCourseCoverKey('course-1', 'uuid-1', 'image/gif')).toThrow(
    expect.objectContaining({ name: 'AppError', code: 'VALIDATION', messageKey: 'studio.coverTypeInvalid' }),
  );
});

test('uploadCourseCover rejects oversized or empty image with typed VALIDATION AppError', async () => {
  await expect(
    uploadCourseCover({ courseId: 'c1', uri: 'file:///a.png', mimeType: 'image/png', byteSize: 6 * 1024 * 1024 }),
  ).rejects.toMatchObject({ name: 'AppError', code: 'VALIDATION', messageKey: 'studio.coverSizeInvalid' });
});

test('uploadCourseCover rejects mismatched magic bytes with typed VALIDATION AppError', async () => {
  await expect(
    uploadCourseCover({ courseId: 'c1', uri: 'file:///a.jpg', mimeType: 'image/jpeg' }),
  ).rejects.toMatchObject({ name: 'AppError', code: 'VALIDATION', messageKey: 'studio.coverTypeInvalid' });
});

test('uploadCourseCover aborts cleanly when AbortSignal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    uploadCourseCover({ courseId: 'c1', uri: 'file:///a.png', mimeType: 'image/png', signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AppError', causeCode: 'COVER_UPLOAD_CANCELLED', retryable: false });
  expect(mockUpload).not.toHaveBeenCalled();
});

test('uploadCourseCover retries once on transient network error and succeeds', async () => {
  mockUpload
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce({ error: null });
  const res = await uploadCourseCover({ courseId: 'c1', uri: 'file:///a.png', mimeType: 'image/png' });
  expect(res.coverKey).toBe('courses/c1/covers/uuid-1234.png');
  expect(mockUpload).toHaveBeenCalledTimes(2);
});

test('uploadCourseCover maps storage permission errors to typed FORBIDDEN AppError without retry', async () => {
  mockUpload.mockResolvedValue({ error: { statusCode: '403', message: 'Forbidden' } });
  await expect(
    uploadCourseCover({ courseId: 'c1', uri: 'file:///a.png', mimeType: 'image/png' }),
  ).rejects.toMatchObject({ name: 'AppError', code: 'FORBIDDEN' });
  expect(mockUpload).toHaveBeenCalledTimes(1);
});

test('cleanupAbandonedCourseCover removes valid key and rejects invalid keys', async () => {
  const okRes = await cleanupAbandonedCourseCover('courses/c1/covers/uuid-1234.png');
  expect(okRes.ok).toBe(true);
  expect(mockRemove).toHaveBeenCalledWith(['courses/c1/covers/uuid-1234.png']);

  const badRes = await cleanupAbandonedCourseCover('../secret');
  expect(badRes.ok).toBe(false);
  expect(!badRes.ok && badRes.error.code).toBe('VALIDATION');
});
