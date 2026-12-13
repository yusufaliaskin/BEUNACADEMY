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
let lastInstance: { url: string | null } | null = null;
let sessionCounter = 0;
const serverOffsets = new Map<string, { offset: number; total: number }>();

jest.mock('tus-js-client', () => {
  const mockUpload = jest.fn().mockImplementation((file: unknown, options: Record<string, unknown>) => {
    lastTusCall = { file, options };
    const instance = {
      url: null as string | null,
      findPreviousUploads: (...args: unknown[]) => mockFindPreviousUploads(...args),
      resumeFromPreviousUpload: (...args: unknown[]) => mockResumeFromPreviousUpload(...args),
      start: (...args: unknown[]) => mockStart(...args),
      abort: (...args: unknown[]) => mockAbort(...args),
      urlStorage: options.urlStorage,
    };
    lastInstance = instance;
    return instance;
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

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

function currentOptions(): Record<string, any> | null {
  return lastTusCall ? (lastTusCall.options as Record<string, any>) : null;
}

function captureTusOptions() {
  lastTusCall = null;
  lastInstance = null;
  mockFindPreviousUploads.mockReset();
  mockResumeFromPreviousUpload.mockReset();
  mockStart.mockReset();
  mockAbort.mockReset().mockResolvedValue(undefined);

  // Default lifecycle mimics tus: the URL store is the source of truth for resumable
  // sessions, so a retried upload sees the same entry the failed attempt left behind.
  mockFindPreviousUploads.mockImplementation(async () => {
    const options = currentOptions();
    const storage = options?.urlStorage;
    if (!options || !storage) return [];
    const objectName = options.metadata?.objectName;
    const all = await storage.findAllUploads();
    return all.filter((entry: { metadata?: Record<string, string> }) => entry.metadata?.objectName === objectName);
  });
  mockResumeFromPreviousUpload.mockImplementation((previous: { uploadUrl: string | null }) => {
    if (lastInstance) lastInstance.url = previous.uploadUrl;
    const options = currentOptions();
    const server = previous.uploadUrl ? serverOffsets.get(previous.uploadUrl) : undefined;
    if (options && server && server.offset > 0) {
      options.onProgress(server.offset, server.total);
    }
  });
  mockStart.mockImplementation(async () => {
    const options = currentOptions();
    if (!options || !lastInstance) return;
    if (!lastInstance.url) {
      const url = `https://upload.test/session-${++sessionCounter}`;
      lastInstance.url = url;
      serverOffsets.set(url, { offset: 0, total: 0 });
      await options.urlStorage.addUpload(`fp-${options.metadata.objectName}`, {
        size: null,
        metadata: { ...options.metadata, fingerprint: `fp-${options.metadata.objectName}` },
        creationTime: new Date().toISOString(),
        urlStorageKey: '',
        uploadUrl: url,
        parallelUploadUrls: null,
      });
      options.onUploadUrlAvailable?.();
    }
  });
}

function triggerTusSuccess() {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  options.onSuccess();
}

function triggerTusError(message: string, status?: number) {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  const error: Error & { originalResponse?: { getStatus: () => number } } = new Error(message);
  if (status !== undefined) error.originalResponse = { getStatus: () => status };
  options.onError(error);
}

function triggerTusProgress(uploaded: number, total: number) {
  if (!lastTusCall) throw new Error('No TUS upload call captured');
  const options = lastTusCall.options as Record<string, any>;
  if (lastInstance?.url) serverOffsets.set(lastInstance.url, { offset: uploaded, total });
  options.onProgress(uploaded, total);
}

describe('course video upload with TUS', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUploadCache();
    sessionCounter = 0;
    serverOffsets.clear();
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

  it('settles cancellation even when TUS emits no callback after abort', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    let result: Awaited<typeof handle.promise> | undefined;
    void handle.promise.then((value) => { result = value; });
    handle.cancel();
    await flushPromises();
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.error.causeCode).toBe('ABORT_ERR');
  });

  it('does not delete a successful retry when a cancelled upload reports late success', async () => {
    const first = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    const oldOptions = currentOptions()!;
    first.cancel();
    expect((await first.promise).ok).toBe(false);

    const second = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    expect(currentOptions()!.metadata.objectName).toBe(oldOptions.metadata.objectName);
    triggerTusSuccess();
    expect((await second.promise).ok).toBe(true);

    oldOptions.onSuccess();
    expect(storage.__storage.remove).not.toHaveBeenCalled();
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

  it('resumes the same server upload at its stored offset after a network failure', async () => {
    const first = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();

    triggerTusProgress(512, 1024);
    triggerTusError('connection reset');
    const firstResult = await first.promise;
    expect(firstResult.ok).toBe(false);
    expect(recordNetworkFailure).toHaveBeenCalledTimes(1);

    const storage = currentOptions()!.urlStorage as { findAllUploads: () => Promise<{ uploadUrl: string; metadata: Record<string, string> }[]> };
    const stored = await storage.findAllUploads();
    expect(stored).toHaveLength(1);
    const storedUpload = stored[0]!;

    const progress: number[] = [];
    const second = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, (p) => progress.push(p));
    await flushPromises();

    const secondOptions = currentOptions()!;
    expect(secondOptions.metadata.objectName).toBe(storedUpload.metadata.objectName);
    expect(mockResumeFromPreviousUpload).toHaveBeenCalledTimes(1);
    expect(mockResumeFromPreviousUpload.mock.calls[0]![0]).toEqual(storedUpload);
    // The simulated HEAD reports the server offset, so progress continues instead of restarting.
    expect(progress).toContain(50);

    triggerTusSuccess();
    const secondResult = await second.promise;
    expect(secondResult.ok).toBe(true);
  });

  it('surfaces a typed auth error and stops retrying when the session is missing', async () => {
    storage.__auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();

    const options = currentOptions()!;
    await expect(options.onBeforeRequest({ setHeader: jest.fn() })).rejects.toThrow('upload_auth_unavailable');

    const result = await handle.promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('AUTH_REQUIRED');
      expect(result.error.retryable).toBe(false);
    }
    expect(mockAbort).toHaveBeenCalled();
    expect(recordNetworkFailure).not.toHaveBeenCalled();
  });

  it('stops the tus retry loop on 401 and 403 responses with typed errors', async () => {
    const unauthorized = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    const unauthorizedOptions = currentOptions()!;
    const authError = Object.assign(new Error('unauthorized'), { originalResponse: { getStatus: () => 401 } });
    expect(unauthorizedOptions.onShouldRetry(authError, 1, {})).toBe(false);
    unauthorizedOptions.onAfterResponse({}, { getStatus: () => 401 });
    const unauthorizedResult = await unauthorized.promise;
    expect(unauthorizedResult.ok).toBe(false);
    if (!unauthorizedResult.ok) expect(unauthorizedResult.error.code).toBe('AUTH_REQUIRED');
    expect(mockAbort).toHaveBeenCalled();

    const forbidden = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    const forbiddenOptions = currentOptions()!;
    const forbiddenError = Object.assign(new Error('forbidden'), { originalResponse: { getStatus: () => 403 } });
    expect(forbiddenOptions.onShouldRetry(forbiddenError, 1, {})).toBe(false);
    forbiddenOptions.onAfterResponse({}, { getStatus: () => 403 });
    const forbiddenResult = await forbidden.promise;
    expect(forbiddenResult.ok).toBe(false);
    if (!forbiddenResult.ok) expect(forbiddenResult.error.code).toBe('FORBIDDEN');
  });

  it('restarts an expired upload with a fresh URL after a 404/410', async () => {
    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await flushPromises();
    const originalObjectName = currentOptions()!.metadata.objectName;

    triggerTusProgress(512, 1024);
    triggerTusError('session gone', 410);
    await flushPromises();
    await flushPromises();

    expect(mockTusUpload).toHaveBeenCalledTimes(2);
    expect(mockAbort).toHaveBeenCalled();
    expect(lastInstance!.url).toMatch(/session-2$/);
    expect(currentOptions()!.metadata.objectName).toBe(originalObjectName);

    const storage = currentOptions()!.urlStorage as { findAllUploads: () => Promise<{ uploadUrl: string }[]> };
    const stored = await storage.findAllUploads();
    expect(stored).toHaveLength(1);
    expect(stored[0]!.uploadUrl).toMatch(/session-2$/);

    triggerTusSuccess();
    const result = await handle.promise;
    expect(result.ok).toBe(true);
  });

  it('clears the account-scoped upload cache on account switch', async () => {
    const scope = new AccountScopeManager();
    scope.transitionAccount('account-a');

    const first = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {});
    await flushPromises();
    triggerTusSuccess();
    expect((await first.promise).ok).toBe(true);
    expect(mockTusUpload).toHaveBeenCalledTimes(1);

    scope.transitionAccount('account-b');
    scope.transitionAccount('account-a');
    captureTusOptions();
    mockTusUpload.mockClear();

    const second = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {});
    await flushPromises();
    expect(mockTusUpload).toHaveBeenCalledTimes(1);

    triggerTusSuccess();
    expect((await second.promise).ok).toBe(true);
  });
});
