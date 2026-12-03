import React, { useMemo } from 'react';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { StudioScreen } from '@/features/studio/ui/StudioScreen';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';

export default function StudioRoute() {
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const profileRepo = useMemo(
    () => appServices?.profile ?? new SupabaseProfileRepository(),
    [appServices],
  );
  const profileQuery = useProfile(profileRepo, session?.user.id ?? null);

  return (
    <StudioScreen
      accountId={session?.user.id ?? null}
      role={profileQuery.data?.role ?? 'user'}
    />
  );
}
