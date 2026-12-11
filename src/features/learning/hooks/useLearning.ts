import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  CompleteLessonOutcome,
  CourseId,
  LessonId,
  LessonProgress,
  OperationId,
  UserId,
  VideoCheckpoint,
} from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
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
    videoPosition: (lessonId: LessonId) =>
      ['account', scope, 'learning', 'video', lessonId] as const,
  };
}

/** Marks a lesson as started (`in_progress`) via `mark_lesson_started_v2` returning server revision. */
export function useMarkLessonStarted(repo: LearningRepository, accountId?: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<
    LessonProgress,
    AppError,
    { readonly lessonId: LessonId; readonly operationId: OperationId }
  >({
    mutationFn: async (input) => unwrapResult(await repo.markLessonStarted(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'learner-courses'],
      });
    },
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
      if (courseId) {
        void queryClient.invalidateQueries({ queryKey: accountKeys.courseDetail(courseId) });
        void queryClient.invalidateQueries({
          queryKey: accountKeys.lessonDetail(courseId, variables.lessonId),
        });
      }
      // Home's Continue card and My Learning read the learner-courses pages;
      // leaving them stale makes "Devam Et" reopen the lesson just completed.
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'learner-courses'],
      });
    },
  });
}

export interface UseVideoCheckpointOptions {
  readonly enabled?: boolean;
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
  const { debounceMs = 5_000, enabled = true, onSaved, onError } = options;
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
  const flushChainRef = useRef<Promise<unknown>>(Promise.resolve());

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
    (explicitPositionSeconds?: number): Promise<Result<VideoCheckpoint> | null> => {
      clearPendingTimer();
      const targetPosition =
        explicitPositionSeconds !== undefined
          ? explicitPositionSeconds
          : pendingPositionRef.current;
      pendingPositionRef.current = null;

      if (!enabled || targetPosition === null || !Number.isFinite(targetPosition) || !lessonId.trim()) {
        return Promise.resolve(null);
      }

      revisionRef.current += 1;
      const revision = revisionRef.current;
      const positionSeconds = Math.max(0, Math.trunc(targetPosition));

      // Serialize saves: concurrent flushes can reach the server out of order, and
      // api_save_video_position accepts one-step-stale revisions, which would let an
      // older flush overwrite a newer playback position.
      const run = async (): Promise<Result<VideoCheckpoint>> => {
        const res = await repo.saveVideoPosition({ lessonId, positionSeconds, revision });
        if (res.ok) {
          revisionRef.current = Math.max(revisionRef.current, res.data.revision);
        }
        if (mountedRef.current) {
          if (res.ok) {
            onSaved?.(res.data);
          } else {
            onError?.(res.error);
          }
        }
        return res;
      };

      const queued = flushChainRef.current.then(run, run);
      flushChainRef.current = queued.then(() => undefined, () => undefined);
      return queued;
    },
    [clearPendingTimer, enabled, lessonId, onError, onSaved, repo],
  );

  const reportProgress = useCallback(
    (positionSeconds: number) => {
      if (!enabled || !Number.isFinite(positionSeconds) || positionSeconds < 0) return;
      pendingPositionRef.current = positionSeconds;
      if (timerRef.current !== null) {
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flushNow();
      }, debounceMs);
    },
    [debounceMs, enabled, flushNow],
  );

  useEffect(() => {
    if (!enabled) return undefined;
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
  }, [clearPendingTimer, enabled, flushNow]);

  return {
    reportProgress,
    flushNow,
    syncServerRevision,
    getLatestRevision: () => revisionRef.current,
  };
}
