import React, { useMemo } from 'react';
import { Slot, usePathname, useRouter } from 'expo-router';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { ErrorState, Header, Screen, Skeleton } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { StyleSheet } from 'react-native';
import { canAccessStudio } from '@/features/auth/domain/permissions';

/** Instructor and admin workspace. Data RPCs enforce ownership and is_admin server-side. */
export default function StudioLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => appServices?.profile ?? new SupabaseProfileRepository(),
    [appServices],
  );
  const profile = useProfile(repo, session?.user.id ?? null);

  if (profile.isLoading) {
    return (
      <Screen contentStyle={styles.center}>
        <Header title="Yönetim" showBack onBack={() => router.back()} />
        <Skeleton height={56} />
        <Skeleton height={120} />
      </Screen>
    );
  }
  const requiresAdmin = ['/studio/users', '/studio/instructors', '/studio/review']
    .some((prefix) => pathname.startsWith(prefix));
  if (requiresAdmin && profile.data?.role !== 'admin') {
    return (
      <Screen contentStyle={styles.center}>
        <Header title="Yönetici Alanı" showBack onBack={() => router.back()} />
        <ErrorState message="Bu alan yalnızca yetkili yöneticilere açıktır." />
      </Screen>
    );
  }
  if (profile.error || !canAccessStudio(profile.data?.role)) {
    return (
      <Screen contentStyle={styles.center}>
        <Header title="Eğitmen Paneli" showBack onBack={() => router.back()} />
        <ErrorState
          message="Bu alan yalnızca eğitmen ve yönetici hesaplarına açıktır."
          onRetry={profile.error ? () => void profile.refetch() : undefined}
        />
      </Screen>
    );
  }
  return <Slot />;
}

const styles = StyleSheet.create({
  center: { gap: SPACING.lg },
});
