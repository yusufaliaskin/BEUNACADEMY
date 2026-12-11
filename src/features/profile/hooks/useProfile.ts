import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserId,
  UserPreferences,
  UserProfile,
} from '@/contracts/models';
import type { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePersonalQueryEnabled } from '@/features/learning/hooks/useAccountQueryScope';

export function profileQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    profile: ['account', scope, 'personal', 'profile'] as const,
    preferences: ['account', scope, 'personal', 'preferences'] as const,
  };
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.data;
}

export function useProfile(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryEnabled = usePersonalQueryEnabled(accountId);
  return useQuery<UserProfile, AppError>({
    queryKey: profileQueryKeys(accountId).profile,
    queryFn: async () => unwrapResult(await repo.getProfile(accountId)),
    enabled: queryEnabled,
    staleTime: 3 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useUpdateProfile(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const key = profileQueryKeys(accountId).profile;
  return useMutation<UserProfile, AppError, UpdateProfileInput>({
    mutationFn: async (input) => unwrapResult(await repo.updateProfile(input, accountId)),
    onSuccess: (updated) => {
      queryClient.setQueriesData({ queryKey: key, exact: true }, updated);
    },
  });
}

export function usePreferences(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryEnabled = usePersonalQueryEnabled(accountId);
  return useQuery<UserPreferences, AppError>({
    queryKey: profileQueryKeys(accountId).preferences,
    queryFn: async () => unwrapResult(await repo.getPreferences(accountId)),
    enabled: queryEnabled,
    staleTime: 5 * 60_000,
  });
}

export function useUpdatePreferences(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const key = profileQueryKeys(accountId).preferences;
  return useMutation<UserPreferences, AppError, UpdatePreferencesInput>({
    mutationFn: async (input) => unwrapResult(await repo.updatePreferences(input, accountId)),
    onSuccess: (updated) => {
      queryClient.setQueriesData({ queryKey: key, exact: true }, updated);
    },
  });
}

export interface AvatarUploadInput {
  readonly uri: string;
  readonly mimeType: string;
}

export function useUploadAvatar(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const key = profileQueryKeys(accountId).profile;
  return useMutation<UserProfile, AppError, AvatarUploadInput>({
    mutationFn: async (input) => unwrapResult(await repo.uploadAvatar(input, accountId)),
    onSuccess: (updated) => {
      queryClient.setQueriesData({ queryKey: key, exact: true }, updated);
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'personal', 'avatar-url'],
      });
    },
  });
}

export function useRemoveAvatar(repo: SupabaseProfileRepository, accountId: UserId | null) {
  const queryClient = useQueryClient();
  const key = profileQueryKeys(accountId).profile;
  return useMutation<UserProfile, AppError, void>({
    mutationFn: async () => unwrapResult(await repo.removeAvatar(accountId)),
    onSuccess: (updated) => {
      queryClient.setQueriesData({ queryKey: key, exact: true }, updated);
      void queryClient.invalidateQueries({
        queryKey: ['account', accountId ?? 'anonymous', 'personal', 'avatar-url'],
      });
    },
  });
}
