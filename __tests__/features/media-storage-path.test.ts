import { courseVideoPath, isStorageMediaUri, storageMediaPath, storageUriForPath, MAX_COURSE_VIDEO_BYTES } from '@/features/media/services/courseMedia';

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
