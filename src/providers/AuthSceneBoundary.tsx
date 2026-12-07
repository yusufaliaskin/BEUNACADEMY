import React from 'react';
import { StyleSheet, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Button, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';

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

const GUEST_SHELL_ROUTES = new Set([
  '/profile',
  '/my-learning',
  '/saved',
  '/notifications',
  '/settings/about',
  '/settings/legal',
  '/settings/privacy',
  '/settings/support',
  '/settings/help',
]);

export function isPublicCatalogBrowseRoute(pathname: string): boolean {
  const path = pathname.replace(/^\/(?:\([^/]+\)\/)?/, '/').replace(/\/$/, '') || '/';
  return path === '/home' || path === '/explore' || path === '/search' || path === '/categories' ||
    path === '/legal' || /^\/legal\/[A-Za-z0-9-]+$/.test(path) ||
    /^\/category\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(path) ||
    /^\/course\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(path) ||
    /^\/course\/[a-z0-9]+(?:-[a-z0-9]+)*\/curriculum$/i.test(path) ||
    /^\/course-preview\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(path);
}

/** Routes that render dedicated Guest Mode surfaces without requiring an authenticated session. */
export function isGuestAccessibleRoute(pathname: string): boolean {
  if (isPublicCatalogBrowseRoute(pathname)) return true;
  const path = pathname.replace(/^\/(?:\([^/]+\)\/)?/, '/').replace(/\/$/, '') || '/';
  return GUEST_SHELL_ROUTES.has(path);
}

interface AuthSceneLayoutProps {
  route: { name: string };
  children: React.ReactNode;
}

/** Keeps the navigator route mounted but never renders a protected scene before its account runtime is ready. */
export function AuthSceneLayout({ route, children }: AuthSceneLayoutProps) {
  const { status, session, isAuthenticated, isGuest, restoreError, retrySessionRestore } = useAuthGate();
  const services = useOptionalAppServices();
  const router = useRouter();
  const pathname = usePathname();

  if (PUBLIC_ROOT_SCENES.has(route.name)) return <>{children}</>;
  if (isAuthenticated && session) return <>{children}</>;
  if ((services?.publicCatalog || isGuest) && isGuestAccessibleRoute(pathname)) return <>{children}</>;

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
