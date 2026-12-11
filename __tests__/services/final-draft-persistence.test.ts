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

import { createSupabaseFinalPort } from '@/features/assessment/data/supabaseFinalPort';
import { createPersistentQuizDraftPort } from '@/features/assessment/data/supabaseAssessmentRepository';
import type { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';
import type { QuizDraft, UserId } from '@/contracts/models';

const ACCOUNT = 'user-0000-0000-0000-000000000001' as UserId;
const FINAL_ID = 'final-0000-0000-0000-000000000001' as never;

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
    quizId: FINAL_ID,
    quizVersion: 1,
    clientAttemptId: 'attempt-1' as never,
    state: 'DRAFT',
    answers: { 'q-1': { type: 'single', selectedOptionId: 'opt-a' } },
    updatedAt: '2026-12-10T00:00:00Z' as never,
    ...overrides,
  };
}

function stubExtras(): SupabaseAssessmentExtrasRepository {
  return {
    finalDetail: jest.fn(),
    startFinal: jest.fn(),
    submitFinal: jest.fn(),
    finalReceiptByAttempt: jest.fn(),
    myFinalAttempts: jest.fn(),
  } as unknown as SupabaseAssessmentExtrasRepository;
}

describe('createSupabaseFinalPort draft persistence', () => {
  beforeEach(() => {
    mockLocalStorageData.clear();
    mockSecureStoreMap.clear();
    installLocalStorage();
  });

  it('returns null when no draft port is provided', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
    });
    const result = await port.loadDraft?.(FINAL_ID, 1);
    expect(result?.ok).toBe(true);
    if (result?.ok) expect(result.data).toBeNull();
  });

  it('saves and loads a draft through the injected draft port', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
      draftPort: createPersistentQuizDraftPort(),
    });

    const draft = makeDraft();
    const saved = await port.saveDraft?.(draft);
    expect(saved?.ok).toBe(true);

    const loaded = await port.loadDraft?.(FINAL_ID, 1);
    expect(loaded?.ok).toBe(true);
    if (loaded?.ok) {
      expect(loaded.data).not.toBeNull();
      expect(loaded.data!.answers['q-1']).toEqual({ type: 'single', selectedOptionId: 'opt-a' });
    }
  });

  it('isolates drafts by final version', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
      draftPort: createPersistentQuizDraftPort(),
    });

    await port.saveDraft?.(makeDraft({ quizVersion: 1 }));
    await port.saveDraft?.(makeDraft({ quizVersion: 2, updatedAt: '2026-12-10T01:00:00Z' as never }));

    const v1 = await port.loadDraft?.(FINAL_ID, 1);
    const v2 = await port.loadDraft?.(FINAL_ID, 2);
    expect(v1?.ok && v1.data?.updatedAt).toBe('2026-12-10T00:00:00Z');
    expect(v2?.ok && v2.data?.updatedAt).toBe('2026-12-10T01:00:00Z');
  });

  it('clears the draft after submission', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
      draftPort: createPersistentQuizDraftPort(),
    });

    await port.saveDraft?.(makeDraft());
    const cleared = await port.clearDraft?.(FINAL_ID, 1);
    expect(cleared?.ok).toBe(true);

    const loaded = await port.loadDraft?.(FINAL_ID, 1);
    expect(loaded?.ok).toBe(true);
    if (loaded?.ok) expect(loaded.data).toBeNull();
  });

  it('does not leak drafts across accounts', async () => {
    const draftPort = createPersistentQuizDraftPort();
    const portA = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
      draftPort,
    });
    const portB = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: 'user-0000-0000-0000-000000000002' as UserId,
      draftPort,
    });

    await portA.saveDraft?.(makeDraft());

    const loadedByB = await portB.loadDraft?.(FINAL_ID, 1);
    expect(loadedByB?.ok).toBe(true);
    if (loadedByB?.ok) expect(loadedByB.data).toBeNull();
  });

  it('saveDraft is a no-op when no draft port is provided', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
    });
    const draft = makeDraft();
    const saved = await port.saveDraft?.(draft);
    expect(saved?.ok).toBe(true);
    if (saved?.ok) expect(saved.data).toEqual(draft);
  });

  it('rejects saving a draft that belongs to a different account', async () => {
    const draftPort = createPersistentQuizDraftPort();
    const save = jest.spyOn(draftPort, 'saveDraft');
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
      draftPort,
    });

    const rejected = await port.saveDraft?.(makeDraft({ accountId: 'user-0000-0000-0000-000000000002' as UserId }));
    expect(rejected?.ok).toBe(false);
    if (rejected && !rejected.ok) expect(rejected.error.causeCode).toBe('42501');
    expect(save).not.toHaveBeenCalled();
  });

  it('clearDraft is a no-op when no draft port is provided', async () => {
    const port = createSupabaseFinalPort({
      extras: stubExtras(),
      courseId: 'course-1',
      accountId: ACCOUNT,
    });
    const cleared = await port.clearDraft?.(FINAL_ID, 1);
    expect(cleared?.ok).toBe(true);
  });
});
