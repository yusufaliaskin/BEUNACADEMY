import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  Category,
  CourseDetail,
  CourseId,
  CourseListQuery,
  CourseSummary,
  Enrollment,
  LessonDetail,
  LessonId,
  OperationId,
  PaginatedResult,
  UserId,
} from '@/contracts/models';
import type { LearnerCourseEntry, SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { usePersonalQueryEnabled } from '@/features/learning/hooks/useAccountQueryScope';
import { accountQueryKeys } from '@/services/auth/accountScope';

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.data;
}

export function useLearnerCourses(repo: SupabaseCatalogRepository, accountId: UserId | null, completed: boolean, enabled = true, resumeOnly = false) {
  const queryEnabled = usePersonalQueryEnabled(accountId, enabled);
  return useInfiniteQuery<PaginatedResult<LearnerCourseEntry>, AppError, InfiniteData<PaginatedResult<LearnerCourseEntry>>, readonly unknown[], number>({
    queryKey: ['account', accountId ?? 'anonymous', 'learner-courses', completed, resumeOnly],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => unwrapResult(await repo.listLearnerCourses(accountId!, pageParam, completed, resumeOnly)),
    getNextPageParam: (page) => page.nextCursor === null ? undefined : Number(page.nextCursor),
    enabled: queryEnabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Fetches ordered course categories scoped to the active account. */
export function useCategories(repo: SupabaseCatalogRepository, accountId: UserId | null) {
  return useQuery<readonly Category[], AppError>({
    queryKey: accountQueryKeys(accountId).categories,
    queryFn: async () => unwrapResult(await repo.listCategories()),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Fetches paginated published courses scoped to the active account. */
export function useCourses(
  repo: SupabaseCatalogRepository,
  accountId: UserId | null,
  query: CourseListQuery = {},
  enabled = true,
) {
  return useQuery<PaginatedResult<CourseSummary>, AppError>({
    queryKey: accountQueryKeys(accountId).courses(query),
    queryFn: async () => unwrapResult(await repo.listCourses(query)),
    enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Fetches full course detail (modules, lessons, enrollment, progress) scoped to account. */
export function useCourseDetail(
  repo: SupabaseCatalogRepository,
  accountId: UserId | null,
  courseIdOrSlug: string,
  options?: { readonly enabled?: boolean },
) {
  return useQuery<CourseDetail, AppError>({
    queryKey: accountQueryKeys(accountId).courseDetail(courseIdOrSlug),
    queryFn: async () => unwrapResult(await repo.getCourse(courseIdOrSlug)),
    enabled: (options?.enabled ?? true) && courseIdOrSlug.trim().length > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Fetches lesson detail (blocks, assets, linked quiz summary) scoped to account. */
export function useLessonDetail(
  repo: SupabaseCatalogRepository,
  accountId: UserId | null,
  courseId: CourseId,
  lessonId: LessonId,
) {
  const queryEnabled = usePersonalQueryEnabled(
    accountId,
    courseId.trim().length > 0 && lessonId.trim().length > 0,
  );
  return useQuery<LessonDetail, AppError>({
    queryKey: accountQueryKeys(accountId).lessonDetail(courseId, lessonId),
    queryFn: async () => unwrapResult(await repo.getLesson(courseId, lessonId)),
    enabled: queryEnabled,
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Idempotent course enrollment mutation with account-scoped cache invalidation. */
export function useEnrollCourse(repo: SupabaseCatalogRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<
    Enrollment,
    AppError,
    { readonly courseId: CourseId; readonly operationId: OperationId }
  >({
    mutationFn: async (input) => unwrapResult(await repo.enroll(input)),
    onSuccess: (_enrollment, variables) => {
      const keys = accountQueryKeys(accountId);
      void queryClient.invalidateQueries({ queryKey: keys.courseDetail(variables.courseId) });
      void queryClient.invalidateQueries({ queryKey: keys.enrollment(variables.courseId) });
      // Home continue card and My Learning are driven by enrollments, so they must
      // refresh as soon as a course is started.
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'learner-courses'],
      });
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'local', 'enrollments'],
      });
    },
  });
}
