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

jest.mock('@/services/supabase/client', () => {
  const { ok } = jest.requireActual('@/contracts/errors');
  const storage = {
    createSignedUploadUrl: jest.fn(),
    remove: jest.fn(),
  };
  return {
    __storage: storage,
    getSupabaseClient: () => ok({ storage: { from: () => storage } }),
  };
});

jest.mock('@/services/supabase/networkStatus', () => {
  const state = { online: true, listeners: new Set<() => void>() };
  return {
    __state: state,
    isNetworkOnline: () => state.online,
    subscribeNetworkStatus: (listener: () => void) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    recordNetworkFailure: jest.fn(() => {
      state.online = false;
    }),
  };
});

import { AppState } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { AccountScopeManager } from '@/services/auth/accountScope';
import * as networkStatus from '@/services/supabase/networkStatus';
import * as supabaseClient from '@/services/supabase/client';
import {
  clearUploadCache,
  uploadCourseVideo,
  type PickedVideo,
} from '@/features/media/services/courseMedia';

const storage = (supabaseClient as unknown as {
  __storage: { createSignedUploadUrl: jest.Mock; remove: jest.Mock };
}).__storage;
const netState = (networkStatus as unknown as {
  __state: { online: boolean; listeners: Set<() => void> };
}).__state;
const recordNetworkFailure = networkStatus.recordNetworkFailure as jest.Mock;

const video: PickedVideo = {
  uri: 'file:///videos/lesson.mp4',
  name: 'lesson.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 1024,
};

function fakeUploadTask(responses: (() => Promise<{ status: number }>)[]) {
  const uploadAsync = jest.fn(() => responses.shift()!());
  (FileSystem.createUploadTask as jest.Mock).mockImplementation(() => ({
    uploadAsync,
    cancelAsync: jest.fn(async () => undefined),
  }));
  return uploadAsync;
}

describe('course video upload recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUploadCache();
    netState.online = true;
    netState.listeners.clear();
    (AppState as unknown as { currentState: string }).currentState = 'active';
    storage.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: 'https://signed/1' }, error: null });
    storage.remove.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('never reuses a cached upload across an account switch', async () => {
    const scope = new AccountScopeManager();
    scope.transitionAccount('account-a');
    fakeUploadTask([async () => ({ status: 200 }), async () => ({ status: 200 })]);

    const first = await uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {}).promise;
    expect(first.ok).toBe(true);
    expect(FileSystem.createUploadTask).toHaveBeenCalledTimes(1);

    scope.transitionAccount('account-b');
    const second = await uploadCourseVideo({ courseId: 'c', lessonId: 'l', video, accountScope: scope }, () => {}).promise;
    expect(second.ok).toBe(true);
    expect(FileSystem.createUploadTask).toHaveBeenCalledTimes(2);
    if (first.ok && second.ok) expect(second.data.path).not.toBe(first.data.path);
  });

  it('waits for connectivity after a transport failure before retrying', async () => {
    jest.useFakeTimers();
    const uploadAsync = fakeUploadTask([
      async () => { throw new Error('socket hang up'); },
      async () => ({ status: 200 }),
    ]);
    const progress: number[] = [];

    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, (percent) => progress.push(percent));
    await jest.advanceTimersByTimeAsync(0);

    expect(uploadAsync).toHaveBeenCalledTimes(1);
    expect(recordNetworkFailure).toHaveBeenCalledTimes(1);
    expect(netState.listeners.size).toBe(1);

    netState.online = true;
    for (const listener of [...netState.listeners]) listener();
    await jest.advanceTimersByTimeAsync(2_000);

    const result = await handle.promise;
    expect(result.ok).toBe(true);
    expect(uploadAsync).toHaveBeenCalledTimes(2);
    expect(progress[progress.length - 1]).toBe(100);
  });

  it('honours cancel during the retry delay and does not poison the cache', async () => {
    jest.useFakeTimers();
    fakeUploadTask([
      async () => ({ status: 500 }),
      async () => ({ status: 200 }),
    ]);

    const handle = uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {});
    await jest.advanceTimersByTimeAsync(0);
    handle.cancel();
    await jest.advanceTimersByTimeAsync(2_000);

    const cancelled = await handle.promise;
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.error.causeCode).toBe('ABORT_ERR');

    const retried = await uploadCourseVideo({ courseId: 'c', lessonId: 'l', video }, () => {}).promise;
    expect(retried.ok).toBe(true);
    expect(FileSystem.createUploadTask).toHaveBeenCalledTimes(2);
  });
});
