import React, { useMemo } from 'react';
import { Slot, usePathname, useRouter } from 'expo-router';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { StudioWorkspaceContext } from '@/providers/StudioWorkspaceContext';
import { ErrorState, Header, Screen, Skeleton } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { StyleSheet } from 'react-native';
import { canAccessStudio } from '@/features/auth/domain/permissions';
import { safeBack } from '@/design-system/navigation/safeBack';

const ADMIN_ROUTES = new Set(['users', 'instructors', 'review', 'revision-reviews', 'manage', 'support']);
const INSTRUCTOR_ROUTES = new Set(['content', 'statistics']);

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
  const section = pathname.split('/')[2] ?? '';
  const role = profile.data?.role;
  const goBack = () => safeBack(router, canAccessStudio(role) ? '/studio' : '/home');

  if (profile.isLoading) {
    return (
      <Screen contentStyle={styles.center}>
        <Header title="Yönetim" showBack onBack={goBack} />
        <Skeleton height={56} />
        <Skeleton height={120} />
      </Screen>
    );
  }
  if (profile.error || !session || (role !== 'instructor' && role !== 'admin')) {
    return (
      <Screen contentStyle={styles.center}>
        <Header title="Yönetim" showBack onBack={goBack} />
        <ErrorState
          message={profile.error ? 'Hesap yetkileri yüklenemedi.' : 'Bu alan yalnızca eğitmen ve yönetici hesaplarına açıktır.'}
          onRetry={profile.error ? () => void profile.refetch() : undefined}
        />
      </Screen>
    );
  }
  const requiresAdmin = ADMIN_ROUTES.has(section);
  const requiresInstructor = INSTRUCTOR_ROUTES.has(section);
  if ((requiresAdmin && role !== 'admin') || (requiresInstructor && role !== 'instructor')) {
    return (
      <Screen contentStyle={styles.center}>
        <Header title={requiresAdmin ? 'Yönetici Alanı' : 'Eğitmen Alanı'} showBack onBack={goBack} />
        <ErrorState
          message={requiresAdmin ? 'Bu alan yalnızca yetkili yöneticilere açıktır.' : 'Bu alan yalnızca eğitmen hesaplarına açıktır.'}
        />
      </Screen>
    );
  }
  return (
    <StudioWorkspaceContext.Provider value={{ accountId: session.user.id, role }}>
      <Slot />
    </StudioWorkspaceContext.Provider>
  );
}

const styles = StyleSheet.create({
  center: { gap: SPACING.lg },
});
