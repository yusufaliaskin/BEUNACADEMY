import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  CompleteLessonOutcome,
  CourseId,
  LearningNote,
  LessonId,
  LessonProgress,
  OperationId,
  UserId,
  VideoCheckpoint,
} from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import { gamificationQueryKeys } from '@/features/gamification/hooks/useGamification';
import { accountQueryKeys } from '@/services/auth/accountScope';

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.data;
}

export function learningQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    notes: (lessonId: LessonId) => ['account', scope, 'learning', 'notes', lessonId] as const,
    videoPosition: (lessonId: LessonId) =>
      ['account', scope, 'learning', 'video', lessonId] as const,
  };
}

/** Marks a lesson as started (`in_progress`) via `mark_lesson_started_v2` returning server revision. */
export function useMarkLessonStarted(repo: LearningRepository) {
  return useMutation<
    LessonProgress,
    AppError,
    { readonly lessonId: LessonId; readonly operationId: OperationId }
  >({
    mutationFn: async (input) => unwrapResult(await repo.markLessonStarted(input)),
  });
}

/** Completes a lesson authoritatively and invalidates course, lesson, and gamification caches. */
export function useCompleteLesson(
  repo: LearningRepository,
  accountId: UserId | null,
  courseId?: CourseId,
) {
  const queryClient = useQueryClient();
  return useMutation<
    CompleteLessonOutcome,
    AppError,
    { readonly lessonId: LessonId; readonly operationId: OperationId; readonly courseId?: CourseId }
  >({
    mutationFn: async (input) => unwrapResult(await repo.completeLesson(input)),
    onSuccess: (_outcome, variables) => {
      const accountKeys = accountQueryKeys(accountId);
      const gamKeys = gamificationQueryKeys(accountId);
      if (courseId) {
        void queryClient.invalidateQueries({ queryKey: accountKeys.courseDetail(courseId) });
        void queryClient.invalidateQueries({
          queryKey: accountKeys.lessonDetail(courseId, variables.lessonId),
        });
      }
      void queryClient.invalidateQueries({ queryKey: gamKeys.progressSummary });
      void queryClient.invalidateQueries({ queryKey: gamKeys.streakSummary });
      void queryClient.invalidateQueries({ queryKey: gamKeys.xpLedger() });
    },
  });
}

export interface UseVideoCheckpointOptions {
  readonly initialRevision?: number;
  readonly serverRevision?: number | null;
  readonly debounceMs?: number;
  readonly onSaved?: (checkpoint: VideoCheckpoint) => void;
  readonly onError?: (error: AppError) => void;
}

/**
 * Manages debounced/throttled video playback checkpoints with immediate flush on
 * pause, seek, unmount, and AppState backgrounding. Synchronizes `revisionRef` with
 * server revisions from `LessonDetail.progress?.revision` and `markLessonStarted`.
 */
export function useVideoCheckpoint(
  repo: LearningRepository,
  lessonId: LessonId,
  options: UseVideoCheckpointOptions = {},
) {
  const debounceMs = options.debounceMs ?? 5_000;
  const observedServerRevision = Math.max(
    0,
    Math.trunc(options.initialRevision ?? 0),
    Math.trunc(options.serverRevision ?? 0),
  );
  const revisionRef = useRef<number>(observedServerRevision);
  const lastLessonIdRef = useRef<LessonId>(lessonId);
  const pendingPositionRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const syncServerRevision = useCallback((serverRevision: number | null | undefined) => {
    if (typeof serverRevision === 'number' && Number.isFinite(serverRevision) && serverRevision > 0) {
      revisionRef.current = Math.max(revisionRef.current, Math.trunc(serverRevision));
    }
  }, []);

  useEffect(() => {
    if (lastLessonIdRef.current !== lessonId) {
      lastLessonIdRef.current = lessonId;
      revisionRef.current = observedServerRevision;
      pendingPositionRef.current = null;
      clearPendingTimer();
      return;
    }
    if (observedServerRevision > revisionRef.current) {
      revisionRef.current = observedServerRevision;
    }
  }, [clearPendingTimer, lessonId, observedServerRevision]);

  const flushNow = useCallback(
    async (explicitPositionSeconds?: number): Promise<Result<VideoCheckpoint> | null> => {
      clearPendingTimer();
      const targetPosition =
        explicitPositionSeconds !== undefined
          ? explicitPositionSeconds
          : pendingPositionRef.current;
      pendingPositionRef.current = null;

      if (targetPosition === null || !lessonId.trim()) {
        return null;
      }

      revisionRef.current += 1;
      const revision = revisionRef.current;
      const res = await repo.saveVideoPosition({
        lessonId,
        positionSeconds: Math.max(0, Math.trunc(targetPosition)),
        revision,
      });

      if (res.ok) {
        revisionRef.current = Math.max(revisionRef.current, res.data.revision);
      }

      if (mountedRef.current) {
        if (res.ok) {
          options.onSaved?.(res.data);
        } else {
          options.onError?.(res.error);
        }
      }
      return res;
    },
    [clearPendingTimer, lessonId, options, repo],
  );

  const reportProgress = useCallback(
    (positionSeconds: number) => {
      if (!Number.isFinite(positionSeconds) || positionSeconds < 0) return;
      pendingPositionRef.current = positionSeconds;
      if (timerRef.current !== null) {
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flushNow();
      }, debounceMs);
    },
    [debounceMs, flushNow],
  );

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void flushNow();
      }
    });

    return () => {
      mountedRef.current = false;
      clearPendingTimer();
      if (pendingPositionRef.current !== null) {
        void flushNow();
      }
      subscription.remove();
    };
  }, [clearPendingTimer, flushNow]);

  return {
    reportProgress,
    flushNow,
    syncServerRevision,
    getLatestRevision: () => revisionRef.current,
  };
}

/** Queries active (non-tombstoned) learner notes for a lesson scoped to the active account. */
export function useLessonNotes(
  repo: LearningRepository,
  accountId: UserId | null,
  lessonId: LessonId,
) {
  return useQuery<readonly LearningNote[], AppError>({
    queryKey: learningQueryKeys(accountId).notes(lessonId),
    queryFn: async () => unwrapResult(await repo.listNotes(lessonId)),
    enabled: Boolean(accountId) && lessonId.trim().length > 0,
    staleTime: 30_000,
  });
}

/** Saves or creates a lesson note with optimistic revision control. */
export function useSaveNote(repo: LearningRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<
    LearningNote,
    AppError,
    {
      readonly noteId?: string;
      readonly lessonId: LessonId;
      readonly body: string;
      readonly expectedRevision: number;
      readonly operationId: OperationId;
    }
  >({
    mutationFn: async (input) => unwrapResult(await repo.saveNote(input)),
    onSuccess: (_note, variables) => {
      void queryClient.invalidateQueries({
        queryKey: learningQueryKeys(accountId).notes(variables.lessonId),
      });
    },
  });
}

/** Tombstone-deletes a lesson note with optimistic revision control. */
export function useDeleteNote(
  repo: LearningRepository,
  accountId: UserId | null,
  lessonId: LessonId,
) {
  const queryClient = useQueryClient();
  return useMutation<
    void,
    AppError,
    {
      readonly noteId: string;
      readonly expectedRevision: number;
      readonly operationId: OperationId;
    }
  >({
    mutationFn: async (input) => unwrapResult(await repo.deleteNote(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: learningQueryKeys(accountId).notes(lessonId),
      });
    },
  });
}
