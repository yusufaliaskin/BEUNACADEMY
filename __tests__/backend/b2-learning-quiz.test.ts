import crypto from 'node:crypto';
import React from 'react';
import { Text } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, act, waitFor } from '@testing-library/react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  CanonicalQuizSubmission,
  OutboxEnqueueInput,
  OutboxRecord,
  PublicQuestionDto,
  QuizAnswerPayload,
  QuizDetailDto,
  QuizDraft,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { SyncOutboxPort } from '@/contracts/repositories';
import { AccountScopeManager } from '@/services/auth/accountScope';
import {
  isSafeMediaUri,
  parseLessonBlock,
  resolveLastLessonId,
  sanitizeLessonBlocks,
} from '@/features/learning/domain/lessonContent';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';
import {
  computeQuizRequestHash,
  normalizeTurkishAnswer,
  seededShuffle,
  sha256Hex,
} from '@/features/assessment/domain/canonicalHash';
import {
  validateQuestionAnswer,
  validateQuizSubmissionAnswers,
} from '@/features/assessment/domain/questionValidator';
import {
  applySubmitFailure,
  applyVerifiedReceipt,
  clearAttemptAnswer,
  createAttemptSnapshot,
  lockAttemptForSubmit,
  retryAttemptFromError,
  setAttemptAnswer,
  startNewAttempt,
} from '@/features/assessment/domain/attemptStateMachine';
import {
  SupabaseAssessmentRepository,
  type QuizDraftPort,
} from '@/features/assessment/data/supabaseAssessmentRepository';
import {
  SupabaseGamificationRepository,
  getIsoWeekBoundsInTimezone,
} from '@/features/gamification/data/supabaseGamificationRepository';
import { useVideoCheckpoint } from '@/features/learning/hooks/useLearning';
import { useQuizAttempt } from '@/features/assessment/hooks/useAssessment';
import { useProgressSummary } from '@/features/gamification/hooks/useGamification';

/* -------------------------------------------------------------------------- */
/* Test Fixtures & In-Memory Helpers                                          */
/* -------------------------------------------------------------------------- */

function buildSampleQuiz(version = 1): QuizDetailDto {
  const questions: PublicQuestionDto[] = [
    {
      id: 'q-single',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'single',
      prompt: 'Tek seçim sorusu',
      points: 10,
      position: 1,
      options: [
        { id: 'opt-s1', questionId: 'q-single', label: 'A', position: 1 },
        { id: 'opt-s2', questionId: 'q-single', label: 'B', position: 2 },
      ],
    },
    {
      id: 'q-multiple',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'multiple',
      prompt: 'Çoklu seçim sorusu',
      points: 15,
      position: 2,
      minSelections: 2,
      maxSelections: 2,
      options: [
        { id: 'opt-m1', questionId: 'q-multiple', label: 'M1', position: 1 },
        { id: 'opt-m2', questionId: 'q-multiple', label: 'M2', position: 2 },
        { id: 'opt-m3', questionId: 'q-multiple', label: 'M3', position: 3 },
      ],
    },
    {
      id: 'q-boolean',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'boolean',
      prompt: 'Doğru/Yanlış sorusu',
      points: 10,
      position: 3,
      options: [
        { id: 'opt-b1', questionId: 'q-boolean', label: 'Doğru', position: 1 },
        { id: 'opt-b2', questionId: 'q-boolean', label: 'Yanlış', position: 2 },
      ],
    },
    {
      id: 'q-fill',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'fill',
      prompt: 'Boşluk doldurma',
      points: 10,
      position: 4,
      placeholder: 'Cevabınız',
      maxLength: 50,
      caseSensitive: false,
      normalizationPolicyVersion: 'tr-nfc-v1',
    },
    {
      id: 'q-ordering',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'ordering',
      prompt: 'Sıralama sorusu',
      points: 15,
      position: 5,
      items: [
        { id: 'opt-o1', questionId: 'q-ordering', label: 'Birinci', position: 1 },
        { id: 'opt-o2', questionId: 'q-ordering', label: 'İkinci', position: 2 },
        { id: 'opt-o3', questionId: 'q-ordering', label: 'Üçüncü', position: 3 },
      ],
    },
    {
      id: 'q-matching',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'matching',
      prompt: 'Eşleştirme sorusu',
      points: 15,
      position: 6,
      prompts: [
        { id: 'opt-p1', questionId: 'q-matching', label: 'Kavram 1', position: 1 },
        { id: 'opt-p2', questionId: 'q-matching', label: 'Kavram 2', position: 2 },
      ],
      targetLabels: ['Tanım A', 'Tanım B'],
    },
    {
      id: 'q-image-region',
      quizId: 'quiz-1',
      quizVersion: version,
      type: 'image',
      prompt: 'Bölge seçin',
      points: 15,
      position: 7,
      imageUrl: 'lesson-media/course-1/diagram.png',
      imageAlt: 'Diyagram',
      aspectRatio: 1.5,
      selectionMode: 'region',
      regions: [
        {
          regionId: 'reg-1',
          label: 'Girdi',
          shape: 'rect',
          xNorm: 0.1,
          yNorm: 0.2,
          widthNorm: 0.2,
          heightNorm: 0.4,
        },
        {
          regionId: 'reg-2',
          label: 'Çıktı',
          shape: 'circle',
          xNorm: 0.7,
          yNorm: 0.2,
          widthNorm: 0.2,
          heightNorm: 0.4,
        },
      ],
    },
  ];

  return {
    quiz: {
      id: 'quiz-1',
      lessonId: 'lesson-1',
      courseId: 'course-1',
      title: 'Test Sınavı',
      description: null,
      version,
      questionCount: questions.length,
      timeLimitSeconds: 600,
      passPercent: 70,
      xpReward: 50,
      position: 1,
    },
    questions,
  };
}

function buildValidAnswers(): Record<string, QuizAnswerPayload> {
  return {
    'q-single': { type: 'single', selectedOptionId: 'opt-s1' },
    'q-multiple': { type: 'multiple', selectedOptionIds: ['opt-m2', 'opt-m1'] },
    'q-boolean': { type: 'boolean', selectedOptionId: 'opt-b1' },
    'q-fill': { type: 'fill', text: 'İstanbul' },
    'q-ordering': { type: 'ordering', orderedOptionIds: ['opt-o1', 'opt-o2', 'opt-o3'] },
    'q-matching': {
      type: 'matching',
      pairs: { 'opt-p2': 'Tanım B', 'opt-p1': 'Tanım A' },
    },
    'q-image-region': {
      type: 'image',
      selection: { kind: 'region', regionId: 'reg-1' },
    },
  };
}

function createMemoryDraftPort(): QuizDraftPort & { store: Map<string, QuizDraft> } {
  const store = new Map<string, QuizDraft>();
  const keyOf = (accountId: string, quizId: string, quizVersion: number) =>
    `${accountId}::${quizId}::v${quizVersion}`;
  return {
    store,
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

function createMemoryOutbox(): SyncOutboxPort & { records: OutboxRecord[] } {
  const records: OutboxRecord[] = [];
  return {
    records,
    async enqueue<TPayload>(input: OutboxEnqueueInput<TPayload>): Promise<Result<OutboxRecord<TPayload>>> {
      const rec: OutboxRecord<TPayload> = {
        operationId: input.operationId,
        accountId: input.accountId,
        entityId: input.entityId,
        kind: input.kind,
        payload: input.payload,
        payloadHash: input.payloadHash,
        revision: input.revision,
        createdAt: '2026-11-26T12:00:00Z',
        status: 'PENDING',
        attemptCount: 0,
        nextRetryAt: null,
        lastErrorCode: null,
        dependsOnOperationId: input.dependsOnOperationId ?? null,
      };
      records.push(rec);
      return ok(rec);
    },
    async claimNextBatch() {
      return ok([]);
    },
    async recoverStaleInFlight() {
      return ok(0);
    },
    async markVerified() {
      return ok(undefined);
    },
    async markRetryable() {
      return ok(undefined);
    },
    async markConflict() {
      return ok(undefined);
    },
    async markTerminal() {
      return ok(undefined);
    },
    async getStatusSnapshot(accountId) {
      return ok({
        accountId,
        pendingCount: records.filter((r) => r.accountId === accountId && r.status === 'PENDING').length,
        inFlightCount: 0,
        conflictCount: 0,
        terminalErrorCount: 0,
        lastSyncedAt: null,
      });
    },
    async purgeAccountOutbox() {
      return ok(undefined);
    },
  };
}

describe('B2 — Learning, Video/Notes, 7-Type Quiz Assessment & Server-Authoritative XP Engine', () => {
  /* ------------------------------------------------------------------------ */
  /* 1. LessonContent Safe Blocks, URI Filtering & resolveLastLessonId        */
  /* ------------------------------------------------------------------------ */
  describe('lessonContent safe blocks & resolveLastLessonId', () => {
    it('blocks javascript:, data:, vbscript:, protocol-relative, and obfuscated URIs', () => {
      expect(isSafeMediaUri('https://cdn.beun.edu.tr/video.mp4')).toBe(true);
      expect(isSafeMediaUri('lesson-media/course-1/guide.pdf')).toBe(true);
      expect(isSafeMediaUri('javascript:alert(1)')).toBe(false);
      expect(isSafeMediaUri('  JaVaScRiPt:alert(1)')).toBe(false);
      expect(isSafeMediaUri('java\tscript:alert(1)')).toBe(false);
      expect(isSafeMediaUri('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(isSafeMediaUri('vbscript:msgbox(1)')).toBe(false);
      expect(isSafeMediaUri('//evil.com/payload.png')).toBe(false);
      expect(isSafeMediaUri('https://evil.com/\\bypass')).toBe(false);
    });

    it('validates known LessonBlock types, strips unsafe URIs, and falls back unknown blocks safely', () => {
      const blocks = sanitizeLessonBlocks([
        {
          id: 'b-3',
          lesson_id: 'l-1',
          position: 3,
          type: 'future_interactive_3d',
          payload_json: { secret: 'ignored' },
        },
        {
          id: 'b-2',
          lesson_id: 'l-1',
          position: 2,
          type: 'image',
          payload_json: { src: 'javascript:alert(1)', alt: 'xss' },
        },
        {
          id: 'b-1',
          lesson_id: 'l-1',
          position: 1,
          type: 'video',
          payload_json: {
            provider: 'native',
            videoId: 'vid-1',
            uri: 'data:text/html;base64,PHNjcmlwdD4=',
            caption: 'Ders videosu',
          },
        },
        {
          id: 'b-4',
          lesson_id: 'l-1',
          position: 4,
          type: 'steps',
          payload_json: { steps: [{ title: 'Adım 1', description: 'Açıklama' }] },
        },
      ]);

      expect(blocks.map((b) => b.id)).toEqual(['b-1', 'b-2', 'b-3', 'b-4']);
      expect(blocks[0]).toMatchObject({ type: 'video', uri: null, videoId: 'vid-1' });
      expect(blocks[1]).toEqual({
        id: 'b-2',
        lessonId: 'l-1',
        position: 2,
        type: 'unknown',
        rawType: 'image',
      });
      expect(blocks[2]).toEqual({
        id: 'b-3',
        lessonId: 'l-1',
        position: 3,
        type: 'unknown',
        rawType: 'future_interactive_3d',
      });
      expect(blocks[3]).toMatchObject({
        type: 'steps',
        steps: [{ title: 'Adım 1', description: 'Açıklama' }],
      });

      const safeImg = parseLessonBlock({
        id: 'b-5',
        lesson_id: 'l-1',
        position: 5,
        type: 'image',
        payload_json: { src: 'https://cdn.beun.edu.tr/img.webp', alt: 'Şema', caption: null },
      });
      expect(safeImg).toMatchObject({
        type: 'image',
        src: 'https://cdn.beun.edu.tr/img.webp',
        alt: 'Şema',
      });
    });

    it('resolves lastLessonId with fallback when deleted or locked', () => {
      const modules = [
        {
          lessons: [
            { id: 'l-1', locked: false },
            { id: 'l-2', locked: true },
            { id: 'l-3', locked: false },
          ],
        },
        {
          lessons: [{ id: 'l-4', locked: false }],
        },
      ];

      expect(resolveLastLessonId(modules, 'l-1')).toBe('l-1');
      // Locked lastLessonId falls back to next accessible lesson
      expect(resolveLastLessonId(modules, 'l-2')).toBe('l-3');
      // Deleted lastLessonId falls back to first accessible incomplete lesson
      expect(
        resolveLastLessonId(modules, 'deleted-lesson', { completedLessonIds: ['l-1'] }),
      ).toBe('l-3');
      expect(resolveLastLessonId([], 'l-1')).toBeNull();
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 2. LearningRepository: Video Checkpoint vs Completion, Stale Rev, Notes  */
  /* ------------------------------------------------------------------------ */
  describe('SupabaseLearningRepository', () => {
    it('marks lesson started via mark_lesson_started_v2 returning LessonProgress with server revision', async () => {
      const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'mark_lesson_started_v2') {
          return {
            data: {
              id: 'lp-start-1',
              profile_id: 'user-a',
              lesson_id: args.p_lesson_id,
              course_id: 'course-1',
              status: 'in_progress',
              progress_percent: 0,
              position_seconds: 0,
              revision: 1,
              operation_id: args.p_operation_id,
              started_at: '2026-11-26T10:00:00Z',
              completed_at: null,
              last_position_json: null,
              updated_at: '2026-11-26T10:00:00Z',
            },
            error: null,
          };
        }
        return { data: null, error: null };
      });

      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        rpc: rpcMock,
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseLearningRepository({ client: mockClient, accountScope: scope });

      const started = await repo.markLessonStarted({
        lessonId: 'lesson-1',
        operationId: 'op-start-1',
      });
      expect(started.ok).toBe(true);
      expect(rpcMock).toHaveBeenCalledWith('mark_lesson_started_v2', {
        p_lesson_id: 'lesson-1',
        p_operation_id: 'op-start-1',
      });
      if (started.ok) {
        expect(started.data.revision).toBe(1);
        expect(started.data.status).toBe('in_progress');
        expect(started.data.lessonId).toBe('lesson-1');
      }

      // Same operationId + different lessonId -> CONFLICT
      const conflict = await repo.markLessonStarted({
        lessonId: 'lesson-2',
        operationId: 'op-start-1',
      });
      expect(conflict.ok).toBe(false);
      if (!conflict.ok) {
        expect(conflict.error.code).toBe('CONFLICT');
      }
    });

    it('keeps saveVideoPosition separate from completion and ignores stale out-of-order responses', async () => {
      let resolveFirst!: (val: unknown) => void;
      let callCount = 0;

      const rpcMock = jest.fn((fn: string, args: Record<string, unknown>) => {
        if (fn === 'save_video_position_v2') {
          callCount += 1;
          if (callCount === 1) {
            return new Promise((resolve) => {
              resolveFirst = resolve;
            });
          }
          return Promise.resolve({
            data: {
              id: 'lp-1',
              profile_id: 'user-a',
              lesson_id: args.p_lesson_id,
              course_id: 'course-1',
              status: 'in_progress',
              progress_percent: 0,
              position_seconds: args.p_position_seconds,
              revision: args.p_revision,
              operation_id: null,
              started_at: '2026-11-26T10:00:00Z',
              completed_at: null,
              last_position_json: null,
              updated_at: '2026-11-26T10:02:00Z',
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        rpc: rpcMock,
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseLearningRepository({ client: mockClient, accountScope: scope });

      // Start revision 1 (slow network), then revision 2 (fast network)
      const p1 = repo.saveVideoPosition({ lessonId: 'lesson-1', positionSeconds: 20, revision: 1 });
      const p2 = repo.saveVideoPosition({ lessonId: 'lesson-1', positionSeconds: 95, revision: 2 });

      const r2 = await p2;
      expect(r2.ok).toBe(true);
      if (r2.ok) {
        expect(r2.data.positionSeconds).toBe(95);
        expect(r2.data.revision).toBe(2);
      }

      // Now slow revision 1 resolves with old position 20 — must NOT overwrite revision 2!
      resolveFirst({
        data: {
          id: 'lp-1',
          profile_id: 'user-a',
          lesson_id: 'lesson-1',
          course_id: 'course-1',
          status: 'in_progress',
          progress_percent: 0,
          position_seconds: 20,
          revision: 1,
          operation_id: null,
          started_at: '2026-11-26T10:00:00Z',
          completed_at: null,
          last_position_json: null,
          updated_at: '2026-11-26T10:01:00Z',
        },
        error: null,
      });

      const r1 = await p1;
      expect(r1.ok).toBe(true);
      if (r1.ok) {
        expect(r1.data.revision).toBe(2);
        expect(r1.data.positionSeconds).toBe(95);
      }
      // complete_lesson_v2 must never be called by video checkpoints
      expect(rpcMock).not.toHaveBeenCalledWith('complete_lesson_v2', expect.anything());
    });

    it('completes lesson idempotently via complete_lesson_v2 and maps quiz_required error', async () => {
      const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'complete_lesson_v2' && args.p_lesson_id === 'lesson-view') {
          return {
            data: {
              courseProgress: {
                id: 'cp-1',
                profileId: 'user-a',
                courseId: 'course-1',
                percent: 50,
                completedLessons: 1,
                totalLessons: 2,
                completedModules: 0,
                totalModules: 1,
                lastLessonId: 'lesson-view',
                lastActivityAt: '2026-11-26T12:00:00Z',
                completedAt: null,
              },
              xpAwarded: 15,
              courseXpAwarded: 0,
              alreadyCompleted: false,
              currentStreak: 1,
            },
            error: null,
          };
        }
        return {
          data: null,
          error: { code: '42501', message: 'quiz_required' },
        };
      });

      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        rpc: rpcMock,
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseLearningRepository({ client: mockClient, accountScope: scope });

      const [c1, c2] = await Promise.all([
        repo.completeLesson({ lessonId: 'lesson-view', operationId: 'op-comp-1' }),
        repo.completeLesson({ lessonId: 'lesson-view', operationId: 'op-comp-1' }),
      ]);

      expect(c1.ok).toBe(true);
      expect(c2.ok).toBe(true);
      expect(rpcMock).toHaveBeenCalledTimes(1);

      const quizReq = await repo.completeLesson({
        lessonId: 'lesson-quiz',
        operationId: 'op-comp-2',
      });
      expect(quizReq.ok).toBe(false);
      if (!quizReq.ok) {
        expect(quizReq.error.code).toBe('FORBIDDEN');
      }
    });

    it('handles notes CRUD with revision conflicts, tombstone deletion, and offline outbox queueing', async () => {
      type NoteRow = Database['public']['Tables']['learning_notes']['Row'];
      const noteRows: NoteRow[] = [
        {
          id: 'note-1',
          profile_id: 'user-a',
          lesson_id: 'lesson-1',
          body: 'İlk not',
          revision: 1,
          operation_id: 'op-n0',
          deleted_at: null,
          created_at: '2026-11-26T10:00:00Z',
          updated_at: '2026-11-26T10:00:00Z',
        },
        {
          id: 'note-deleted',
          profile_id: 'user-a',
          lesson_id: 'lesson-1',
          body: 'Silinmiş not',
          revision: 2,
          operation_id: 'op-del-0',
          deleted_at: '2026-11-26T10:05:00Z',
          created_at: '2026-11-26T10:00:00Z',
          updated_at: '2026-11-26T10:05:00Z',
        },
      ];

      let simulateNetworkFail = false;

      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        from: jest.fn((table: string) => {
          if (table !== 'learning_notes') {
            throw new Error(`Unexpected table ${table}`);
          }
          const filters: Record<string, unknown> = {};
          const builder = {
            select: () => builder,
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return builder;
            },
            is: (col: string, val: unknown) => {
              filters[col] = val;
              return builder;
            },
            order: async () => {
              const filtered = noteRows.filter(
                (r) =>
                  r.profile_id === filters.profile_id &&
                  r.lesson_id === filters.lesson_id &&
                  (filters.deleted_at === null ? r.deleted_at === null : true),
              );
              return { data: filtered, error: null };
            },
            maybeSingle: async () => {
              const row = noteRows.find((r) => {
                if (filters.id && r.id !== filters.id) return false;
                if (filters.profile_id && r.profile_id !== filters.profile_id) return false;
                if (filters.operation_id && r.operation_id !== filters.operation_id) return false;
                return true;
              });
              return { data: row ?? null, error: null };
            },
            update: (patch: Partial<NoteRow>) => {
              const uFilters: Record<string, unknown> = {};
              const uBuilder = {
                eq: (col: string, val: unknown) => {
                  uFilters[col] = val;
                  return uBuilder;
                },
                is: (col: string, val: unknown) => {
                  uFilters[col] = val;
                  return uBuilder;
                },
                select: () => ({
                  maybeSingle: async () => {
                    if (simulateNetworkFail) {
                      throw new TypeError('Network request failed');
                    }
                    const target = noteRows.find(
                      (r) =>
                        r.id === uFilters.id &&
                        r.profile_id === uFilters.profile_id &&
                        r.revision === uFilters.revision &&
                        (uFilters.deleted_at === null ? r.deleted_at === null : true),
                    );
                    if (!target) return { data: null, error: null };
                    Object.assign(target, patch, { updated_at: '2026-11-26T11:00:00Z' });
                    return { data: { ...target }, error: null };
                  },
                }),
              };
              return uBuilder;
            },
          };
          return builder;
        }),
      } as unknown as SupabaseClient<Database>;

      const outbox = createMemoryOutbox();
      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseLearningRepository({
        client: mockClient,
        accountScope: scope,
        outbox,
      });

      const listRes = await repo.listNotes('lesson-1');
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        expect(listRes.data).toHaveLength(1);
        expect(listRes.data[0]?.id).toBe('note-1');
      }

      // Stale revision returns CONFLICT
      const conflictRes = await repo.saveNote({
        noteId: 'note-1',
        lessonId: 'lesson-1',
        body: 'Çakışan güncelleme',
        expectedRevision: 99,
        operationId: 'op-conflict',
      });
      expect(conflictRes.ok).toBe(false);
      if (!conflictRes.ok) expect(conflictRes.error.code).toBe('CONFLICT');

      // Valid update bumps revision
      const savedRes = await repo.saveNote({
        noteId: 'note-1',
        lessonId: 'lesson-1',
        body: 'Güncel not',
        expectedRevision: 1,
        operationId: 'op-save-1',
      });
      expect(savedRes.ok).toBe(true);
      if (savedRes.ok) {
        expect(savedRes.data.revision).toBe(2);
        expect(savedRes.data.body).toBe('Güncel not');
      }

      // Offline network error queues tombstone delete in outbox -> PENDING
      simulateNetworkFail = true;
      const offlineDel = await repo.deleteNote({
        noteId: 'note-1',
        expectedRevision: 2,
        operationId: 'op-del-offline',
      });
      expect(offlineDel.ok).toBe(false);
      if (!offlineDel.ok) expect(offlineDel.error.code).toBe('PENDING');
      expect(outbox.records).toHaveLength(1);
      expect(outbox.records[0]?.kind).toBe('note_delete');

      const persistenceError = new AppError({ code: 'UNKNOWN', messageKey: 'storage.full', safeMessage: 'Depolama dolu', causeCode: 'SQLITE_FULL' });
      const failedRepo = new SupabaseLearningRepository({
        client: mockClient,
        accountScope: scope,
        outbox: { ...outbox, enqueue: async () => err(persistenceError) },
      });
      const failedDelete = await failedRepo.deleteNote({ noteId: 'note-1', expectedRevision: 2, operationId: 'op-full' });
      expect(failedDelete.ok).toBe(false);
      if (!failedDelete.ok) expect(failedDelete.error.causeCode).toBe('SQLITE_FULL');
      const failedSave = await failedRepo.saveNote({ noteId: 'note-1', lessonId: 'lesson-1', body: 'Yeni', expectedRevision: 2, operationId: 'op-full-save' });
      expect(failedSave.ok).toBe(false);
      if (!failedSave.ok) expect(failedSave.error.causeCode).toBe('SQLITE_FULL');

      // Online tombstone delete sets deleted_at and excludes from listNotes
      simulateNetworkFail = false;
      const onlineDel = await repo.deleteNote({
        noteId: 'note-1',
        expectedRevision: 2,
        operationId: 'op-del-online',
      });
      expect(onlineDel.ok).toBe(true);
      const afterDelList = await repo.listNotes('lesson-1');
      expect(afterDelList.ok).toBe(true);
      if (afterDelList.ok) expect(afterDelList.data).toHaveLength(0);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 3. Turkish tr-nfc-v1, Canonical SHA-256 & seededShuffle                  */
  /* ------------------------------------------------------------------------ */
  describe('canonicalHash, Turkish normalization & seededShuffle', () => {
    it('normalizes Turkish İ/I and NFC whitespace per tr-nfc-v1', () => {
      expect(normalizeTurkishAnswer('  İSTANBUL   ', false)).toBe('istanbul');
      expect(normalizeTurkishAnswer('IĞDIR', false)).toBe('ığdır');
      expect(normalizeTurkishAnswer('I\u0307ZMİR', false)).toBe('izmir');
      expect(normalizeTurkishAnswer('  Çok   İyi  ', true)).toBe('Çok İyi');
    });

    it('matches Node crypto SHA-256 and produces order-independent hash for multiple/matching', () => {
      const expectedNodeHash = crypto.createHash('sha256').update('beun-academy', 'utf8').digest('hex');
      expect(sha256Hex('beun-academy')).toBe(expectedNodeHash);

      const ansA: Record<string, QuizAnswerPayload> = {
        'q-multiple': { type: 'multiple', selectedOptionIds: ['opt-m2', 'opt-m1'] },
        'q-matching': { type: 'matching', pairs: { b: '2', a: '1' } },
      };
      const ansB: Record<string, QuizAnswerPayload> = {
        'q-matching': { type: 'matching', pairs: { a: '1', b: '2' } },
        'q-multiple': { type: 'multiple', selectedOptionIds: ['opt-m1', 'opt-m2'] },
      };
      const ansDiff: Record<string, QuizAnswerPayload> = {
        'q-matching': { type: 'matching', pairs: { a: '2', b: '1' } },
        'q-multiple': { type: 'multiple', selectedOptionIds: ['opt-m1', 'opt-m2'] },
      };

      const hA = computeQuizRequestHash({ quizId: 'quiz-1', quizVersion: 1, answers: ansA });
      const hB = computeQuizRequestHash({ quizId: 'quiz-1', quizVersion: 1, answers: ansB });
      const hDiff = computeQuizRequestHash({ quizId: 'quiz-1', quizVersion: 1, answers: ansDiff });

      expect(hA).toMatch(/^[0-9a-f]{64}$/);
      expect(hA).toBe(hB);
      expect(hA).not.toBe(hDiff);
    });

    it('shuffles ordering items deterministically per questionId without mutating input', () => {
      const items = [1, 2, 3, 4, 5, 6];
      const s1 = seededShuffle(items, 'q-ordering-1');
      const s2 = seededShuffle(items, 'q-ordering-1');
      const sOther = seededShuffle(items, 'q-ordering-2');

      expect(items).toEqual([1, 2, 3, 4, 5, 6]);
      expect(s1).toEqual(s2);
      expect([...s1].sort()).toEqual(items);
      expect(s1).not.toEqual(sOther);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 4. Seven-Type Question Validator (Zero Client Scoring)                   */
  /* ------------------------------------------------------------------------ */
  describe('7-type questionValidator', () => {
    it('validates all 7 question types and rejects invalid inputs without scoring', () => {
      const quiz = buildSampleQuiz(1);
      const answers = buildValidAnswers();

      const validAll = validateQuizSubmissionAnswers(quiz, answers);
      expect(validAll.ok).toBe(true);

      // Invalid single option
      const badSingle = validateQuestionAnswer(quiz.questions[0]!, {
        type: 'single',
        selectedOptionId: 'non-existent',
      });
      expect(badSingle.ok).toBe(false);

      // Invalid multiple bounds / duplicate
      const badMultBounds = validateQuestionAnswer(quiz.questions[1]!, {
        type: 'multiple',
        selectedOptionIds: ['opt-m1'],
      });
      expect(badMultBounds.ok).toBe(false);
      const badMultDup = validateQuestionAnswer(quiz.questions[1]!, {
        type: 'multiple',
        selectedOptionIds: ['opt-m1', 'opt-m1'],
      });
      expect(badMultDup.ok).toBe(false);

      // Invalid fill (empty or exceeds maxLength)
      const badFillEmpty = validateQuestionAnswer(quiz.questions[3]!, {
        type: 'fill',
        text: '   ',
      });
      expect(badFillEmpty.ok).toBe(false);
      const badFillLong = validateQuestionAnswer(quiz.questions[3]!, {
        type: 'fill',
        text: 'a'.repeat(51),
      });
      expect(badFillLong.ok).toBe(false);

      // Invalid ordering (incomplete permutation)
      const badOrder = validateQuestionAnswer(quiz.questions[4]!, {
        type: 'ordering',
        orderedOptionIds: ['opt-o1', 'opt-o2', 'opt-o2'],
      });
      expect(badOrder.ok).toBe(false);

      // Invalid matching (target not in targetLabels)
      const badMatch = validateQuestionAnswer(quiz.questions[5]!, {
        type: 'matching',
        pairs: { 'opt-p1': 'Tanım A', 'opt-p2': 'Hacked Target' },
      });
      expect(badMatch.ok).toBe(false);

      // Invalid image region
      const badRegion = validateQuestionAnswer(quiz.questions[6]!, {
        type: 'image',
        selection: { kind: 'region', regionId: 'reg-missing' },
      });
      expect(badRegion.ok).toBe(false);

      // Point mode image bounds [0..1]
      const pointQuestion: PublicQuestionDto = {
        id: 'q-image-point',
        quizId: 'quiz-1',
        quizVersion: 1,
        type: 'image',
        prompt: 'Nokta seçin',
        points: 10,
        position: 8,
        imageUrl: 'lesson-media/course-1/img.png',
        imageAlt: 'Harita',
        aspectRatio: 1,
        selectionMode: 'point',
        regions: [],
      };
      expect(
        validateQuestionAnswer(pointQuestion, {
          type: 'image',
          selection: { kind: 'point', xNorm: 0.5, yNorm: 0.75 },
        }).ok,
      ).toBe(true);
      expect(
        validateQuestionAnswer(pointQuestion, {
          type: 'image',
          selection: { kind: 'point', xNorm: 1.05, yNorm: 0.5 },
        }).ok,
      ).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 5. Attempt State Machine                                                 */
  /* ------------------------------------------------------------------------ */
  describe('attemptStateMachine', () => {
    it('transitions DRAFT -> READY -> SUBMITTING -> PENDING_REMOTE -> VERIFIED and locks payload', () => {
      const quiz = buildSampleQuiz(1);
      const validAnswers = buildValidAnswers();

      let snap = createAttemptSnapshot({
        accountId: 'user-a',
        quiz,
        clientAttemptId: 'attempt-1',
      });
      expect(snap.state).toBe('DRAFT');

      // Populate all answers
      for (const [qId, ans] of Object.entries(validAnswers)) {
        const res = setAttemptAnswer(snap, quiz, qId, ans);
        expect(res.ok).toBe(true);
        if (res.ok) snap = res.data;
      }
      expect(snap.state).toBe('READY');

      // Deleting an answer returns to DRAFT
      const cleared = clearAttemptAnswer(snap, quiz, 'q-single');
      expect(cleared.ok).toBe(true);
      if (cleared.ok) {
        expect(cleared.data.state).toBe('DRAFT');
        expect(cleared.data.answers['q-single']).toBeUndefined();
        snap = cleared.data;
      }
      const readded = setAttemptAnswer(snap, quiz, 'q-single', validAnswers['q-single']!);
      expect(readded.ok).toBe(true);
      if (readded.ok) snap = readded.data;
      expect(snap.state).toBe('READY');

      // Lock for submit
      const lockRes = lockAttemptForSubmit(snap, quiz);
      expect(lockRes.ok).toBe(true);
      if (!lockRes.ok) throw new Error('Expected lock success');
      snap = lockRes.data.snapshot;
      const submission = lockRes.data.submission;
      expect(snap.state).toBe('SUBMITTING');
      expect(submission.clientAttemptId).toBe('attempt-1');

      // Attempting to mutate answers while locked is rejected with CONFLICT
      const mutateWhileLocked = setAttemptAnswer(snap, quiz, 'q-fill', {
        type: 'fill',
        text: 'Ankara',
      });
      expect(mutateWhileLocked.ok).toBe(false);
      if (!mutateWhileLocked.ok) expect(mutateWhileLocked.error.code).toBe('CONFLICT');

      // Timeout/network failure moves SUBMITTING -> PENDING_REMOTE preserving clientAttemptId
      snap = applySubmitFailure(
        snap,
        new AppError({
          code: 'UNKNOWN',
          messageKey: 'error.unknown',
          safeMessage: 'Timeout',
          retryable: true,
        }),
      );
      expect(snap.state).toBe('PENDING_REMOTE');
      expect(snap.clientAttemptId).toBe('attempt-1');

      // Retryable error while polling moves PENDING_REMOTE -> ERROR -> PENDING_REMOTE
      snap = applySubmitFailure(
        snap,
        new AppError({
          code: 'NETWORK',
          messageKey: 'error.network',
          safeMessage: 'Offline',
          retryable: true,
        }),
      );
      expect(snap.state).toBe('ERROR');
      const retryRes = retryAttemptFromError(snap);
      expect(retryRes.ok).toBe(true);
      if (retryRes.ok) snap = retryRes.data;
      expect(snap.state).toBe('PENDING_REMOTE');

      // Verified receipt transitions to VERIFIED
      const receipt: VerifiedQuizReceipt = {
        attemptId: 'srv-att-1',
        clientAttemptId: 'attempt-1',
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        requestHash: submission.requestHash,
        score: 90,
        maxScore: 90,
        percent: 100,
        passPercent: 70,
        passed: true,
        xpAwarded: 50,
        lessonCompleted: true,
        verifiedAt: '2026-11-26T12:05:00Z',
        outcomes: [],
      };
      const verifiedRes = applyVerifiedReceipt(snap, receipt);
      expect(verifiedRes.ok).toBe(true);
      if (verifiedRes.ok) {
        expect(verifiedRes.data.state).toBe('VERIFIED');
        expect(verifiedRes.data.receipt?.xpAwarded).toBe(50);
      }

      // Permanent rejection (e.g. quiz_version_mismatch) moves to REJECTED
      const rejSnap = applySubmitFailure(
        lockRes.data.snapshot,
        new AppError({
          code: 'CONFLICT',
          messageKey: 'error.conflict',
          safeMessage: 'Version mismatch',
          retryable: false,
          causeCode: 'quiz_version_mismatch',
        }),
      );
      expect(rejSnap.state).toBe('REJECTED');

      // New logical attempt requires new clientAttemptId
      const nextAttempt = startNewAttempt(rejSnap, quiz, 'attempt-2');
      expect(nextAttempt.ok).toBe(true);
      if (nextAttempt.ok) {
        expect(nextAttempt.data.clientAttemptId).toBe('attempt-2');
        expect(nextAttempt.data.state).toBe('DRAFT');
      }
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 6. AssessmentRepository: Answer Key Isolation, Legacy Mapping, Replay    */
  /* ------------------------------------------------------------------------ */
  describe('SupabaseAssessmentRepository', () => {
    it('reads answer_options_view with zero answer key leakage and maps legacy multi/truefalse', async () => {
      const fromCalls: string[] = [];
      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        from: jest.fn((table: string) => {
          fromCalls.push(table);
          if (table === 'quizzes') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'quiz-legacy',
                      lesson_id: 'l-1',
                      course_id: 'c-1',
                      title: 'Legacy Quiz',
                      description: null,
                      quiz_version: 2,
                      question_count: 3,
                      time_limit_seconds: null,
                      pass_percent: 70,
                      xp_reward: 30,
                      position: 1,
                      created_at: '2026-01-01T00:00:00Z',
                      updated_at: '2026-01-01T00:00:00Z',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'courses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'c-1', published: true },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'questions') {
            return {
              select: (cols?: string) => {
                expect(cols).toBe('id, quiz_id, type, prompt, payload_json, points, position');
                expect(cols).not.toContain('*');
                expect(cols).not.toContain('explanation');
                return {
                  eq: () => ({
                    order: async () => ({
                      data: [
                        {
                          id: 'q-1',
                          quiz_id: 'quiz-legacy',
                          type: 'multi',
                          prompt: 'Çoklu',
                          payload_json: { minSelections: 1, maxSelections: 2 },
                          points: 10,
                          position: 1,
                        },
                        {
                          id: 'q-2',
                          quiz_id: 'quiz-legacy',
                          type: 'truefalse',
                          prompt: 'D/Y',
                          payload_json: {},
                          points: 10,
                          position: 2,
                        },
                        {
                          id: 'q-3',
                          quiz_id: 'quiz-legacy',
                          type: 'fill',
                          prompt: 'Boşluk',
                          payload_json: {
                            placeholder: 'Yazın',
                            maxLength: 40,
                            caseSensitive: false,
                            correctAnswer: 'SECRET_SHOULD_BE_STRIPPED',
                            explanation: 'PAYLOAD_EXPLANATION_LEAK',
                          },
                          points: 10,
                          position: 3,
                        },
                      ],
                      error: null,
                    }),
                  }),
                };
              },
            };
          }
          if (table === 'answer_options_view') {
            return {
              select: () => ({
                in: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: 'o-1',
                        question_id: 'q-1',
                        label: 'Seçenek 1',
                        position: 1,
                        is_correct: true, // even if leaked by buggy mock, DTO must strip!
                        match_key: 'secret',
                      },
                      { id: 'o-2', question_id: 'q-2', label: 'Doğru', position: 1 },
                      { id: 'o-3', question_id: 'q-2', label: 'Yanlış', position: 2 },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`Forbidden or unexpected table access: ${table}`);
        }),
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseAssessmentRepository({ client: mockClient, accountScope: scope });

      const res = await repo.getQuiz('quiz-legacy');
      expect(res.ok).toBe(true);
      expect(fromCalls).not.toContain('answer_options');
      expect(fromCalls).toContain('answer_options_view');

      if (res.ok) {
        expect(res.data.quiz.version).toBe(2);
        expect(res.data.questions[0]?.type).toBe('multiple');
        expect(res.data.questions[1]?.type).toBe('boolean');
        expect(res.data.questions[2]?.type).toBe('fill');

        const serialized = JSON.stringify(res.data);
        expect(serialized).not.toContain('is_correct');
        expect(serialized).not.toContain('match_key');
        expect(serialized).not.toContain('SECRET_SHOULD_BE_STRIPPED');
        expect(serialized).not.toContain('PAYLOAD_EXPLANATION_LEAK');
        expect(serialized).not.toContain('Gizli açıklama');
      }
    });

    it('coalesces double-tap submit, rejects altered payload on same clientAttemptId, and replays lost receipt', async () => {
      const draftPort = createMemoryDraftPort();
      const answers = buildValidAnswers();
      const requestHash = computeQuizRequestHash({
        quizId: 'quiz-1',
        quizVersion: 1,
        answers,
      });

      const receipt: VerifiedQuizReceipt = {
        attemptId: 'att-1',
        clientAttemptId: 'cli-att-1',
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        requestHash,
        score: 90,
        maxScore: 90,
        percent: 100,
        passPercent: 70,
        passed: true,
        xpAwarded: 50,
        lessonCompleted: true,
        verifiedAt: '2026-11-26T12:10:00Z',
        outcomes: [],
      };

      let dropResponseOnce = false;
      const rpcMock = jest.fn(async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'submit_quiz_verified') {
          if (dropResponseOnce) {
            dropResponseOnce = false;
            throw new Error('Request timeout');
          }
          if (args.p_client_attempt_id === 'cli-att-1' && args.p_request_hash !== requestHash) {
            return {
              data: null,
              error: { code: '23505', message: 'attempt_payload_conflict' },
            };
          }
          return {
            data: { status: 'VERIFIED', receipt },
            error: null,
          };
        }
        if (fn === 'read_verified_receipt') {
          if (args.p_client_attempt_id === 'cli-att-lost') {
            return { data: receipt, error: null };
          }
          return { data: null, error: null };
        }
        return { data: null, error: null };
      });

      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        rpc: rpcMock,
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseAssessmentRepository({
        client: mockClient,
        accountScope: scope,
        draftPort,
      });

      const submission: CanonicalQuizSubmission = {
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        clientAttemptId: 'cli-att-1',
        requestHash,
        answers,
      };

      // Concurrent double-tap coalesces into 1 RPC call
      const [s1, s2] = await Promise.all([repo.submitQuiz(submission), repo.submitQuiz(submission)]);
      expect(s1.ok).toBe(true);
      expect(s2.ok).toBe(true);
      expect(rpcMock).toHaveBeenCalledTimes(1);

      // Same clientAttemptId with altered payload is rejected with CONFLICT
      const alteredAnswers: Record<string, QuizAnswerPayload> = {
        ...answers,
        'q-fill': { type: 'fill', text: 'Ankara' },
      };
      const alteredSubmission: CanonicalQuizSubmission = {
        ...submission,
        requestHash: computeQuizRequestHash({
          quizId: 'quiz-1',
          quizVersion: 1,
          answers: alteredAnswers,
        }),
        answers: alteredAnswers,
      };
      const conflictRes = await repo.submitQuiz(alteredSubmission);
      expect(conflictRes.ok).toBe(false);
      if (!conflictRes.ok) expect(conflictRes.error.code).toBe('CONFLICT');

      // Lost response replay via readReceipt
      dropResponseOnce = true;
      const lostHash = computeQuizRequestHash({ quizId: 'quiz-1', quizVersion: 1, answers });
      const lostRes = await repo.submitQuiz({
        ...submission,
        clientAttemptId: 'cli-att-lost',
        requestHash: lostHash,
      });
      expect(lostRes.ok).toBe(false);
      if (!lostRes.ok) expect(lostRes.error.retryable).toBe(true);

      const replayed = await repo.readReceipt('cli-att-lost');
      expect(replayed.ok).toBe(true);
      if (replayed.ok) {
        expect(replayed.data?.attemptId).toBe('att-1');
        expect(replayed.data?.xpAwarded).toBe(50);
      }

      // Durable draft roundtrip & cross-account isolation
      const draft: QuizDraft = {
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        clientAttemptId: 'cli-att-draft',
        state: 'DRAFT',
        answers: { 'q-single': { type: 'single', selectedOptionId: 'opt-s1' } },
        updatedAt: '2026-11-26T12:00:00Z',
      };
      expect((await repo.saveDraft(draft)).ok).toBe(true);
      const loaded = await repo.loadDraft('quiz-1', 1);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) expect(loaded.data?.clientAttemptId).toBe('cli-att-draft');

      // Switching to user-b isolates drafts
      scope.transitionAccount('user-b');
      const userBDraft = await repo.loadDraft('quiz-1', 1);
      expect(userBDraft.ok).toBe(true);
      if (userBDraft.ok) expect(userBDraft.data).toBeNull();
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 7. Server-Authoritative Read-Only Gamification & ISO Monday Week Bounds  */
  /* ------------------------------------------------------------------------ */
  describe('SupabaseGamificationRepository', () => {
    it('computes ISO Monday week bounds in user IANA timezone', () => {
      // Sunday 2026-11-29 22:30 UTC -> Monday 2026-11-30 01:30 in Europe/Istanbul (+03:00)
      const bounds = getIsoWeekBoundsInTimezone(
        new Date('2026-11-29T22:30:00Z'),
        'Europe/Istanbul',
      );
      expect(bounds.todayKey).toBe('2026-11-30');
      expect(bounds.weekStartKey).toBe('2026-11-30');
      expect(bounds.weekEndKey).toBe('2026-12-06');
      expect(bounds.weekDayKeys).toHaveLength(7);

      // Wednesday 2026-11-25 -> Monday 2026-11-23 .. Sunday 2026-11-29
      const midWeek = getIsoWeekBoundsInTimezone(
        new Date('2026-11-25T12:00:00Z'),
        'Europe/Istanbul',
      );
      expect(midWeek.weekStartKey).toBe('2026-11-23');
      expect(midWeek.weekEndKey).toBe('2026-11-29');
    });

    it('reads XP ledger, level, streak summary, missions, and achievements read-only with zero client XP writes', async () => {
      const mockClient = {
        auth: {
          getSession: jest.fn(async () => ({
            data: { session: { user: { id: 'user-a' } } },
            error: null,
          })),
        },
        rpc: jest.fn(async (fn: string) => {
          if (fn === 'current_streak') return { data: 3, error: null };
          if (fn === 'longest_streak') return { data: 7, error: null };
          return { data: null, error: null };
        }),
        from: jest.fn((table: string) => {
          const selectResult = async () => {
            if (table === 'user_preferences') {
              return { data: { tz: 'Europe/Istanbul' }, error: null };
            }
            if (table === 'user_levels') {
              return {
                data: {
                  profile_id: 'user-a',
                  level: 2,
                  total_xp: 140,
                  title: 'Gelişen',
                  updated_at: '2026-11-26T12:00:00Z',
                },
                error: null,
              };
            }
            if (table === 'streak_days') {
              return {
                data: [
                  {
                    id: 'sd-1',
                    profile_id: 'user-a',
                    day: '2026-11-26',
                    minutes: 25,
                    lessons_completed: 1,
                    xp_earned: 50,
                    goal_met: true,
                    tz: 'Europe/Istanbul',
                    updated_at: '2026-11-26T12:00:00Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'xp_transactions') {
              return {
                data: [
                  {
                    id: 'xp-1',
                    profile_id: 'user-a',
                    event_key: 'quiz:quiz-1:passed:v1',
                    amount: 50,
                    reason: 'Sınav geçildi',
                    course_id: 'course-1',
                    created_at: '2026-11-26T12:00:00Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'learning_activity') {
              return { data: [{ minutes: 25 }], error: null };
            }
            if (table === 'missions') {
              return {
                data: [
                  {
                    id: 'm-1',
                    key: 'daily_1',
                    title: 'Günlük Ders',
                    description: null,
                    type: 'lessons_completed',
                    target: 1,
                    xp_reward: 20,
                    icon: null,
                    active: true,
                    period: 'daily',
                    created_at: '2026-11-01T00:00:00Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'mission_progress') {
              return {
                data: [
                  {
                    id: 'mp-1',
                    profile_id: 'user-a',
                    mission_id: 'm-1',
                    progress: 1,
                    completed: true,
                    completed_at: '2026-11-26T12:00:00Z',
                    updated_at: '2026-11-26T12:00:00Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'achievements') {
              return {
                data: [
                  {
                    id: 'a-1',
                    key: 'first_quiz',
                    title: 'İlk Sınav',
                    description: null,
                    icon: null,
                    condition_type: 'quizzes_passed',
                    condition_target: 1,
                    xp_reward: 40,
                    tier: 'silver',
                    created_at: '2026-11-01T00:00:00Z',
                  },
                ],
                error: null,
              };
            }
            if (table === 'user_achievements') {
              return {
                data: [
                  {
                    id: 'ua-1',
                    profile_id: 'user-a',
                    achievement_id: 'a-1',
                    unlocked_at: '2026-11-26T12:00:00Z',
                  },
                ],
                error: null,
              };
            }
            return { data: [], error: null };
          };

          const chain = {
            eq: () => chain,
            gte: () => chain,
            lte: () => chain,
            order: () => chain,
            range: () => selectResult(),
            maybeSingle: () => selectResult(),
            then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
              selectResult().then(resolve, reject),
          };
          return {
            select: () => chain,
          };
        }),
      } as unknown as SupabaseClient<Database>;

      const scope = new AccountScopeManager();
      scope.transitionAccount('user-a');
      const repo = new SupabaseGamificationRepository({
        client: mockClient,
        accountScope: scope,
        now: () => new Date('2026-11-26T12:00:00Z'),
      });

      // Ensure no write methods exist on repository
      expect((repo as unknown as Record<string, unknown>).awardXp).toBeUndefined();
      expect((repo as unknown as Record<string, unknown>).addXp).toBeUndefined();

      const summary = await repo.getProgressSummary();
      expect(summary.ok).toBe(true);
      if (summary.ok) {
        expect(summary.data.level.totalXp).toBe(140);
        expect(summary.data.streak.currentStreak).toBe(3);
        expect(summary.data.streak.longestStreak).toBe(7);
        expect(summary.data.streak.timezone).toBe('Europe/Istanbul');
        expect(summary.data.totalMinutesLast30Days).toBe(25);
        expect(summary.data.missions[0]?.progress?.completed).toBe(true);
        expect(summary.data.achievements[0]?.unlockedAt).toBe('2026-11-26T12:00:00Z');
      }

      const ledger = await repo.getXpLedger({ limit: 10 });
      expect(ledger.ok).toBe(true);
      if (ledger.ok) {
        expect(ledger.data.items).toHaveLength(1);
        expect(ledger.data.items[0]?.eventKey).toBe('quiz:quiz-1:passed:v1');
      }
    });
  });

  /* ------------------------------------------------------------------------ */
  /* 8. Hooks Integration (useVideoCheckpoint, useQuizAttempt, useProgress)   */
  /* ------------------------------------------------------------------------ */
  describe('B2 React Query & lifecycle hooks', () => {
    it('flushes video checkpoint on flushNow with monotonic revision and never completes lesson', async () => {
      const saveVideoPosition = jest.fn(async ({ lessonId, positionSeconds, revision }) =>
        ok({
          lessonId,
          positionSeconds,
          revision,
          updatedAt: '2026-11-26T12:00:00Z',
        }),
      );
      const completeLesson = jest.fn();
      const fakeLearningRepo = {
        saveVideoPosition,
        completeLesson,
      } as unknown as SupabaseLearningRepository;

      let hookApi!: ReturnType<typeof useVideoCheckpoint>;
      function VideoProbe() {
        hookApi = useVideoCheckpoint(fakeLearningRepo, 'lesson-vid-1', {
          initialRevision: 2,
          debounceMs: 5000,
        });
        return React.createElement(Text, null, 'video');
      }

      const view = await render(React.createElement(VideoProbe));

      await act(async () => {
        hookApi.reportProgress(42);
      });

      await act(async () => {
        await hookApi.flushNow();
      });

      expect(saveVideoPosition).toHaveBeenCalledTimes(1);
      expect(saveVideoPosition).toHaveBeenCalledWith({
        lessonId: 'lesson-vid-1',
        positionSeconds: 42,
        revision: 3,
      });
      expect(completeLesson).not.toHaveBeenCalled();
      await view.unmount();
    });

    it('syncs revisionRef with updated LessonDetail/markLessonStarted server revision before first saveVideoPosition', async () => {
      const saveVideoPosition = jest.fn(async ({ lessonId, positionSeconds, revision }) =>
        ok({
          lessonId,
          positionSeconds,
          revision,
          updatedAt: '2026-11-26T12:00:00Z',
        }),
      );
      const fakeLearningRepo = {
        saveVideoPosition,
      } as unknown as SupabaseLearningRepository;

      let hookApi!: ReturnType<typeof useVideoCheckpoint>;
      function VideoSyncProbe({ serverRevision }: { readonly serverRevision: number }) {
        hookApi = useVideoCheckpoint(fakeLearningRepo, 'lesson-vid-sync', {
          initialRevision: 0,
          serverRevision,
          debounceMs: 5000,
        });
        return React.createElement(Text, null, String(serverRevision));
      }

      const view = await render(React.createElement(VideoSyncProbe, { serverRevision: 0 }));

      // Simulate markLessonStarted resolving after mount with revision = 1
      await view.rerender(React.createElement(VideoSyncProbe, { serverRevision: 1 }));
      expect(hookApi.getLatestRevision()).toBe(1);

      // Simulate LessonDetail or imperative sync bumping server revision to 3
      await act(async () => {
        hookApi.syncServerRevision(3);
      });
      expect(hookApi.getLatestRevision()).toBe(3);

      await act(async () => {
        await hookApi.flushNow(55);
      });

      expect(saveVideoPosition).toHaveBeenCalledWith({
        lessonId: 'lesson-vid-sync',
        positionSeconds: 55,
        revision: 4,
      });
      await view.unmount();
    });

    it('restores draft, blocks double-tap submit, and recovers lost response via readReceipt in useQuizAttempt', async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });

      const quiz = buildSampleQuiz(1);
      const validAnswers = buildValidAnswers();
      const draftPort = createMemoryDraftPort();
      await draftPort.saveDraft({
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        clientAttemptId: 'hook-att-1',
        state: 'DRAFT',
        answers: validAnswers,
        updatedAt: '2026-11-26T12:00:00Z',
      });

      const requestHash = computeQuizRequestHash({
        quizId: 'quiz-1',
        quizVersion: 1,
        answers: validAnswers,
      });

      const receipt: VerifiedQuizReceipt = {
        attemptId: 'srv-hook-1',
        clientAttemptId: 'hook-att-1',
        accountId: 'user-a',
        quizId: 'quiz-1',
        quizVersion: 1,
        requestHash,
        score: 90,
        maxScore: 90,
        percent: 100,
        passPercent: 70,
        passed: true,
        xpAwarded: 50,
        lessonCompleted: true,
        verifiedAt: '2026-11-26T12:01:00Z',
        outcomes: [],
      };

      const submitQuiz = jest.fn(async () =>
        err(
          new AppError({
            code: 'UNKNOWN',
            messageKey: 'error.unknown',
            safeMessage: 'Lost response',
            retryable: true,
          }),
        ),
      );
      const readReceipt = jest.fn(async () => ok(receipt));

      const fakeAssessmentRepo = {
        loadDraft: (quizId: string, quizVersion: number) =>
          draftPort.loadDraft('user-a', quizId, quizVersion),
        saveDraft: (draft: QuizDraft) => draftPort.saveDraft(draft),
        clearDraft: (quizId: string, quizVersion: number) =>
          draftPort.clearDraft('user-a', quizId, quizVersion),
        submitQuiz,
        readReceipt,
      } as unknown as SupabaseAssessmentRepository;

      let attemptApi!: ReturnType<typeof useQuizAttempt>;
      function AttemptProbe() {
        attemptApi = useQuizAttempt(fakeAssessmentRepo, 'user-a', quiz, {
          pollIntervalMs: 10_000,
        });
        return React.createElement(Text, null, attemptApi.snapshot?.state ?? 'loading');
      }

      const view = await render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(AttemptProbe),
        ),
      );

      await waitFor(() => {
        expect(attemptApi.snapshot?.state).toBe('READY');
      });

      // Trigger submit -> timeout -> PENDING_REMOTE
      await act(async () => {
        await attemptApi.submit();
      });
      expect(attemptApi.snapshot?.state).toBe('PENDING_REMOTE');
      expect(attemptApi.snapshot?.clientAttemptId).toBe('hook-att-1');

      // Recover lost response via checkReceiptOnce -> VERIFIED
      await act(async () => {
        await attemptApi.checkReceiptOnce();
      });
      expect(attemptApi.snapshot?.state).toBe('VERIFIED');
      expect(attemptApi.snapshot?.receipt?.xpAwarded).toBe(50);

      await view.unmount();
      queryClient.clear();
    });

    it('loads progress summary through useProgressSummary hook', async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });

      const fakeGamRepo = {
        getProgressSummary: jest.fn(async () =>
          ok({
            level: {
              profileId: 'user-a',
              level: 3,
              totalXp: 220,
              title: 'Gelişen',
              updatedAt: '2026-11-26T12:00:00Z',
            },
            streak: {
              currentStreak: 4,
              longestStreak: 8,
              timezone: 'Europe/Istanbul',
              weeklyDays: [],
            },
            totalMinutesLast30Days: 45,
            missions: [],
            achievements: [],
          }),
        ),
      } as unknown as SupabaseGamificationRepository;

      let queryResult!: ReturnType<typeof useProgressSummary>;
      function ProgressProbe() {
        queryResult = useProgressSummary(fakeGamRepo, 'user-a');
        return React.createElement(Text, null, String(queryResult.data?.level.totalXp ?? 0));
      }

      const view = await render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(ProgressProbe),
        ),
      );

      await waitFor(() => {
        expect(queryResult.isSuccess).toBe(true);
      });
      expect(queryResult.data?.level.totalXp).toBe(220);
      expect(queryResult.data?.streak.currentStreak).toBe(4);

      await view.unmount();
      queryClient.clear();
    });
  });
});
