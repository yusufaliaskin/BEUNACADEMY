import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import type { AuthSession, ThemePreference } from '@/contracts';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import { AuthGateProvider, type AuthGateStatus } from '@/providers/AuthGateContext';
import { UpdateProvider } from '@/features/updates/providers/UpdateProvider';
import { UpdateAvailableModal } from '@/features/updates/ui/UpdateAvailableModal';
import { LegalConsentGate } from '@/features/legal/ui/LegalConsentGate';
import { AppLockProvider } from '@/providers/AppLockProvider';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { MotionPreferenceBridge } from '@/providers/MotionPreferenceBridge';
import { ThemePreferenceBridge } from '@/providers/ThemePreferenceBridge';
import { LanguagePreferenceBridge } from '@/providers/LanguagePreferenceBridge';
import {
  getThemePreferenceSync,
  readThemePreference,
} from '@/providers/themePreferenceStorage';
import type { AppServices } from '@/services/integration';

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
export function RootProviders({
  children,
  initialThemePreference = 'light',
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
                  {children}
                </AppServicesProvider>
              </QueryClientProvider>
            </AuthGateProvider>
            <UpdateAvailableModal />
            <LegalConsentGate />
            </UpdateProvider>
            </AppLockProvider>
          </ErrorBoundary>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
