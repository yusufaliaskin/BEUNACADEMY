import { useQuery } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  Achievement,
  IsoUtcTimestamp,
  LearnerProgressSummary,
  Mission,
  MissionProgress,
  PaginatedResult,
  StreakSummary,
  UserId,
  XpTransaction,
} from '@/contracts/models';
import type { GamificationRepository } from '@/features/gamification/data/supabaseGamificationRepository';

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.data;
}

export function gamificationQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    progressSummary: ['account', scope, 'gamification', 'progressSummary'] as const,
    xpLedger: (cursor?: string | null, limit?: number) =>
      ['account', scope, 'gamification', 'xpLedger', { cursor: cursor ?? null, limit: limit ?? 20 }] as const,
    streakSummary: ['account', scope, 'gamification', 'streakSummary'] as const,
    missions: ['account', scope, 'gamification', 'missions'] as const,
    achievements: ['account', scope, 'gamification', 'achievements'] as const,
  };
}

/** Server-authoritative learner progress summary (XP, level, streak, missions, achievements). */
export function useProgressSummary(
  repo: GamificationRepository,
  accountId: UserId | null,
) {
  return useQuery<LearnerProgressSummary, AppError>({
    queryKey: gamificationQueryKeys(accountId).progressSummary,
    queryFn: async () => unwrapResult(await repo.getProgressSummary()),
    enabled: Boolean(accountId),
    staleTime: 30_000,
  });
}

/** Server-authoritative paginated XP ledger. */
export function useXpLedger(
  repo: GamificationRepository,
  accountId: UserId | null,
  input: { readonly cursor?: string | null; readonly limit?: number } = {},
) {
  return useQuery<PaginatedResult<XpTransaction>, AppError>({
    queryKey: gamificationQueryKeys(accountId).xpLedger(input.cursor, input.limit),
    queryFn: async () => unwrapResult(await repo.getXpLedger(input)),
    enabled: Boolean(accountId),
    staleTime: 30_000,
  });
}

/** Server-authoritative streak summary aligned to ISO Monday in user's IANA timezone. */
export function useStreakSummary(
  repo: GamificationRepository,
  accountId: UserId | null,
) {
  return useQuery<StreakSummary, AppError>({
    queryKey: gamificationQueryKeys(accountId).streakSummary,
    queryFn: async () => unwrapResult(await repo.getStreakSummary()),
    enabled: Boolean(accountId),
    staleTime: 30_000,
  });
}

/** Server-authoritative active missions and progress. */
export function useMissions(
  repo: GamificationRepository,
  accountId: UserId | null,
) {
  return useQuery<readonly (Mission & { readonly progress: MissionProgress | null })[], AppError>({
    queryKey: gamificationQueryKeys(accountId).missions,
    queryFn: async () => unwrapResult(await repo.getMissions()),
    enabled: Boolean(accountId),
    staleTime: 30_000,
  });
}

/** Server-authoritative achievements and unlock timestamps. */
export function useAchievements(
  repo: GamificationRepository,
  accountId: UserId | null,
) {
  return useQuery<
    readonly (Achievement & { readonly unlockedAt: IsoUtcTimestamp | null })[],
    AppError
  >({
    queryKey: gamificationQueryKeys(accountId).achievements,
    queryFn: async () => unwrapResult(await repo.getAchievements()),
    enabled: Boolean(accountId),
    staleTime: 60_000,
  });
}
