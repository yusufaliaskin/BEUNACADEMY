/* eslint-disable import/first */
jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

const mockSecureStoreMap = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStoreMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStoreMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStoreMap.delete(key);
  }),
}));

import {
  createMemoryQuizDraftPort,
  createPersistentQuizDraftPort,
  type QuizDraftPort,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import type { QuizDraft } from '@/contracts/models';

const ACCOUNT = 'user-0000-0000-0000-000000000001';
const QUIZ_ID = 'quiz-0000-0000-0000-000000000001';
const ATTEMPT_ID = 'attempt-0000-0000-0000-000000000001';

const mockLocalStorageData = new Map<string, string>();

function installLocalStorage(): void {
  const storage = {
    getItem: (key: string) => mockLocalStorageData.get(key) ?? null,
    setItem: (key: string, value: string) => { mockLocalStorageData.set(key, value); },
    removeItem: (key: string) => { mockLocalStorageData.delete(key); },
    clear: () => mockLocalStorageData.clear(),
    key: (index: number) => Array.from(mockLocalStorageData.keys())[index] ?? null,
    get length() { return mockLocalStorageData.size; },
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
}

function makeDraft(overrides: Partial<QuizDraft> = {}): QuizDraft {
  return {
    accountId: ACCOUNT,
    quizId: QUIZ_ID,
    quizVersion: 1,
    clientAttemptId: ATTEMPT_ID,
    state: 'DRAFT',
    answers: {
      'q-1': { type: 'single', selectedOptionId: 'opt-a' },
    },
    updatedAt: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}

function runDraftPortSuite(label: string, factory: () => QuizDraftPort) {
  describe(label, () => {
    let port: QuizDraftPort;

    beforeEach(() => {
      mockLocalStorageData.clear();
      mockSecureStoreMap.clear();
      installLocalStorage();
      port = factory();
    });

    it('returns null when no draft exists', async () => {
      const result = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data).toBeNull();
    });

    it('saves and loads a draft', async () => {
      const draft = makeDraft();
      const saved = await port.saveDraft(draft);
      expect(saved.ok).toBe(true);

      const loaded = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        expect(loaded.data).not.toBeNull();
        expect(loaded.data!.quizId).toBe(QUIZ_ID);
        expect(loaded.data!.answers['q-1']).toEqual(draft.answers['q-1']);
      }
    });

    it('isolates drafts by quiz version', async () => {
      await port.saveDraft(makeDraft({ quizVersion: 1 }));
      await port.saveDraft(makeDraft({ quizVersion: 2, updatedAt: '2026-12-10T01:00:00Z' }));

      const v1 = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
      const v2 = await port.loadDraft(ACCOUNT, QUIZ_ID, 2);
      expect(v1.ok && v1.data?.updatedAt).toBe('2026-12-10T00:00:00Z');
      expect(v2.ok && v2.data?.updatedAt).toBe('2026-12-10T01:00:00Z');
    });

    it('clears a draft', async () => {
      await port.saveDraft(makeDraft());
      const cleared = await port.clearDraft(ACCOUNT, QUIZ_ID, 1);
      expect(cleared.ok).toBe(true);

      const loaded = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) expect(loaded.data).toBeNull();
    });

    it('overwrites a draft on re-save', async () => {
      await port.saveDraft(makeDraft());
      const updated = makeDraft({
        answers: {
          'q-1': { type: 'single', selectedOptionId: 'opt-a' },
          'q-2': { type: 'single', selectedOptionId: 'opt-b' },
        },
        updatedAt: '2026-12-10T00:01:00Z',
      });
      await port.saveDraft(updated);

      const loaded = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        expect(Object.keys(loaded.data!.answers)).toHaveLength(2);
      }
    });
  });
}

runDraftPortSuite('createMemoryQuizDraftPort', createMemoryQuizDraftPort);
runDraftPortSuite('createPersistentQuizDraftPort (web localStorage)', createPersistentQuizDraftPort);

describe('createPersistentQuizDraftPort rejects corrupt data', () => {
  beforeEach(() => {
    mockLocalStorageData.clear();
    mockSecureStoreMap.clear();
    installLocalStorage();
  });

  it('returns null for malformed stored JSON', async () => {
    const port = createPersistentQuizDraftPort();
    localStorage.setItem('beun.quiz.draft.v1.' + ACCOUNT + '.' + QUIZ_ID + '.v1', '{not valid json');

    const result = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toBeNull();
  });

  it('returns null for stored data that fails shape validation', async () => {
    const port = createPersistentQuizDraftPort();
    localStorage.setItem(
      'beun.quiz.draft.v1.' + ACCOUNT + '.' + QUIZ_ID + '.v1',
      JSON.stringify({ accountId: 'wrong', quizId: 'wrong' }),
    );

    const result = await port.loadDraft(ACCOUNT, QUIZ_ID, 1);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toBeNull();
  });
});
