import React, { useMemo } from 'react';
import { Pressable } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { Avatar } from '@/design-system/primitives';

export interface UserAvatarProps {
  readonly accountId: UserId | null;
  readonly size?: number;
  readonly name?: string;
  readonly onPress?: () => void;
  readonly testID?: string;
  readonly profileRepo?: SupabaseProfileRepository;
  /** Immediate local preview (e.g. right after picking a photo). */
  readonly uriOverride?: string | null;
}

/**
 * Shared avatar for headers, profile and edit screens. Resolves private
 * `avatars` storage paths through the public bucket URL; absolute URLs are
 * used as-is. Missing or broken images fall back to the standard person glyph.
 */
export function UserAvatar({
  accountId,
  size = 40,
  name,
  onPress,
  testID,
  profileRepo,
  uriOverride,
}: UserAvatarProps) {
  const { accountId: scopedAccountId, canAccessPersonalData } = usePersonalAccountScope(accountId);
  const activeAccountId = canAccessPersonalData ? scopedAccountId : null;
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const profileQuery = useProfile(repo, activeAccountId);
  const displayName =
    name ?? profileQuery.data?.displayName ?? profileQuery.data?.username ?? 'Kullanıcı';
  const stored = activeAccountId ? (profileQuery.data?.avatarUrl ?? null) : null;
  const isAbsolute = Boolean(stored && /^https?:\/\//i.test(stored));
  const signedQuery = useQuery({
    queryKey: ['account', activeAccountId ?? 'anonymous', 'personal', 'avatar-url', stored],
    enabled: canAccessPersonalData && Boolean(activeAccountId && stored && !isAbsolute),
    staleTime: 4 * 60_000,
    queryFn: async () => {
      const result = await repo.getSignedAvatarUrl(stored!, 300);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const uri = uriOverride ?? (isAbsolute ? stored : signedQuery.data ?? null);
  const avatar = <Avatar name={displayName} uri={uri} size={size} testID={testID} />;

  if (!onPress) return avatar;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Profili aç"
      onPress={onPress}
      hitSlop={8}
    >
      {avatar}
    </Pressable>
  );
}
