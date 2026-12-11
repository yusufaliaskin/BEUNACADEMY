import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type { AppNotification, PaginatedResult, UserId } from '@/contracts/models';
import type { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { usePersonalQueryEnabled } from '@/features/learning/hooks/useAccountQueryScope';

export function notificationQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    all: ['account', scope, 'personal', 'notifications'] as const,
    list: (cursor?: string | null) =>
      ['account', scope, 'personal', 'notifications', cursor ?? null] as const,
  };
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useNotifications(
  repo: SupabaseNotificationRepository,
  accountId: UserId | null,
) {
  const queryEnabled = usePersonalQueryEnabled(accountId);
  return useInfiniteQuery<
    PaginatedResult<AppNotification>,
    AppError,
    InfiniteData<PaginatedResult<AppNotification>, string | null>,
    readonly unknown[],
    string | null
  >({
    queryKey: notificationQueryKeys(accountId).all,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => unwrapResult(await repo.listNotifications({ cursor: pageParam })),
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
    enabled: queryEnabled,
    staleTime: 2 * 60_000,
  });
}

export function useMarkNotificationRead(
  repo: SupabaseNotificationRepository,
  accountId: UserId | null,
) {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: async (notificationId) =>
      unwrapResult(await repo.markNotificationRead(notificationId)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationQueryKeys(accountId).all });
    },
  });
}

export function useMarkAllNotificationsRead(
  repo: SupabaseNotificationRepository,
  accountId: UserId | null,
) {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, void>({
    mutationFn: async () => unwrapResult(await repo.markAllNotificationsRead()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationQueryKeys(accountId).all });
    },
  });
}
