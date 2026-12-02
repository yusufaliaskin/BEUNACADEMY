import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  ClearTemporaryCacheOutcome,
  CourseId,
  DownloadEntitlement,
  DownloadState,
  DownloadTaskRecord,
  StorageBreakdown,
  UserId,
} from '@/contracts/models';
import type {
  BeunDownloadManager,
  BeunStorageManager,
  StartCoursePackageDownloadInput,
  StartUrlDownloadInput,
} from '@/features/downloads/data';
import type { SupabaseDownloadRepository } from '@/features/downloads/data/supabaseDownloadRepository';

export function downloadQueryKeys(accountId: UserId | null, courseId: CourseId) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'personal', 'downloads', courseId] as const;
}

export function downloadTaskListQueryKey(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'downloads', 'tasks'] as const;
}

export function courseDownloadStateQueryKey(accountId: UserId | null, courseId: CourseId) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'downloads', 'task', courseId] as const;
}

export function storageBreakdownQueryKey(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'downloads', 'storageBreakdown'] as const;
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useDownloadEntitlements(
  repo: SupabaseDownloadRepository,
  accountId: UserId | null,
  courseId: CourseId,
) {
  return useQuery<readonly DownloadEntitlement[], AppError>({
    queryKey: downloadQueryKeys(accountId, courseId),
    queryFn: async () => unwrapResult(await repo.listDownloadEntitlements(courseId)),
    enabled: Boolean(accountId) && courseId.trim().length > 0,
  });
}

export function useCourseDownloadState(
  downloadManager: BeunDownloadManager | null | undefined,
  accountId: UserId | null,
  courseId: CourseId,
) {
  return useQuery<{ readonly state: DownloadState; readonly task: DownloadTaskRecord | null }, AppError>({
    queryKey: courseDownloadStateQueryKey(accountId, courseId),
    queryFn: async () => {
      if (!downloadManager || !accountId) {
        return { state: 'NOT_DOWNLOADED' as DownloadState, task: null };
      }
      const task = await downloadManager.getTask(accountId, courseId);
      return {
        state: task?.state ?? 'NOT_DOWNLOADED',
        task,
      };
    },
    enabled: Boolean(downloadManager) && Boolean(accountId) && courseId.trim().length > 0,
  });
}

export function useDownloadTasks(
  downloadManager: BeunDownloadManager | null | undefined,
  accountId: UserId | null,
) {
  return useQuery<readonly DownloadTaskRecord[], AppError>({
    queryKey: downloadTaskListQueryKey(accountId),
    queryFn: async () => {
      if (!downloadManager || !accountId) return [];
      return downloadManager.listTasks(accountId);
    },
    enabled: Boolean(downloadManager) && Boolean(accountId),
  });
}

export function useStorageBreakdown(
  storageManager: BeunStorageManager | null | undefined,
  accountId: UserId | null,
) {
  return useQuery<StorageBreakdown, AppError>({
    queryKey: storageBreakdownQueryKey(accountId),
    queryFn: async () => {
      if (!storageManager) {
        return {
          totalAppBytes: 0,
          packagesBytes: 0,
          temporaryCacheBytes: 0,
          l3ImageCacheBytes: 0,
          l3MediaCacheBytes: 0,
          l2DatabaseBytes: 0,
          stagingAndPartialBytes: 0,
          availableDiskBytes: null,
          totalDiskBytes: null,
          downloadedCourseCount: 0,
          downloadedLessonCount: 0,
          downloadedCourses: [],
        };
      }
      return storageManager.getStorageBreakdown(accountId);
    },
    enabled: Boolean(storageManager),
  });
}

export function useDownloadActions(
  downloadManager: BeunDownloadManager | null | undefined,
  storageManager: BeunStorageManager | null | undefined,
  accountId: UserId | null,
) {
  const queryClient = useQueryClient();

  const invalidateDownloadQueries = async (courseId?: CourseId) => {
    await queryClient.invalidateQueries({ queryKey: downloadTaskListQueryKey(accountId) });
    await queryClient.invalidateQueries({ queryKey: storageBreakdownQueryKey(accountId) });
    if (courseId) {
      await queryClient.invalidateQueries({
        queryKey: courseDownloadStateQueryKey(accountId, courseId),
      });
    }
  };

  const startUrlDownload = useMutation<DownloadTaskRecord, AppError, StartUrlDownloadInput>({
    mutationFn: async (input) => {
      if (!downloadManager) {
        throw new Error('DownloadManager not initialized');
      }
      return unwrapResult(await downloadManager.startUrlDownload(input));
    },
    onSettled: async (_data, _err, vars) => invalidateDownloadQueries(vars.courseId),
  });

  const startCoursePackageDownload = useMutation<
    DownloadTaskRecord,
    AppError,
    StartCoursePackageDownloadInput
  >({
    mutationFn: async (input) => {
      if (!downloadManager) {
        throw new Error('DownloadManager not initialized');
      }
      return unwrapResult(await downloadManager.startCoursePackageDownload(input));
    },
    onSettled: async (_data, _err, vars) =>
      invalidateDownloadQueries(vars.courseDetail.course.id),
  });

  const pauseDownload = useMutation<DownloadTaskRecord, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!downloadManager || !accountId) {
        throw new Error('DownloadManager or account unavailable');
      }
      return unwrapResult(await downloadManager.pauseDownload(accountId, courseId));
    },
    onSettled: async (_data, _err, courseId) => invalidateDownloadQueries(courseId),
  });

  const resumeDownload = useMutation<DownloadTaskRecord, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!downloadManager || !accountId) {
        throw new Error('DownloadManager or account unavailable');
      }
      return unwrapResult(await downloadManager.resumeDownload(accountId, courseId));
    },
    onSettled: async (_data, _err, courseId) => invalidateDownloadQueries(courseId),
  });

  const cancelDownload = useMutation<DownloadTaskRecord, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!downloadManager || !accountId) {
        throw new Error('DownloadManager or account unavailable');
      }
      return unwrapResult(await downloadManager.cancelDownload(accountId, courseId));
    },
    onSettled: async (_data, _err, courseId) => invalidateDownloadQueries(courseId),
  });

  const retryDownload = useMutation<DownloadTaskRecord, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!downloadManager || !accountId) {
        throw new Error('DownloadManager or account unavailable');
      }
      return unwrapResult(await downloadManager.retryDownload(accountId, courseId));
    },
    onSettled: async (_data, _err, courseId) => invalidateDownloadQueries(courseId),
  });

  const deleteCoursePackage = useMutation<void, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!downloadManager || !accountId) {
        throw new Error('DownloadManager or account unavailable');
      }
      return unwrapResult(await downloadManager.deleteCoursePackage(accountId, courseId));
    },
    onSettled: async (_data, _err, courseId) => invalidateDownloadQueries(courseId),
  });

  const clearTemporaryCache = useMutation<ClearTemporaryCacheOutcome, AppError, void>({
    mutationFn: async () => {
      if (!storageManager) {
        throw new Error('StorageManager not initialized');
      }
      return storageManager.clearTemporaryCache(accountId);
    },
    onSettled: async () => invalidateDownloadQueries(),
  });

  return {
    startUrlDownload,
    startCoursePackageDownload,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    retryDownload,
    deleteCoursePackage,
    clearTemporaryCache,
  };
}
