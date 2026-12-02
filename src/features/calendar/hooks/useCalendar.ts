import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  IsoUtcTimestamp,
  OperationId,
  SaveStudyPlanInput,
  StudyPlanEvent,
  UserId,
} from '@/contracts/models';
import type { SupabaseCalendarRepository } from '@/features/calendar/data/supabaseCalendarRepository';

export function calendarQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    all: ['account', scope, 'personal', 'calendar'] as const,
    range: (fromUtc: IsoUtcTimestamp, toUtc: IsoUtcTimestamp) =>
      ['account', scope, 'personal', 'calendar', fromUtc, toUtc] as const,
  };
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useStudyPlans(
  repo: SupabaseCalendarRepository,
  accountId: UserId | null,
  fromUtc: IsoUtcTimestamp,
  toUtc: IsoUtcTimestamp,
) {
  return useQuery<readonly StudyPlanEvent[], AppError>({
    queryKey: calendarQueryKeys(accountId).range(fromUtc, toUtc),
    queryFn: async () => unwrapResult(await repo.listStudyPlans({ fromUtc, toUtc })),
    enabled: Boolean(accountId),
  });
}

export function useSaveStudyPlan(repo: SupabaseCalendarRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<StudyPlanEvent, AppError, SaveStudyPlanInput>({
    mutationFn: async (input) => unwrapResult(await repo.saveStudyPlan(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: calendarQueryKeys(accountId).all });
    },
  });
}

export function useDeleteStudyPlan(repo: SupabaseCalendarRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  return useMutation<
    void,
    AppError,
    { readonly id: string; readonly expectedRevision: number; readonly operationId: OperationId }
  >({
    mutationFn: async (input) => unwrapResult(await repo.deleteStudyPlan(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: calendarQueryKeys(accountId).all });
    },
  });
}
