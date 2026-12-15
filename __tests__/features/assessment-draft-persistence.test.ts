/* eslint-disable import/first */
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import { createPersistentQuizDraftPort } from '@/features/assessment/data/supabaseAssessmentRepository';
import type { QuizDraft } from '@/contracts/models';

const mockSecureStore = SecureStore as unknown as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
};

const sampleDraft: QuizDraft = {
  accountId: 'user-1' as never,
  quizId: 'quiz-1' as never,
  quizVersion: 1,
  clientAttemptId: 'att-1',
  answers: {},
  submittedReceipt: null,
  status: 'editing',
  updatedAt: '2026-12-15T00:00:00.000Z' as never,
} as unknown as QuizDraft;

beforeEach(() => {
  mockSecureStore.getItemAsync.mockReset();
  mockSecureStore.setItemAsync.mockReset();
  mockSecureStore.deleteItemAsync.mockReset();
});

test('persists and loads a valid draft', async () => {
  let stored: string | null = null;
  mockSecureStore.setItemAsync.mockImplementation(async (_k: string, v: string) => { stored = v; });
  mockSecureStore.getItemAsync.mockImplementation(async () => stored);
  mockSecureStore.deleteItemAsync.mockImplementation(async () => { stored = null; });

  const port = createPersistentQuizDraftPort();
  const saved = await port.saveDraft(sampleDraft);
  expect(saved.ok).toBe(true);
  const loaded = await port.loadDraft(sampleDraft.accountId, sampleDraft.quizId, sampleDraft.quizVersion);
  expect(loaded.ok && loaded.data).toEqual(sampleDraft);
  const cleared = await port.clearDraft(sampleDraft.accountId, sampleDraft.quizId, sampleDraft.quizVersion);
  expect(cleared.ok).toBe(true);
});

test('saveDraft returns DRAFT_NOT_PERSISTED AppError when SecureStore.setItemAsync throws', async () => {
  mockSecureStore.setItemAsync.mockRejectedValue(new Error('disk full / keychain locked'));
  const port = createPersistentQuizDraftPort();
  const res = await port.saveDraft(sampleDraft);
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    name: 'AppError',
    code: 'UNKNOWN',
    messageKey: 'assessment.draftNotPersisted',
    causeCode: 'DRAFT_NOT_PERSISTED',
    retryable: true,
  });
});

test('loadDraft returns DRAFT_READ_FAILED AppError when SecureStore.getItemAsync throws', async () => {
  mockSecureStore.getItemAsync.mockRejectedValue(new Error('keychain unavailable'));
  const port = createPersistentQuizDraftPort();
  const res = await port.loadDraft(sampleDraft.accountId, sampleDraft.quizId, sampleDraft.quizVersion);
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    name: 'AppError',
    causeCode: 'DRAFT_READ_FAILED',
    messageKey: 'assessment.draftReadFailed',
  });
});

test('loadDraft returns ok(null) when stored JSON is malformed (safe ignore)', async () => {
  mockSecureStore.getItemAsync.mockResolvedValue('{not-valid-json');
  const port = createPersistentQuizDraftPort();
  const res = await port.loadDraft(sampleDraft.accountId, sampleDraft.quizId, sampleDraft.quizVersion);
  expect(res).toEqual({ ok: true, data: null });
});

test('clearDraft returns DRAFT_CLEAR_FAILED AppError when SecureStore.deleteItemAsync throws', async () => {
  mockSecureStore.deleteItemAsync.mockRejectedValue(new Error('delete failed'));
  const port = createPersistentQuizDraftPort();
  const res = await port.clearDraft(sampleDraft.accountId, sampleDraft.quizId, sampleDraft.quizVersion);
  expect(res.ok).toBe(false);
  expect(!res.ok && res.error).toMatchObject({
    name: 'AppError',
    causeCode: 'DRAFT_CLEAR_FAILED',
    messageKey: 'assessment.draftClearFailed',
  });
});
