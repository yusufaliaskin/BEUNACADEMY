/* eslint-disable import/first */
jest.mock('expo-file-system/legacy', () => ({ createUploadTask: jest.fn() }));

jest.mock('tus-js-client', () => ({
  Upload: jest.fn(),
  canStoreURLs: false,
}));

jest.mock('@/services/supabase/client', () => {
  const { ok } = jest.requireActual('@/contracts/errors');
  return {
    getSupabaseClient: () => ok({
      storage: { from: () => ({ createSignedUploadUrl: jest.fn() }) },
      auth: { getSession: jest.fn() },
    }),
  };
});

jest.mock('@/config/env', () => ({
  env: {
    EXPO_PUBLIC_SUPABASE_URL: 'https://test-project.supabase.co',
  },
}));

jest.mock('@/services/supabase/networkStatus', () => ({
  recordNetworkFailure: jest.fn(),
}));

import {
  courseVideoPath,
  isStorageMediaUri,
  storageMediaPath,
  storageUriForPath,
  MAX_COURSE_VIDEO_BYTES,
  getTusEndpoint,
} from '@/features/media/services/courseMedia';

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

  it('derives the TUS endpoint with direct storage hostname', () => {
    expect(getTusEndpoint()).toBe('https://test-project.storage.supabase.co/storage/v1/upload/resumable');
  });
});
