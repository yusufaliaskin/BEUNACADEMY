/* eslint-disable import/first */
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import { createMemorySqliteAdapter } from '@/lib/offline';
import { createOfflineSyncRuntime } from '@/features/offline/data/offlineSyncService';
import { createSqliteQuizDraftPort } from '@/features/assessment/data/supabaseAssessmentRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import type { QuizDraft } from '@/contracts/models';

const mockSecureStore = SecureStore as unknown as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
};

function makeDraft(accountId: string, answer = 'A'): QuizDraft {
  return {
    accountId: accountId as never,
    quizId: 'quiz-1' as never,
    quizVersion: 1,
    clientAttemptId: `att-${accountId}`,
    answers: { q1: { kind: 'single', optionId: answer } },
    submittedReceipt: null,
    status: 'editing',
    updatedAt: '2026-12-15T00:00:00.000Z' as never,
  } as unknown as QuizDraft;
}

beforeEach(() => {
  mockSecureStore.getItemAsync.mockReset().mockResolvedValue(null);
  mockSecureStore.setItemAsync.mockReset().mockResolvedValue(undefined);
  mockSecureStore.deleteItemAsync.mockReset().mockResolvedValue(undefined);
});

test('(a) migrates legacy SecureStore draft to SQLite and deletes legacy key only after SQLite save succeeds', async () => {
  const adapter = createMemorySqliteAdapter();
  const runtime = await createOfflineSyncRuntime({
    adapter,
    getClient: () => ({ ok: true, data: { rpc: jest.fn() } as never }),
    getActiveAccountId: () => 'user-a',
  });
  const legacy = makeDraft('user-a', 'legacy-opt');
  mockSecureStore.getItemAsync.mockResolvedValue(JSON.stringify(legacy));

  // If SQLite write fails, legacy key must NOT be deleted.
  adapter.setFailWrites(true);
  const port = createSqliteQuizDraftPort({ getDraftStore: async () => runtime.draftStore });
  const failedLoad = await port.loadDraft('user-a' as never, 'quiz-1' as never, 1);
  expect(failedLoad.ok).toBe(false);
  expect(mockSecureStore.deleteItemAsync).not.toHaveBeenCalled();

  // Once SQLite recovers, migration succeeds and deletes the legacy key.
  adapter.setFailWrites(false);
  const okLoad = await port.loadDraft('user-a' as never, 'quiz-1' as never, 1);
  expect(okLoad.ok && okLoad.data).toEqual(legacy);
  expect(mockSecureStore.deleteItemAsync).toHaveBeenCalledTimes(1);
});

test('(b) SQLite write failure surfaces DRAFT_NOT_PERSISTED', async () => {
  const adapter = createMemorySqliteAdapter();
  const runtime = await createOfflineSyncRuntime({
    adapter,
    getClient: () => ({ ok: true, data: { rpc: jest.fn() } as never }),
    getActiveAccountId: () => 'user-a',
  });
  const port = createSqliteQuizDraftPort({ getDraftStore: async () => runtime.draftStore });
  adapter.setFailWrites(true);
  const res = await port.saveDraft(makeDraft('user-a'));
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    name: 'AppError',
    causeCode: 'DRAFT_NOT_PERSISTED',
    messageKey: 'assessment.draftNotPersisted',
  });
});

test('(c & d) account switch isolates drafts & outbox ops, and re-login drains only active account ops', async () => {
  const adapter = createMemorySqliteAdapter();
  const scope = new AccountScopeManager();
  scope.transitionAccount('user-a');
  const rpc = jest.fn().mockResolvedValue({ data: { id: 'n1', revision: 2 }, error: null });

  const runtime = await createOfflineSyncRuntime({
    adapter,
    getClient: () => ({ ok: true, data: { rpc } as never }),
    getActiveAccountId: () => scope.getAccountId(),
  });
  const port = createSqliteQuizDraftPort({ getDraftStore: async () => runtime.draftStore });

  await port.saveDraft(makeDraft('user-a', 'opt-a'));
  await runtime.outbox.enqueue({
    operationId: 'op-a',
    accountId: 'user-a',
    operationType: 'api_save_learning_note_v2',
    entityKey: 'lesson-a',
    payload: { lessonId: 'lesson-a', courseId: 'c1', body: 'A' },
  });

  // Switch to user-b: user-a's draft and outbox op are frozen, never deleted or executed.
  scope.transitionAccount('user-b');
  expect(await port.loadDraft('user-b' as never, 'quiz-1' as never, 1)).toEqual({ ok: true, data: null });
  const drainB = await runtime.syncRunner.drainOnce('foreground');
  expect(drainB.confirmed).toBe(0);
  expect(rpc).not.toHaveBeenCalled();

  // Re-login user-a: draft is intact and queued op drains cleanly.
  scope.transitionAccount('user-a');
  const recovered = await port.loadDraft('user-a' as never, 'quiz-1' as never, 1);
  expect(recovered.ok && recovered.data?.answers).toEqual({ q1: { kind: 'single', optionId: 'opt-a' } });
  const drainA = await runtime.syncRunner.drainOnce('foreground');
  expect(drainA.confirmed).toBe(1);
  expect(rpc).toHaveBeenCalledTimes(1);
});
