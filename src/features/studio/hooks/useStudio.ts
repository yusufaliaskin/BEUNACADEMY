import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft, UserId } from '@/contracts/models';
import type { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';

export function studioQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return ['account', scope, 'studio', 'courses'] as const;
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useManagedCourses(repo: SupabaseStudioRepository, accountId: UserId | null) {
  return useQuery<readonly CourseSummary[], AppError>({
    queryKey: studioQueryKeys(accountId),
    queryFn: async () => unwrapResult(await repo.listManagedCourses()),
    enabled: Boolean(accountId),
  });
}

export function useSaveStudioDraft(repo: SupabaseStudioRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<CourseSummary, AppError, StudioCourseDraft>({
    mutationFn: async (draft) => unwrapResult(await repo.saveCourseDraft(draft)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys(accountId) });
    },
  });
}

export function useSetCoursePublished(repo: SupabaseStudioRepository, accountId: UserId | null) {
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
