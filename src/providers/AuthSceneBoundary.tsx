import React from 'react';
import { StyleSheet, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Button, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useProfile } from '@/features/profile/hooks/useProfile';
import { useSignOut } from '@/features/auth/hooks/useAuth';
import type { AppServices } from '@/services/integration';

const PUBLIC_ROOT_SCENES = new Set(['index', '(auth)', 'session-expired']);
let pendingProtectedPath: string | null = null;

export function consumePendingProtectedPath(): string | null {
  const path = pendingProtectedPath;
  pendingProtectedPath = null;
  return path;
}

export function clearPendingProtectedPath(): void {
  pendingProtectedPath = null;
}

function isSafeInternalPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') &&
    !path.includes('://') && !path.startsWith('/(auth)');
}

export function rememberPendingProtectedPath(path: string): void {
  pendingProtectedPath = isSafeInternalPath(path) ? path : null;
}

/** Legal documents stay readable during registration consent. Everything else requires a session. */
export function isPublicUnauthenticatedRoute(pathname: string): boolean {
  const path = pathname.replace(/^\/(?:\([^/]+\)\/)?/, '/').replace(/\/$/, '') || '/';
  return path === '/legal' || /^\/legal\/[A-Za-z0-9-]+$/.test(path);
}

/**
 * @deprecated Guest browsing was removed; only consent legal documents remain public.
 * Keep the export so legacy callers compile while they migrate to `isPublicUnauthenticatedRoute`.
 */
export function isGuestAccessibleRoute(pathname: string): boolean {
  return isPublicUnauthenticatedRoute(pathname);
}

interface AuthSceneLayoutProps {
  route: { name: string };
  children: React.ReactNode;
}

function AuthenticatedScene({
  services,
  children,
}: {
  services: AppServices;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { session, signOutLocal } = useAuthGate();
  const profile = useProfile(services.profile, session?.user.id ?? null);
  const signOut = useSignOut(services.auth);
  const accountStatus = profile.data?.accountStatus;

  if (profile.isLoading && !session?.isOfflineCached) {
    return (
      <Screen contentStyle={styles.container} testID="account-status-loading">
        <Text variant="pageTitle" align="center">Hesap denetleniyor</Text>
      </Screen>
    );
  }
  if (accountStatus !== 'suspended' && accountStatus !== 'disabled') return <>{children}</>;

  return (
    <Screen contentStyle={styles.container} testID="account-access-blocked">
      <View style={styles.message}>
        <Text variant="pageTitle" align="center">
          {accountStatus === 'suspended' ? 'Hesabınız askıya alındı' : 'Hesabınız devre dışı'}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          Hesabınız hakkında bilgi almak için BEUN Academy yöneticinizle iletişime geçin.
        </Text>
        {signOut.isError ? <Text tone="danger">Çıkış yapılamadı. Tekrar deneyin.</Text> : null}
      </View>
      <Button
        label="Çıkış yap"
        variant="primary"
        size="lg"
        fullWidth
        loading={signOut.isPending}
        onPress={() => signOut.mutate(undefined, {
          onSuccess: () => {
            clearPendingProtectedPath();
            signOutLocal();
            router.replace('/(auth)/login');
          },
        })}
      />
    </Screen>
  );
}

/** Keeps the navigator route mounted but never renders a protected scene before its account runtime is ready. */
export function AuthSceneLayout({ route, children }: AuthSceneLayoutProps) {
  const { status, isAuthenticated, restoreError, retrySessionRestore } = useAuthGate();
  const services = useOptionalAppServices();
  const router = useRouter();
  const pathname = usePathname();

  if (PUBLIC_ROOT_SCENES.has(route.name)) return <>{children}</>;
  if (isPublicUnauthenticatedRoute(pathname)) return <>{children}</>;
  if (isAuthenticated) {
    return services?.profile && services.auth
      ? <AuthenticatedScene services={services}>{children}</AuthenticatedScene>
      : <>{children}</>;
  }

  const openLogin = () => {
    rememberPendingProtectedPath(pathname);
    router.replace('/(auth)/login');
  };

  return (
    <Screen contentStyle={styles.container} testID="protected-scene-boundary">
      <View style={styles.message}>
        <Text variant="pageTitle" align="center">
          {restoreError ? 'Oturum açılamadı' : status === 'loading' ? 'Oturum denetleniyor' : 'Giriş gerekli'}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          {restoreError ?? (status === 'loading'
            ? 'Hesabınız güvenli biçimde hazırlanıyor.'
            : 'Bu sayfayı açmak için hesabınızla giriş yapın.')}
        </Text>
      </View>
      {restoreError ? (
        <Button label="Tekrar dene" variant="primary" size="lg" fullWidth onPress={retrySessionRestore} />
      ) : null}
      {status !== 'loading' || restoreError ? (
        <Button label="Giriş ekranına git" variant={restoreError ? 'secondary' : 'primary'} size="lg" fullWidth onPress={openLogin} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.xxl, padding: SPACING.xxl },
  message: { alignItems: 'center', gap: SPACING.md, maxWidth: 420 },
});
