import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  cursor?: string | null,
) {
  const queryEnabled = usePersonalQueryEnabled(accountId);
  return useQuery<PaginatedResult<AppNotification>, AppError>({
    queryKey: notificationQueryKeys(accountId).list(cursor),
    queryFn: async () => unwrapResult(await repo.listNotifications({ cursor })),
    enabled: queryEnabled,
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
