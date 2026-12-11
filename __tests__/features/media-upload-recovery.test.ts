/* eslint-disable import/first */
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  createUploadTask: jest.fn(),
  FileSystemUploadType: { BINARY_CONTENT: 'binary' },
  FileSystemSessionType: { FOREGROUND: 'foreground' },
}));

jest.mock('expo-crypto', () => {
  let counter = 0;
  return { randomUUID: jest.fn(() => `uuid-${++counter}`) };
});

const mockFindPreviousUploads = jest.fn();
const mockResumeFromPreviousUpload = jest.fn();
const mockStart = jest.fn();
const mockAbort = jest.fn();

let lastTusCall: { file: unknown; options: Record<string, unknown> } | null = null;

jest.mock('tus-js-client', () => {
  const mockUpload = jest.fn().mockImplementation((file: unknown, options: Record<string, unknown>) => {
    lastTusCall = { file, options };
    return {
      findPreviousUploads: mockFindPreviousUploads,
      resumeFromPreviousUpload: mockResumeFromPreviousUpload,
      start: mockStart,
      abort: mockAbort,
      urlStorage: options.urlStorage,
    };
  });
  return {
    Upload: mockUpload,
    canStoreURLs: false,
  };
});

// Import the mock after jest.mock to get reference
const { Upload: mockTusUpload } = jest.requireMock('tus-js-client');

jest.mock('@/services/supabase/client', () => {
  const { ok } = jest.requireActual('@/contracts/errors');
  const storage = {
    remove: jest.fn(),
  };
  const auth = {
    getSession: jest.fn(),
  };
  return {
    __storage: storage,
    __auth: auth,
    getSupabaseClient: () => ok({ storage: { from: () => storage }, auth }),
  };
});

jest.mock('@/services/supabase/networkStatus', () => ({
  recordNetworkFailure: jest.fn(),
}));

jest.mock('@/config/env', () => ({
  env: {
    EXPO_PUBLIC_SUPABASE_URL: 'https://test-project.supabase.co',
  },
}));

import { AccountScopeManager } from '@/services/auth/accountScope';
import * as supabaseClient from '@/services/supabase/client';
import {
  clearUploadCache,
  uploadCourseVideo,
  getTusEndpoint,
  type PickedVideo,
} from '@/features/media/services/courseMedia';

const storage = (supabaseClient as unknown as {
  __storage: { remove: jest.Mock };
  __auth: { getSession: jest.Mock };
});
const recordNetworkFailure = jest.requireMock('@/services/supabase/networkStatus').recordNetworkFailure as jest.Mock;

const video: PickedVideo = {
  uri: 'file:///videos/lesson.mp4',
  name: 'lesson.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 1024,
};

function captureTusOptions(): { file: unknown; options: Record<string, any> } {
  lastTusCall = null;
  mockFindPreviousUploads.mockResolvedValue([]);
  mockStart.mockImplementation(() => undefined);
  return { file: null, options: {} };
}

function triggerTusSuccess() {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  options.onSuccess();
}

function triggerTusError(message: string) {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  options.onError(new Error(message));
}

function triggerTusProgress(uploaded: number, total: number) {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  options.onProgress(uploaded, total);
}

describe('course video upload with TUS', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUploadCache();
    captureTusOptions();
    storage.__storage.remove.mockResolvedValue({ data: [], error: null });
    storage.__auth.getSession.mockResolvedValue({
      data: { session: { access_token: 'test-token' } },
      error: null,
    });
  });

  it('derives the direct-storage TUS endpoint from the project URL', () => {
    expect(getTusEndpoint()).toBe('https://test-project.storage.supabase.co/storage/v1/upload/resumable');
  });

  it('creates a tus.Upload with correct metadata and chunk size', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await Promise.resolve();
    await Promise.resolve();

    expect(lastTusCall).not.toBeNull();
    const options = lastTusCall!.options as Record<string, any>;
    expect(options.endpoint).toBe('https://test-project.storage.supabase.co/storage/v1/upload/resumable');
    expect(options.chunkSize).toBe(6 * 1024 * 1024);
    expect(options.metadata.bucketName).toBe('course-media');
    expect(options.metadata.contentType).toBe('video/mp4');
    expect(options.uploadDataDuringCreation).toBe(true);
    expect(options.removeFingerprintOnSuccess).toBe(true);

    handle.cancel();
  });

  it('resolves with uploaded video on TUS success', async () => {
    const progress: number[] = [];
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, (p) => progress.push(p));
    await Promise.resolve();
    await Promise.resolve();

    triggerTusProgress(512, 1024);
    triggerTusSuccess();

    const result = await handle.promise;
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.storageUri).toMatch(/^storage:\/\/course-media\//);
      expect(result.data.mimeType).toBe('video/mp4');
      expect(result.data.sizeBytes).toBe(1024);
    }
    expect(progress).toContain(50);
    expect(progress[progress.length - 1]).toBe(100);
  });

  it('resolves with network error on TUS failure', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await Promise.resolve();
    await Promise.resolve();

    triggerTusError('connection reset');

    const result = await handle.promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NETWORK');
    }
    expect(recordNetworkFailure).toHaveBeenCalled();
  });

  it('calls abort on the tus upload when cancelled', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await Promise.resolve();
    await Promise.resolve();

    handle.cancel();
    triggerTusSuccess();

    expect(mockAbort).toHaveBeenCalled();
    const result = await handle.promise;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.causeCode).toBe('ABORT_ERR');
  });

  it('resumes from a previous upload when findPreviousUploads returns results', async () => {
    mockFindPreviousUploads.mockResolvedValue([{ uploadUrl: 'https://previous-upload-url' }]);

    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockResumeFromPreviousUpload).toHaveBeenCalledWith({ uploadUrl: 'https://previous-upload-url' });
    expect(mockStart).toHaveBeenCalled();

    handle.cancel();
    triggerTusSuccess();
    await handle.promise;
  });

  it('never reuses a cached upload across an account switch', async () => {
    const scope = new AccountScopeManager();
    scope.transitionAccount('account-a');

    const first = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {});
    await Promise.resolve();
    await Promise.resolve();
    triggerTusSuccess();
    const firstResult = await first.promise;
    expect(firstResult.ok).toBe(true);
    expect(mockTusUpload).toHaveBeenCalledTimes(1);

    scope.transitionAccount('account-b');
    captureTusOptions();
    mockTusUpload.mockClear();

    const second = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {});
    await Promise.resolve();
    await Promise.resolve();
    triggerTusSuccess();
    const secondResult = await second.promise;
    expect(secondResult.ok).toBe(true);
    expect(mockTusUpload).toHaveBeenCalledTimes(1);
    if (firstResult.ok && secondResult.ok) {
      expect(secondResult.data.path).not.toBe(firstResult.data.path);
    }
  });

  it('refreshes auth headers via onBeforeRequest', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await Promise.resolve();
    await Promise.resolve();

    expect(lastTusCall).not.toBeNull();
    const options = lastTusCall!.options as Record<string, any>;
    const mockReq = { setHeader: jest.fn() };

    await options.onBeforeRequest(mockReq);

    expect(storage.__auth.getSession).toHaveBeenCalled();
    expect(mockReq.setHeader).toHaveBeenCalledWith('authorization', 'Bearer test-token');
    expect(mockReq.setHeader).toHaveBeenCalledWith('x-upsert', 'true');

    handle.cancel();
    triggerTusSuccess();
    await handle.promise;
  });

  it('rejects upload before TUS when video exceeds 50MB', async () => {
    const bigVideo: PickedVideo = { ...video, sizeBytes: 51 * 1024 * 1024 };
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video: bigVideo }, () => {});

    const result = await handle.promise;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('VALIDATION');
    expect(mockTusUpload).not.toHaveBeenCalled();
  });
});
