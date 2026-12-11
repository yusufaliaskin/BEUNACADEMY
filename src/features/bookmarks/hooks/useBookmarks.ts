import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type { BookmarkItem, SetBookmarkInput, UserId } from '@/contracts/models';
import type { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { usePersonalQueryEnabled } from '@/features/learning/hooks/useAccountQueryScope';

export function bookmarkQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    list: ['account', scope, 'personal', 'bookmarks'] as const,
  };
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

/** Fetches the active account's bookmarked items. */
export function useBookmarks(repo: SupabaseBookmarkRepository, accountId: UserId | null) {
  const queryEnabled = usePersonalQueryEnabled(accountId);
  return useQuery<readonly BookmarkItem[], AppError>({
    queryKey: bookmarkQueryKeys(accountId).list,
    queryFn: async () => unwrapResult(await repo.listBookmarks()),
    enabled: queryEnabled,
    staleTime: 2 * 60_000,
  });
}

/**
 * Desired-state bookmark mutation with optimistic cache update, rollback on error,
 * and server revision reconciliation on success.
 */
export function useSetBookmark(repo: SupabaseBookmarkRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const key = bookmarkQueryKeys(accountId).list;

  return useMutation<
    BookmarkItem,
    AppError,
    SetBookmarkInput,
    { previous?: readonly BookmarkItem[] }
  >({
    mutationFn: async (input) => unwrapResult(await repo.setBookmark(input)),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<readonly BookmarkItem[]>(key);

      if (previous) {
        const filtered = previous.filter(
          (b) => !(b.itemType === input.itemType && b.itemId === input.itemId),
        );
        if (input.desiredState) {
          queryClient.setQueryData<readonly BookmarkItem[]>(key, [
            {
              id: `optimistic:${input.itemType}:${input.itemId}`,
              profileId: accountId ?? '',
              itemType: input.itemType,
              itemId: input.itemId,
              bookmarked: true,
              revision: input.expectedRevision + 1,
              updatedAt: new Date().toISOString(),
            },
            ...filtered,
          ]);
        } else {
          queryClient.setQueryData<readonly BookmarkItem[]>(key, filtered);
        }
      }

      return { previous };
    },
    onError: (_err, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(key, context.previous);
      }
    },
    onSuccess: (serverItem) => {
      const current = queryClient.getQueryData<readonly BookmarkItem[]>(key) ?? [];
      const without = current.filter(
        (b) => !(b.itemType === serverItem.itemType && b.itemId === serverItem.itemId),
      );
      queryClient.setQueryData<readonly BookmarkItem[]>(
        key,
        serverItem.bookmarked ? [serverItem, ...without] : without,
      );
    },
  });
}
