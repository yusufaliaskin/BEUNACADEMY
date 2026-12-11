import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppError, type Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft, UserId } from '@/contracts/models';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';

export function studioQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'studio', 'courses'] as const;
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useManagedCourses(repo: StudioAdminRepository, accountId: UserId | null) {
  return useQuery<readonly CourseSummary[], AppError>({
    queryKey: studioQueryKeys(accountId),
    queryFn: async () => unwrapResult(await repo.listManagedCourses()),
    enabled: Boolean(accountId),
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useSaveStudioDraft(repo: StudioAdminRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<CourseSummary, AppError, StudioCourseDraft>({
    mutationFn: async (draft) => unwrapResult(await repo.saveCourseDraft(draft)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys(accountId) });
    },
  });
}

export function useSubmitCourseForReview(repo: StudioAdminRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, CourseId>({
    mutationFn: async (courseId) => {
      if (!repo.submitCourseForReview) throw new AppError({
        code: 'UNKNOWN',
        messageKey: 'studio.reviewUnsupported',
        safeMessage: 'İncelemeye gönderme bu sürümde kullanılamıyor.',
      });
      unwrapResult(await repo.submitCourseForReview(courseId));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys(accountId) });
    },
  });
}

export function useSetCoursePublished(repo: StudioAdminRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<
    CourseSummary,
    AppError,
    { readonly courseId: CourseId; readonly published: boolean }
  >({
    mutationFn: async ({ courseId, published }) =>
      unwrapResult(await repo.setCoursePublished(courseId, published)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys(accountId) });
    },
  });
}

export function useReviewQueue(repo: StudioAdminRepository, accountId: UserId | null) {
  return useQuery<readonly import('@/features/studio/data/studioTypes').StudioReviewItem[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'studio', 'review-queue'],
    enabled: Boolean(repo.listReviewQueue),
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!repo.listReviewQueue) return [];
      return unwrapResult(await repo.listReviewQueue());
    },
  });
}

export function useReviewCourse(repo: StudioAdminRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, {
    readonly courseId: string;
    readonly decision: import('@/features/studio/data/studioTypes').StudioReviewDecision;
    readonly note?: string | null;
    readonly expectedRevision?: number;
  }>({
    mutationFn: async (input) => {
      if (!repo.reviewCourse) {
        throw new AppError({
          code: 'UNKNOWN',
          messageKey: 'studio.reviewUnsupported',
          safeMessage: 'İnceleme işlemi bu sürümde kullanılamıyor.',
        });
      }
      unwrapResult(await repo.reviewCourse(input));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account', accountId ?? 'anonymous', 'studio', 'review-queue'] });
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys(accountId) });
    },
    onError: (error) => {
      if (error.code === 'CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: ['account', accountId ?? 'anonymous', 'studio', 'review-queue'] });
      }
    },
  });
}
