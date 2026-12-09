import * as FileSystem from 'expo-file-system/legacy';
import { ok } from '@/contracts/errors';
import { getSupabaseClient } from '@/services/supabase/client';
import { courseVideoPath, isStorageMediaUri, storageMediaPath, storageUriForPath, MAX_COURSE_VIDEO_BYTES, uploadCourseVideo } from '@/features/media/services/courseMedia';

jest.mock('expo-file-system/legacy', () => ({ createUploadTask: jest.fn() }));
jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: jest.fn() }));

describe('course media storage paths', () => {
  it('builds a course/lesson scoped path and strips unsafe path segments', () => {
    const path = courseVideoPath('course-1', 'lesson-1', '../escape.mp4', 'video/mp4');
    expect(path).toMatch(/^courses\/course-1\/lesson-1\/[A-Za-z0-9-]+\.mp4$/);
    expect(path.includes('..')).toBe(false);
    expect(path.split('/')).toHaveLength(4);
  });

  it('round-trips storage:// references without exposing signed URLs', () => {
    const uri = storageUriForPath('courses/course-1/lesson-1/video.mp4');
    expect(isStorageMediaUri(uri)).toBe(true);
    expect(storageMediaPath(uri)).toBe('courses/course-1/lesson-1/video.mp4');
    expect(isStorageMediaUri('https://example.com/video.mp4')).toBe(false);
    expect(storageMediaPath('https://example.com/video.mp4')).toBeNull();
  });

  it('keeps the free-plan-safe upload ceiling at 50 MB', () => {
    expect(MAX_COURSE_VIDEO_BYTES).toBe(50 * 1024 * 1024);
  });
});

describe('course video uploads', () => {
  const video = { uri: 'file:///tmp/course.mp4', name: 'course.mp4', mimeType: 'video/mp4', sizeBytes: 40 };
  const createSignedUploadUrl = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getSupabaseClient).mockReturnValue(ok({
      storage: { from: () => ({ createSignedUploadUrl }) },
    } as unknown as Extract<ReturnType<typeof getSupabaseClient>, { ok: true }>['data']));
  });

  it('does not transfer a cancelled upload when a signing response arrives later', async () => {
    let resolveSigning!: (response: unknown) => void;
    createSignedUploadUrl.mockImplementationOnce(() => new Promise((resolve) => { resolveSigning = resolve; }));
    const progress = jest.fn();
    const handle = uploadCourseVideo({ courseId: 'course', lessonId: 'lesson', video }, progress);
    await Promise.resolve();
    handle.cancel();
    resolveSigning({ data: { signedUrl: 'https://example.com/upload' }, error: null });

    expect(await handle.promise).toMatchObject({ ok: false, error: { causeCode: 'ABORT_ERR' } });
    expect(FileSystem.createUploadTask).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalled();
  });

  it('rejects an unsupported MIME before requesting a storage token', async () => {
    const handle = uploadCourseVideo({
      courseId: 'course', lessonId: 'lesson', video: { ...video, mimeType: 'text/plain' },
    }, jest.fn());

    expect(await handle.promise).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
  });
});
