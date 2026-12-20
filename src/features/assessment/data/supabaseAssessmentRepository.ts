import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import type { DurableDraftStore } from '@/lib/offline';
import { migrateLegacyAssessmentDraftToSqlite } from '@/features/offline/data/offlineSyncService';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  ClientAttemptId,
  ImageRegionPrompt,
  PublicOptionDto,
  PublicQuestionDto,
  QuestionGradingOutcome,
  QuizAnswerPayload,
  QuizDetailDto,
  QuizDraft,
  QuizId,
  Sha256Hex,
  SubmitQuizOutcome,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository, SyncOutboxPort } from '@/contracts/repositories';
import type { Database, Json, Tables } from '@/data/supabase/database.types';
import {
  canonicalizeAnswersMap,
  computeQuizRequestHash,
} from '@/features/assessment/domain/canonicalHash';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

/** Injectable durable draft persistence port. */
export interface QuizDraftPort {
  loadDraft(accountId: UserId, quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>>;
  saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>>;
  clearDraft(accountId: UserId, quizId: QuizId, quizVersion: number): Promise<Result<void>>;
}

export function createMemoryQuizDraftPort(): QuizDraftPort {
  const store = new Map<string, QuizDraft>();
  const keyOf = (accountId: UserId, quizId: QuizId, quizVersion: number) =>
    `${accountId}::${quizId}::v${quizVersion}`;
  return {
    async loadDraft(accountId, quizId, quizVersion) {
      return ok(store.get(keyOf(accountId, quizId, quizVersion)) ?? null);
    },
    async saveDraft(draft) {
      store.set(keyOf(draft.accountId, draft.quizId, draft.quizVersion), draft);
      return ok(draft);
    },
    async clearDraft(accountId, quizId, quizVersion) {
      store.delete(keyOf(accountId, quizId, quizVersion));
      return ok(undefined);
    },
  };
}

const DRAFT_KEY_PREFIX = 'beun.quiz.draft.v1';

function draftStorageKey(accountId: UserId, quizId: QuizId, quizVersion: number): string {
  return `${DRAFT_KEY_PREFIX}.${accountId}.${quizId}.v${quizVersion}`;
}

function webLocalStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function draftStorageError(
  messageKey: string,
  safeMessage: string,
  causeCode: string,
): AppError {
  return new AppError({
    code: 'UNKNOWN',
    messageKey,
    safeMessage,
    retryable: true,
    causeCode,
  });
}

function loadSecureStore(): typeof import('expo-secure-store') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

async function readDraftJson(key: string): Promise<Result<unknown | null>> {
  if (Platform.OS === 'web') {
    try {
      const raw = webLocalStorage()?.getItem(key) ?? null;
      return ok(raw ? safeJsonParse(raw) : null);
    } catch {
      return err(
        draftStorageError(
          'assessment.draftReadFailed',
          'Yerel sınav taslağı okunamadı.',
          'DRAFT_READ_FAILED',
        ),
      );
    }
  }
  try {
    const SecureStore = loadSecureStore();
    const raw = await SecureStore.getItemAsync(key);
    return ok(raw ? safeJsonParse(raw) : null);
  } catch {
    return err(
      draftStorageError(
        'assessment.draftReadFailed',
        'Yerel sınav taslağı okunamadı.',
        'DRAFT_READ_FAILED',
      ),
    );
  }
}

async function writeDraftJson(key: string, value: unknown): Promise<Result<void>> {
  const serialized = JSON.stringify(value);
  if (Platform.OS === 'web') {
    try {
      webLocalStorage()?.setItem(key, serialized);
      return ok(undefined);
    } catch {
      return err(
        draftStorageError(
          'assessment.draftNotPersisted',
          'Sınav taslağı yerel depolamaya kaydedilemedi.',
          'DRAFT_NOT_PERSISTED',
        ),
      );
    }
  }
  try {
    const SecureStore = loadSecureStore();
    await SecureStore.setItemAsync(key, serialized);
    return ok(undefined);
  } catch {
    return err(
      draftStorageError(
        'assessment.draftNotPersisted',
        'Sınav taslağı yerel depolamaya kaydedilemedi.',
        'DRAFT_NOT_PERSISTED',
      ),
    );
  }
}

async function removeDraftKey(key: string): Promise<Result<void>> {
  if (Platform.OS === 'web') {
    try {
      webLocalStorage()?.removeItem(key);
      return ok(undefined);
    } catch {
      return err(
        draftStorageError(
          'assessment.draftClearFailed',
          'Yerel sınav taslağı temizlenemedi.',
          'DRAFT_CLEAR_FAILED',
        ),
      );
    }
  }
  try {
    const SecureStore = loadSecureStore();
    await SecureStore.deleteItemAsync(key);
    return ok(undefined);
  } catch {
    return err(
      draftStorageError(
        'assessment.draftClearFailed',
        'Yerel sınav taslağı temizlenemedi.',
        'DRAFT_CLEAR_FAILED',
      ),
    );
  }
}

function safeJsonParse(raw: string): unknown | null {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isQuizDraft(value: unknown): value is QuizDraft {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.accountId === 'string'
    && typeof record.quizId === 'string'
    && typeof record.quizVersion === 'number'
    && typeof record.clientAttemptId === 'string'
    && record.answers !== undefined;
}

export interface SqliteQuizDraftPortOptions {
  readonly getDraftStore: () => Promise<DurableDraftStore>;
  readonly draftType?: 'quiz' | 'final';
}

function sqliteDraftEntityId(quizId: QuizId, quizVersion: number): string {
  return `${quizId}:v${quizVersion}`;
}

/**
 * OFF3 durable SQLite draft port with one-time idempotent migration from legacy SecureStore/localStorage.
 * Preserves account isolation (never deletes other accounts' drafts) and surfaces write/quarantine errors.
 */
export function createSqliteQuizDraftPort(options: SqliteQuizDraftPortOptions): QuizDraftPort {
  const draftType = options.draftType ?? 'quiz';
  return {
    async loadDraft(accountId, quizId, quizVersion) {
      const entityId = sqliteDraftEntityId(quizId, quizVersion);
      const legacyKey = draftStorageKey(accountId, quizId, quizVersion);
      try {
        const draftStore = await options.getDraftStore();
        await migrateLegacyAssessmentDraftToSqlite({
          draftStore,
          accountId,
          draftType,
          entityId,
          readLegacyJson: async () => {
            const legacyRes = await readDraftJson(legacyKey);
            return legacyRes.ok && isQuizDraft(legacyRes.data) ? legacyRes.data : null;
          },
          removeLegacyKey: async () => {
            await removeDraftKey(legacyKey);
          },
        });
        const loaded = await draftStore.loadDraft(accountId, draftType, entityId);
        if (loaded.status === 'missing') return ok(null);
        if (loaded.status === 'quarantined') {
          return err(
            draftStorageError(
              'assessment.draftQuarantined',
              'Bozuk veya uyumsuz sınav taslağı güvenli biçimde karantinaya alındı.',
              'DRAFT_QUARANTINED',
            ),
          );
        }
        const parsed = loaded.draft.payload;
        if (!isQuizDraft(parsed)) return ok(null);
        if (parsed.accountId !== accountId || parsed.quizId !== quizId || parsed.quizVersion !== quizVersion) {
          return ok(null);
        }
        return ok(parsed);
      } catch {
        return err(
          draftStorageError(
            'assessment.draftReadFailed',
            'Yerel sınav taslağı okunamadı.',
            'DRAFT_READ_FAILED',
          ),
        );
      }
    },
    async saveDraft(draft) {
      try {
        const draftStore = await options.getDraftStore();
        await draftStore.saveDraft({
          accountId: draft.accountId,
          draftType,
          entityId: sqliteDraftEntityId(draft.quizId, draft.quizVersion),
          schemaVersion: 1,
          payload: draft,
        });
        return ok(draft);
      } catch {
        return err(
          draftStorageError(
            'assessment.draftNotPersisted',
            'Sınav taslağı yerel depolamaya kaydedilemedi.',
            'DRAFT_NOT_PERSISTED',
          ),
        );
      }
    },
    async clearDraft(accountId, quizId, quizVersion) {
      try {
        const draftStore = await options.getDraftStore();
        await draftStore.deleteDraft(accountId, draftType, sqliteDraftEntityId(quizId, quizVersion));
        await removeDraftKey(draftStorageKey(accountId, quizId, quizVersion));
        return ok(undefined);
      } catch {
        return err(
          draftStorageError(
            'assessment.draftClearFailed',
            'Yerel sınav taslağı temizlenemedi.',
            'DRAFT_CLEAR_FAILED',
          ),
        );
      }
    },
  };
}

/**
 * Persistent draft port: uses OFF3 durable SQLite when `getDraftStore` is provided (native),
 * falling back to SecureStore/localStorage when omitted (web or legacy unit tests).
 */
export function createPersistentQuizDraftPort(options?: SqliteQuizDraftPortOptions): QuizDraftPort {
  if (options?.getDraftStore) {
    return createSqliteQuizDraftPort(options);
  }
  return {
    async loadDraft(accountId, quizId, quizVersion) {
      const readRes = await readDraftJson(draftStorageKey(accountId, quizId, quizVersion));
      if (!readRes.ok) return readRes;
      const parsed = readRes.data;
      if (!isQuizDraft(parsed)) return ok(null);
      if (parsed.accountId !== accountId || parsed.quizId !== quizId || parsed.quizVersion !== quizVersion) {
        return ok(null);
      }
      return ok(parsed);
    },
    async saveDraft(draft) {
      const writeRes = await writeDraftJson(draftStorageKey(draft.accountId, draft.quizId, draft.quizVersion), draft);
      if (!writeRes.ok) return writeRes;
      return ok(draft);
    },
    async clearDraft(accountId, quizId, quizVersion) {
      return removeDraftKey(draftStorageKey(accountId, quizId, quizVersion));
    },
  };
}

export interface SupabaseAssessmentRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly draftPort?: QuizDraftPort;
  readonly outbox?: SyncOutboxPort;
}

function asRecord(value: Json | unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function mapImageRegions(rawRegions: unknown): readonly ImageRegionPrompt[] {
  if (!Array.isArray(rawRegions)) return [];
  const regions: ImageRegionPrompt[] = [];
  for (const item of rawRegions) {
    const obj = asRecord(item);
    if (
      typeof obj.regionId === 'string' &&
      typeof obj.label === 'string' &&
      (obj.shape === 'rect' || obj.shape === 'circle') &&
      typeof obj.xNorm === 'number' &&
      typeof obj.yNorm === 'number' &&
      typeof obj.widthNorm === 'number' &&
      typeof obj.heightNorm === 'number'
    ) {
      regions.push({
        regionId: obj.regionId,
        label: obj.label,
        shape: obj.shape,
        xNorm: obj.xNorm,
        yNorm: obj.yNorm,
        widthNorm: obj.widthNorm,
        heightNorm: obj.heightNorm,
      });
    }
  }
  return regions;
}

export function mapSharedQuizError(error: unknown): AppError {
  const message = error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message ?? '')
    : '';
  if (message.includes('ENROLLMENT_REQUIRED')) {
    return new AppError({
      code: 'FORBIDDEN', messageKey: 'quiz.enrollmentRequired',
      safeMessage: 'Bu sınava girmek için kursa kayıtlı olmanız gerekiyor.', causeCode: 'ENROLLMENT_REQUIRED',
    });
  }
  if (message.includes('AUTH_REQUIRED')) {
    return new AppError({
      code: 'AUTH_REQUIRED', messageKey: 'error.authRequired',
      safeMessage: 'Sınav için oturum açmanız gerekiyor.', causeCode: '28000',
    });
  }
  if (message.includes('QUIZ_NOT_AVAILABLE') || message.includes('QUIZ_NOT_FOUND')) {
    return new AppError({
      code: 'NOT_FOUND', messageKey: 'quiz.notFound',
      safeMessage: 'Sınav bulunamadı veya yayında değil.', causeCode: 'quiz_not_found',
    });
  }
  if (message.includes('TIME_EXPIRED')) {
    return new AppError({
      code: 'CONFLICT', messageKey: 'quiz.timeExpired',
      safeMessage: 'Sınav süresi doldu.', retryable: false, causeCode: 'TIME_EXPIRED',
    });
  }
  if (message.includes('ATTEMPT_COMPLETED')) {
    return new AppError({
      code: 'CONFLICT', messageKey: 'quiz.attemptLocked',
      safeMessage: 'Gönderilmiş bir denemenin yanıtları değiştirilemez.', retryable: false,
      causeCode: 'attempt_payload_locked',
    });
  }
  return mapSupabaseError(error);
}

function normalizeQuestionType(
  rawType: Tables<'questions'>['type'],
): PublicQuestionDto['type'] {
  if (rawType === 'multi') return 'multiple';
  if (rawType === 'truefalse') return 'boolean';
  return rawType as never;
}

type PublicQuestionRow = Pick<
  Tables<'questions'>,
  'id' | 'quiz_id' | 'type' | 'prompt' | 'payload_json' | 'points' | 'position'
>;

function mapPublicQuestion(
  row: PublicQuestionRow,
  quizVersion: number,
  options: readonly PublicOptionDto[],
): PublicQuestionDto {
  const payload = asRecord(row.payload_json);
  const canonicalType = normalizeQuestionType(row.type);
  const base = {
    id: row.id,
    quizId: row.quiz_id,
    quizVersion,
    prompt: row.prompt,
    points: row.points,
    position: row.position,
  };

  switch (canonicalType) {
    case 'single':
      return { ...base, type: 'single', options };
    case 'boolean':
      return { ...base, type: 'boolean', options };
    case 'multiple': {
      const minRaw = typeof payload.minSelections === 'number' ? Math.trunc(payload.minSelections) : 1;
      const maxRaw =
        typeof payload.maxSelections === 'number'
          ? Math.trunc(payload.maxSelections)
          : Math.max(1, options.length);
      const minSelections = Math.max(1, minRaw);
      const maxSelections = Math.max(minSelections, maxRaw);
      return {
        ...base,
        type: 'multiple',
        options,
        minSelections,
        maxSelections,
      };
    }
    case 'fill':
      return {
        ...base,
        type: 'fill',
        placeholder: typeof payload.placeholder === 'string' ? payload.placeholder : null,
        maxLength:
          typeof payload.maxLength === 'number' && payload.maxLength > 0
            ? Math.trunc(payload.maxLength)
            : 500,
        caseSensitive: Boolean(payload.caseSensitive),
        normalizationPolicyVersion: 'tr-nfc-v1',
      };
    case 'ordering':
      return {
        ...base,
        type: 'ordering',
        items: options,
      };
    case 'matching':
      return {
        ...base,
        type: 'matching',
        prompts: options,
        targetLabels: asStringArray(payload.matchOptions),
      };
    case 'image': {
      const selectionMode = payload.selectionMode === 'point' ? 'point' : 'region';
      const safeImageUrl =
        sanitizeMediaUri(typeof payload.imageUrl === 'string' ? payload.imageUrl : null) ?? '';
      return {
        ...base,
        type: 'image',
        imageUrl: safeImageUrl,
        imageAlt: typeof payload.imageAlt === 'string' ? payload.imageAlt : '',
        aspectRatio:
          typeof payload.aspectRatio === 'number' && payload.aspectRatio > 0
            ? payload.aspectRatio
            : 16 / 9,
        selectionMode,
        regions: selectionMode === 'region' ? mapImageRegions(payload.regions) : [],
      };
    }
  }
}

type QuizBridgeRpcDatabase = { public: {
  Tables: Record<never, never>;
  Views: Record<never, never>;
  Functions: {
    api_quiz_detail: { Args: { p_quiz: string }; Returns: unknown };
    api_quiz_start: { Args: { p_quiz: string; p_client_attempt: string | null }; Returns: unknown };
    api_quiz_submit: { Args: { p_attempt: string; p_answers: Json | null }; Returns: unknown };
    api_quiz_receipt_by_client: { Args: { p_client_attempt: string }; Returns: unknown };
  };
} };

function bridgeRpc(client: SupabaseClient<Database>): SupabaseClient<QuizBridgeRpcDatabase> {
  return client as unknown as SupabaseClient<QuizBridgeRpcDatabase>;
}

/** Legacy RPCs exist only for the local PGlite/SQLite harnesses. Production never falls back. */

/** Maps the mobile canonical answer payload to the shared api_quiz_* response shape. */
export function toSharedQuizResponses(
  answers: Readonly<Record<string, QuizAnswerPayload>>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [questionId, answer] of Object.entries(answers)) {
    switch (answer.type) {
      case 'single':
      case 'boolean':
        out[questionId] = { optionId: answer.selectedOptionId };
        break;
      case 'multiple':
        out[questionId] = { optionIds: answer.selectedOptionIds };
        break;
      case 'fill':
        out[questionId] = { text: answer.text };
        break;
      case 'ordering':
        out[questionId] = { order: answer.orderedOptionIds };
        break;
      case 'matching':
        out[questionId] = { matches: answer.pairs };
        break;
      case 'image': {
        const selection = answer.selection as { regionId?: string; mode?: string };
        out[questionId] = selection.regionId ? { regionId: selection.regionId } : {};
        break;
      }
    }
  }
  return out;
}

export interface SharedQuizAttemptInfo {
  readonly accountId: UserId;
  readonly clientAttemptId: ClientAttemptId;
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly requestHash: Sha256Hex;
}

export function buildSharedReceipt(raw: unknown, info: SharedQuizAttemptInfo): VerifiedQuizReceipt | null {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!obj) return null;
  const attemptId = typeof obj.attemptId === 'string' ? obj.attemptId : null;
  if (!attemptId) return null;
  const review = Array.isArray(obj.review) ? obj.review : [];
  const entries = review.map((entry) => (entry && typeof entry === 'object' && !Array.isArray(entry)
    ? entry as Record<string, unknown> : null));
  const valid = entries.every((entry) => entry && typeof entry.questionId === 'string' && entry.questionId.length > 0 &&
    typeof entry.isCorrect === 'boolean') && new Set(entries.map((entry) => entry?.questionId)).size === entries.length;
  const outcomes = (valid ? entries as Record<string, unknown>[] : [])
    .map((entry) => ({
      questionId: String(entry.questionId ?? '') as QuestionGradingOutcome['questionId'],
      correct: entry.isCorrect === true,
      pointsAwarded: typeof entry.pointsAwarded === 'number' ? entry.pointsAwarded : 0,
      maxPoints: typeof entry.points === 'number' ? entry.points : 0,
      explanation: typeof entry.explanation === 'string' ? entry.explanation : null,
    }));
  const passed = obj.passed === true;
  return {
    attemptId,
    clientAttemptId: info.clientAttemptId,
    accountId: info.accountId,
    quizId: info.quizId,
    quizVersion: info.quizVersion,
    requestHash: info.requestHash,
    score: typeof obj.score === 'number' ? obj.score : 0,
    maxScore: typeof obj.maxScore === 'number' ? obj.maxScore : 0,
    percent: typeof obj.percent === 'number' ? obj.percent : 0,
    passPercent: typeof obj.passPercent === 'number' ? obj.passPercent : 70,
    passed,
    xpAwarded: 0,
    lessonCompleted: Boolean(passed && typeof obj.lessonId === 'string' && obj.lessonId.length > 0),
    verifiedAt: typeof obj.completedAt === 'string' ? obj.completedAt : new Date().toISOString(),
    outcomes,
  };
}

export function mapSharedQuestionList(
  rawQuestions: unknown,
  quizVersion: number,
  fallbackQuizId: string,
): PublicQuestionDto[] {
  const questionRows = Array.isArray(rawQuestions) ? rawQuestions : [];
  return questionRows
    .map((entry) => (entry && typeof entry === 'object' ? entry as Record<string, unknown> : null))
    .filter((entry): entry is Record<string, unknown> => Boolean(entry))
    .map((entry) => {
      const options = Array.isArray(entry.options) ? entry.options : [];
      return mapPublicQuestion(
        {
          id: String(entry.id ?? ''),
          quiz_id: String(entry.quizId ?? fallbackQuizId),
          type: String(entry.type ?? 'single'),
          prompt: String(entry.prompt ?? ''),
          payload_json: entry.payload ?? {},
          points: typeof entry.points === 'number' ? entry.points : 10,
          position: typeof entry.position === 'number' ? entry.position : 0,
        } as PublicQuestionRow,
        quizVersion,
        options.map((option) => {
          const row = option as Record<string, unknown>;
          return {
            id: String(row.id ?? ''),
            questionId: String(row.questionId ?? row.question_id ?? entry.id ?? ''),
            label: String(row.label ?? ''),
            position: typeof row.position === 'number' ? row.position : 0,
          };
        }),
      );
    });
}

export function mapSharedQuizDetail(raw: unknown): QuizDetailDto | null {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!obj || typeof obj.id !== 'string') return null;
  const version = typeof obj.quizVersion === 'number' ? obj.quizVersion : 1;
  const questions = mapSharedQuestionList(obj.questions, version, String(obj.id));
  return {
    quiz: {
      id: obj.id,
      lessonId: typeof obj.lessonId === 'string' ? obj.lessonId : null,
      courseId: String(obj.courseId ?? ''),
      title: String(obj.title ?? ''),
      description: typeof obj.description === 'string' ? obj.description : null,
      version,
      questionCount: typeof obj.questionCount === 'number' ? obj.questionCount : questions.length,
      timeLimitSeconds: typeof obj.timeLimitSeconds === 'number' ? obj.timeLimitSeconds : null,
      passPercent: typeof obj.passPercent === 'number' ? obj.passPercent : 70,
      xpReward: typeof obj.xpReward === 'number' ? obj.xpReward : 0,
      position: typeof obj.position === 'number' ? obj.position : 0,
    },
    questions,
  };
}

/**
 * Supabase-backed AssessmentRepository enforcing zero answer-key exposure,
 * legacy Web question-type normalization, durable draft persistence, double-tap
 * coalescing, altered-payload rejection, and lost-response receipt replay.
 */
export class SupabaseAssessmentRepository implements AssessmentRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly draftPort: QuizDraftPort;
  private readonly outbox?: SyncOutboxPort;

  private readonly inFlightSubmissions = new Map<
    string,
    { readonly requestHash: string; readonly promise: Promise<Result<SubmitQuizOutcome>> }
  >();
  private readonly verifiedSubmissions = new Map<
    string,
    { readonly requestHash: string; readonly outcome: SubmitQuizOutcome }
  >();

  constructor(options: SupabaseAssessmentRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.draftPort = options.draftPort ?? createMemoryQuizDraftPort();
    this.outbox = options.outbox;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.injectedClient) {
      return ok(this.injectedClient);
    }
    return getSupabaseClient();
  }

  private isStale(epoch: number, signal: AbortSignal): boolean {
    return signal.aborted || epoch !== this.accountScope.getEpoch();
  }

  private abortedResult<T>(): Result<T> {
    return err(
      new AppError({
        code: 'NETWORK',
        messageKey: 'error.aborted',
        safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
        retryable: false,
        causeCode: 'ABORT_ERR',
      }),
    );
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<UserId>> {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return err(mapSupabaseError(error));
    }
    const uid = data.session?.user?.id ?? null;
    if (!uid) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Sınav işlemleri için oturum açmanız gerekiyor.',
          retryable: false,
          causeCode: '28000',
        }),
      );
    }
    return ok(uid);
  }

  async getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>> {
    if (!quizId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.idRequired',
          safeMessage: 'Sınav kimliği gereklidir.',
          causeCode: 'QUIZ_ID_EMPTY',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();

    try {
      // Shared contract reader: meta + questions + public options in one SECURITY DEFINER call.
      const bridge = await bridgeRpc(client).rpc('api_quiz_detail', { p_quiz: quizId });
      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (bridge.error) {
        const mapped = mapSharedQuizError(bridge.error);
        logSafeError(mapped);
        return err(mapped);
      }
      const detail = mapSharedQuizDetail(bridge.data);
      if (!detail) {
        return err(new AppError({
          code: 'UNKNOWN', messageKey: 'quiz.invalidDetail',
          safeMessage: 'Sınav içeriği doğrulanamadı.', causeCode: 'INVALID_QUIZ_DETAIL',
        }));
      }
      return ok(detail);
    } catch (caught) {
      if (this.isStale(epoch, signal)) return this.abortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak okumak için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return this.draftPort.loadDraft(accountId, quizId, quizVersion);
  }

  async saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak kaydetmek için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    if (draft.accountId !== accountId) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Farklı bir hesaba ait taslak kaydedilemez.',
          causeCode: '42501',
        }),
      );
    }
    return this.draftPort.saveDraft(draft);
  }

  async clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>> {
    const accountId = this.accountScope.getAccountId();
    if (!accountId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Taslak temizlemek için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return this.draftPort.clearDraft(accountId, quizId, quizVersion);
  }

  async submitQuiz(submission: CanonicalQuizSubmission): Promise<Result<SubmitQuizOutcome>> {
    if (!submission.clientAttemptId.trim() || !submission.requestHash.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.invalidSubmissionKey',
          safeMessage: 'Deneme kimliği ve doğrulama özeti gereklidir.',
          causeCode: 'invalid_client_attempt_id',
        }),
      );
    }

    const expectedHash = computeQuizRequestHash({
      quizId: submission.quizId,
      quizVersion: submission.quizVersion,
      answers: submission.answers,
    });
    if (expectedHash !== submission.requestHash) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'quiz.hashMismatch',
          safeMessage: 'Sınav gönderim özeti doğrulanamadı.',
          causeCode: 'payload_mismatch',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    const accountId = userRes.data;
    if (submission.accountId !== accountId) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'error.forbidden',
          safeMessage: 'Oturum sahibi ile deneme hesabı eşleşmiyor.',
          causeCode: '42501',
        }),
      );
    }

    const attemptKey = `${accountId}::${submission.clientAttemptId}`;
    const cachedVerified = this.verifiedSubmissions.get(attemptKey);
    if (cachedVerified) {
      if (cachedVerified.requestHash !== submission.requestHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'quiz.payloadConflict',
            safeMessage: 'Aynı deneme kimliği farklı yanıtlarla gönderilemez.',
            retryable: false,
            causeCode: 'attempt_payload_conflict',
          }),
        );
      }
      return ok(cachedVerified.outcome);
    }

    const inFlight = this.inFlightSubmissions.get(attemptKey);
    if (inFlight) {
      if (inFlight.requestHash !== submission.requestHash) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'quiz.payloadConflict',
            safeMessage: 'Aynı deneme kimliği farklı yanıtlarla gönderilemez.',
            retryable: false,
            causeCode: 'attempt_payload_conflict',
          }),
        );
      }
      return inFlight.promise;
    }

    const canonicalAnswers = canonicalizeAnswersMap(submission.answers);
    const promise = (async (): Promise<Result<SubmitQuizOutcome>> => {
      try {
        // Shared contract: idempotent start by clientAttemptId, then server-authoritative submit.
        const bridge = bridgeRpc(client);
        const startRes = await bridge.rpc('api_quiz_start', {
          p_quiz: submission.quizId,
          p_client_attempt: submission.clientAttemptId,
        });
        if (this.isStale(epoch, signal)) return this.abortedResult();
        if (startRes.error) {
          throw mapSharedQuizError(startRes.error);
        }
        const started = asRecord(startRes.data);
        if (typeof started.id !== 'string') {
          return err(new AppError({
            code: 'UNKNOWN', messageKey: 'quiz.invalidAttempt',
            safeMessage: 'Sınav denemesi başlatılamadı.', causeCode: 'INVALID_ATTEMPT_SHAPE',
          }));
        }
        const { data, error } = await bridge.rpc('api_quiz_submit', {
          p_attempt: started.id,
          p_answers: toSharedQuizResponses(canonicalAnswers as unknown as Record<string, QuizAnswerPayload>) as unknown as Json,
        });

        if (this.isStale(epoch, signal)) return this.abortedResult();

        if (error) {
          const mapped = mapSupabaseError(error);
          if ((mapped.code === 'NETWORK' || mapped.code === 'UNKNOWN') && this.outbox) {
            await this.outbox.enqueue({
              operationId: submission.clientAttemptId,
              accountId,
              entityId: submission.quizId,
              kind: 'quiz_submit',
              payload: submission,
              payloadHash: submission.requestHash,
              revision: submission.quizVersion,
            });
          }
          logSafeError(mapped);
          return err(mapped);
        }

        const receipt = buildSharedReceipt(data, {
          accountId,
          clientAttemptId: submission.clientAttemptId,
          quizId: submission.quizId,
          quizVersion: submission.quizVersion,
          requestHash: submission.requestHash,
        });
        if (!receipt) {
          return err(
            new AppError({
              code: 'UNKNOWN',
              messageKey: 'quiz.invalidReceipt',
              safeMessage: 'Sunucu doğrulama belgesi geçersiz.',
              causeCode: 'INVALID_RECEIPT_SHAPE',
            }),
          );
        }
        const outcome: SubmitQuizOutcome = { status: 'VERIFIED', receipt };
        this.verifiedSubmissions.set(attemptKey, {
          requestHash: submission.requestHash,
          outcome,
        });
        return ok(outcome);
      } catch (caught) {
        const mapped = mapSupabaseError(caught);
        if ((mapped.code === 'NETWORK' || mapped.code === 'UNKNOWN') && this.outbox) {
          await this.outbox.enqueue({
            operationId: submission.clientAttemptId,
            accountId,
            entityId: submission.quizId,
            kind: 'quiz_submit',
            payload: submission,
            payloadHash: submission.requestHash,
            revision: submission.quizVersion,
          });
        }
        logSafeError(mapped);
        return err(mapped);
      } finally {
        this.inFlightSubmissions.delete(attemptKey);
      }
    })();

    this.inFlightSubmissions.set(attemptKey, {
      requestHash: submission.requestHash,
      promise,
    });
    return promise;
  }

  async readReceipt(clientAttemptId: ClientAttemptId): Promise<Result<VerifiedQuizReceipt | null>> {
    if (!clientAttemptId.trim()) {
      return ok(null);
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const epoch = this.accountScope.getEpoch();
    const signal = this.accountScope.getAbortSignal();
    const userRes = await this.requireUserId(client);
    if (!userRes.ok) return userRes;
    if (this.isStale(epoch, signal)) return this.abortedResult();

    try {
      const { data, error } = await bridgeRpc(client).rpc('api_quiz_receipt_by_client', {
        p_client_attempt: clientAttemptId,
      });

      if (this.isStale(epoch, signal)) return this.abortedResult();
      if (error) {
        const mapped = mapSharedQuizError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      if (data === null || data === undefined) {
        return ok(null);
      }

      const envelope = asRecord(data);
      const receipt = buildSharedReceipt(envelope.result, {
        accountId: userRes.data,
        clientAttemptId,
        quizId: typeof envelope.quizId === 'string' ? (envelope.quizId as QuizId) : ('' as QuizId),
        quizVersion: typeof envelope.quizVersion === 'number' ? envelope.quizVersion : 1,
        requestHash: '' as Sha256Hex,
      });
      if (!receipt || receipt.accountId !== userRes.data) {
        return ok(null);
      }

      return ok(receipt);
    } catch (caught) {
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
