import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { UserId } from '@/contracts/models';
import type { SupabaseCourseLikeRepository, CourseLikeSnapshot, LikedCourseSummary } from '../data/supabaseCourseLikeRepository';
import { CourseLikeProviderContext, type CourseLikeState } from '@/design-system/learning/CourseLikeContext';
import { Snackbar } from '@/design-system/primitives';

export function likeQueryKeys(accountId: UserId | null) {
  return {
    counts: ['course-likes', 'public', 'counts'] as const,
    mine: ['account', accountId ?? 'anonymous', 'course-likes', 'mine'] as const,
    likedCourses: ['account', accountId ?? 'anonymous', 'course-likes', 'liked-courses'] as const,
  };
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; error: AppError }): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useCourseLikeCounts(repo: SupabaseCourseLikeRepository) {
  return useQuery<Readonly<Record<string, number>>, AppError>({
    queryKey: likeQueryKeys(null).counts,
    queryFn: async () => unwrap(await repo.listCounts()),
    staleTime: 60_000,
  });
}

export function useMyCourseLikes(repo: SupabaseCourseLikeRepository, accountId: UserId | null) {
  return useQuery<readonly string[], AppError>({
    queryKey: likeQueryKeys(accountId).mine,
    queryFn: async () => unwrap(await repo.listMine()),
    enabled: Boolean(accountId),
    staleTime: 60_000,
  });
}

export function useSetCourseLike(repo: SupabaseCourseLikeRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const countsKey = likeQueryKeys(null).counts;
  const mineKey = likeQueryKeys(accountId).mine;
  return useMutation<CourseLikeSnapshot, AppError, { courseId: string; liked: boolean }, {
    previousCounts?: Readonly<Record<string, number>>;
    previousMine?: readonly string[];
  }>({
    mutationFn: async (input) => unwrap(await repo.setLike(input.courseId, input.liked)),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: countsKey });
      await queryClient.cancelQueries({ queryKey: mineKey });
      const previousCounts = queryClient.getQueryData<Readonly<Record<string, number>>>(countsKey);
      const previousMine = queryClient.getQueryData<readonly string[]>(mineKey);
      queryClient.setQueryData<Readonly<Record<string, number>>>(countsKey, (current) => {
        const next = { ...(current ?? {}) };
        const base = next[input.courseId] ?? 0;
        next[input.courseId] = Math.max(0, base + (input.liked ? 1 : -1));
        return next;
      });
      queryClient.setQueryData<readonly string[]>(mineKey, (current) => {
        const next = new Set(current ?? []);
        if (input.liked) next.add(input.courseId);
        else next.delete(input.courseId);
        return [...next];
      });
      return { previousCounts, previousMine };
    },
    onError: (_error, _input, context) => {
      if (context?.previousCounts) queryClient.setQueryData(countsKey, context.previousCounts);
      if (context?.previousMine) queryClient.setQueryData(mineKey, context.previousMine);
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData<Readonly<Record<string, number>>>(countsKey, (current) => ({
        ...(current ?? {}),
        [snapshot.courseId]: snapshot.likeCount,
      }));
      queryClient.setQueryData<readonly string[]>(mineKey, (current) => {
        const next = new Set(current ?? []);
        if (snapshot.liked) next.add(snapshot.courseId);
        else next.delete(snapshot.courseId);
        return [...next];
      });
      void queryClient.invalidateQueries({ queryKey: likeQueryKeys(accountId).likedCourses });
    },
  });
}

export function useLikedCourses(repo: SupabaseCourseLikeRepository, accountId: UserId | null) {
  return useQuery<readonly LikedCourseSummary[], AppError>({
    queryKey: likeQueryKeys(accountId).likedCourses,
    queryFn: async () => unwrap(await repo.listLikedCourses()),
    enabled: Boolean(accountId),
    staleTime: 60_000,
  });
}

export function CourseLikeProvider({
  repo,
  accountId,
  children,
}: {
  readonly repo: SupabaseCourseLikeRepository;
  readonly accountId: UserId | null;
  readonly children: React.ReactNode;
}) {
  const countsQuery = useCourseLikeCounts(repo);
  const mineQuery = useMyCourseLikes(repo, accountId);
  const mutation = useSetCourseLike(repo, accountId);
  const [busyCourseIds, setBusyCourseIds] = useState<ReadonlySet<string>>(new Set());

  const value = useMemo<CourseLikeState>(() => ({
    likedCourseIds: new Set(mineQuery.data ?? []),
    counts: countsQuery.data ?? {},
    busyCourseIds,
    canLike: Boolean(accountId),
    toggleLike: (courseId: string) => {
      if (!accountId || mutation.isPending) return;
      const liked = (mineQuery.data ?? []).includes(courseId);
      setBusyCourseIds((current) => new Set(current).add(courseId));
      mutation.mutate({ courseId, liked: !liked }, {
        onSettled: () => setBusyCourseIds((current) => {
          const next = new Set(current);
          next.delete(courseId);
          return next;
        }),
      });
    },
  }), [accountId, busyCourseIds, countsQuery.data, mineQuery.data, mutation]);

  return (
    <CourseLikeProviderContext value={value}>
      {children}
      <Snackbar
        visible={Boolean(mutation.error)}
        message={mutation.error?.safeMessage ?? 'Beğeni güncellenemedi.'}
        tone="danger"
      />
    </CourseLikeProviderContext>
  );
}
