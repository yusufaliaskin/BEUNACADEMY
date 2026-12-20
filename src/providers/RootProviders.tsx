import React, { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import type { AuthSession, ThemePreference } from '@/contracts';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppServicesProvider, useOptionalAppServices } from '@/providers/AppServicesProvider';
import { AuthGateProvider, useAuthGate, type AuthGateStatus } from '@/providers/AuthGateContext';
import { UpdateProvider } from '@/features/updates/providers/UpdateProvider';
import { UpdateAvailableModal } from '@/features/updates/ui/UpdateAvailableModal';
import { LegalConsentGate } from '@/features/legal/ui/LegalConsentGate';
import { AppLockProvider } from '@/providers/AppLockProvider';
import { SupabaseCourseLikeRepository } from '@/features/course-likes/data/supabaseCourseLikeRepository';
import { CourseLikeProvider } from '@/features/course-likes/providers/CourseLikeProvider';
import { profileQueryKeys } from '@/features/profile/hooks/useProfile';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { MotionPreferenceBridge } from '@/providers/MotionPreferenceBridge';
import { ThemePreferenceBridge } from '@/providers/ThemePreferenceBridge';
import { LanguagePreferenceBridge } from '@/providers/LanguagePreferenceBridge';
import {
  getThemePreferenceSync,
  readThemePreference,
} from '@/providers/themePreferenceStorage';
import type { AppServices } from '@/services/integration';
import { syncWidgetSnapshot, widgetsAvailable } from '@/services/device/widgetSync';

interface RootProvidersProps {
  children: React.ReactNode;
  initialThemePreference?: ThemePreference;
  initialAuthStatus?: AuthGateStatus;
  resolveSession?: () => Promise<AuthSession | null>;
  services?: AppServices;
  restoreSession?: boolean;
}

/**
 * Root provider composition:
 * GestureHandlerRootView -> SafeAreaProvider -> ThemeProvider -> ErrorBoundary -> AuthGateProvider -> QueryClientProvider -> AppServicesProvider.
 */
function SmartPrefetchBridge() {
  const services = useOptionalAppServices();
  const { session, isAuthenticated } = useAuthGate();
  const queryClient = useQueryClient();
  const accountId = isAuthenticated ? (session?.user.id ?? null) : null;

  useEffect(() => {
    if (!accountId || !services?.catalog || !services.profile) return undefined;
    const timer = setTimeout(() => {
      void (async () => {
        // Low-priority, after the first usable screen: likely next destinations only.
        const profile = await services.profile.getProfile(accountId);
        if (profile.ok) {
          queryClient.setQueryData(profileQueryKeys(accountId).profile, profile.data);
        }
        const learner = await services.catalog.listLearnerCourses(accountId, 0, false, false);
        if (learner.ok) {
          queryClient.setQueryData(
            ['account', accountId, 'learner-courses', false, false],
            { pages: [learner.data], pageParams: [0] },
          );
        }
      })().catch(() => undefined);
    }, 1200);
    return () => clearTimeout(timer);
  }, [accountId, queryClient, services]);

  return null;
}

function WidgetSyncBridge() {
  const { session, status, isAuthenticated } = useAuthGate();
  const profileRepository = useOptionalAppServices()?.profile;
  const queryClient = useQueryClient();
  const sessionAccountId = isAuthenticated ? session?.user.id ?? null : null;
  const enabled = widgetsAvailable();
  const profile = useQuery({
    queryKey: profileQueryKeys(sessionAccountId).profile,
    queryFn: async () => {
      const result = await profileRepository!.getProfile(sessionAccountId);
      if (!result.ok) throw result.error;
      return result.data;
    },
    enabled: Boolean(enabled && profileRepository && sessionAccountId),
    staleTime: 30_000,
  });
  const accountId = profile.data?.id === sessionAccountId && profile.data?.role === 'user' &&
    profile.data.accountStatus === 'active' ? sessionAccountId : null;

  useEffect(() => {
    if (!enabled) return undefined;
    const lifecycle = new AbortController();
    if (!accountId) {
      void syncWidgetSnapshot(queryClient, null);
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void syncWidgetSnapshot(queryClient, accountId, lifecycle.signal);
      }, 800);
    };
    run();
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      const key = event?.query?.queryKey;
      if (event.type === 'updated' && key?.[0] === 'account' && key[1] === accountId && key[2] === 'learner-courses') run();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      lifecycle.abort();
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
  }, [accountId, enabled, queryClient, status]);

  return null;
}

function CourseLikesBridge({ children }: { readonly children: React.ReactNode }) {
  const { session } = useAuthGate();
  const repo = React.useMemo(() => new SupabaseCourseLikeRepository(), []);
  return (
    <CourseLikeProvider repo={repo} accountId={session?.user.id ?? null}>
      {children}
    </CourseLikeProvider>
  );
}

export function RootProviders({
  children,
  initialThemePreference = 'system',
  initialAuthStatus,
  resolveSession,
  services,
  restoreSession = false,
}: RootProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
          },
        },
      }),
  );

  // Resolve the cached theme before the first themed paint so cold starts never
  // flash light mode. Web reads synchronously; native keeps the splash up until
  // SecureStore resolves, and tests start ready to avoid async act warnings.
  const syncPreference = getThemePreferenceSync();
  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const [bootPreference, setBootPreference] = useState<ThemePreference>(
    syncPreference ?? initialThemePreference,
  );
  const [bootReady, setBootReady] = useState<boolean>(
    Platform.OS === 'web' || syncPreference !== null || isTestEnv,
  );

  useEffect(() => {
    if (bootReady) return;
    let active = true;
    void readThemePreference().then((preference) => {
      if (!active) return;
      if (preference) setBootPreference(preference);
      setBootReady(true);
    });
    return () => {
      active = false;
    };
  }, [bootReady]);

  const safeAreaInitialMetrics = initialWindowMetrics ?? {
    frame: { x: 0, y: 0, width: 375, height: 812 },
    insets: { top: 0, left: 0, right: 0, bottom: 0 },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={safeAreaInitialMetrics}>
        <ThemeProvider initialPreference={bootPreference} initialReady={bootReady}>
          <ErrorBoundary>
            <AppLockProvider>
            <UpdateProvider>
            <AuthGateProvider
              initialStatus={initialAuthStatus ?? (restoreSession ? 'loading' : undefined)}
              resolveSession={restoreSession ? undefined : resolveSession}
            >
              <QueryClientProvider client={queryClient}>
                <AppServicesProvider
                  queryClient={queryClient}
                  services={services}
                  restoreSessionEnabled={restoreSession}
                  sessionResolver={restoreSession ? resolveSession : undefined}
                >
                  <MotionPreferenceBridge />
                  <ThemePreferenceBridge />
                  <LanguagePreferenceBridge />
                  <CourseLikesBridge>{children}</CourseLikesBridge>
                  <SmartPrefetchBridge />
                  <WidgetSyncBridge />
                  <LegalConsentGate />
                </AppServicesProvider>
              </QueryClientProvider>
            </AuthGateProvider>
            <UpdateAvailableModal />
            </UpdateProvider>
            </AppLockProvider>
          </ErrorBoundary>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
