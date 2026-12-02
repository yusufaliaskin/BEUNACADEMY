import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import type { AuthSession, Result } from '@/contracts';
import { useAuthGate } from '@/providers/AuthGateContext';
import {
  createAppServices,
  type AppServices,
  type CreateAppServicesOptions,
} from '@/services/integration';

const AppServicesContext = createContext<AppServices | null>(null);

function unwrapAuthSnapshot(result: Result<AuthSession | null>): AuthSession | null {
  if (!result.ok) throw result.error;
  return result.data;
}

export interface AppServicesProviderProps {
  children: React.ReactNode;
  services?: AppServices;
  queryClient?: QueryClient;
  servicesOptions?: Omit<CreateAppServicesOptions, 'queryClient'>;
  sessionResolver?: () => Promise<AuthSession | null>;
  restoreSessionEnabled?: boolean;
}

/**
 * Provides the unified B1-B3 AppServices runtime container across the app tree.
 */
export function AppServicesProvider({
  children,
  services: providedServices,
  queryClient,
  servicesOptions,
  sessionResolver,
  restoreSessionEnabled = false,
}: AppServicesProviderProps) {
  const { setSessionState, setRestoreError, restoreAttempt } = useAuthGate();
  const services = useMemo(() => {
    if (providedServices) {
      return providedServices;
    }
    return createAppServices({
      ...servicesOptions,
      queryClient: queryClient ?? undefined,
    });
  }, [providedServices, queryClient, servicesOptions]);

  useEffect(() => {
    if (!services.auth?.onAuthStateChange) return undefined;
    let mounted = true;
    let online = false;
    let accountId: string | null = null;
    let ready = false;
    let appState = AppState.currentState;
    let generation = 0;
    let networkRevision = 0;
    let syncing = false;
    const sync = () => {
      if (!mounted || !online || !ready || !accountId || appState !== 'active' || syncing) return;
      syncing = true;
      const version = generation;
      void (async () => {
        let summary;
        do {
          summary = await services.syncNow();
        } while (mounted && online && appState === 'active' && version === generation &&
          summary && !summary.cancelled && summary.attemptedCount >= 20);
      })().catch(() => undefined).finally(() => {
        syncing = false;
        if (mounted && version !== generation) sync();
      });
    };
    let eventRevision = 0;
    const applySession = (session: AuthSession | null) => {
      if (!mounted) return;
      const nextAccountId = session?.user.id ?? null;
      const sameAccount = nextAccountId === accountId && ready;
      if (!sameAccount) {
        if (accountId !== null && accountId !== nextAccountId) {
          services.getSyncCoordinator()?.cancel();
        }
        ready = false;
        if (restoreSessionEnabled) {
          setSessionState({ status: 'loading', session: null });
        }
      }
      accountId = nextAccountId;
      const version = ++generation;
      void services.transitionAccount(nextAccountId).then(() => {
        if (!mounted || version !== generation) return;
        ready = true;
        if (restoreSessionEnabled) {
          setSessionState({
            status: session ? 'authenticated' : 'unauthenticated',
            session,
          });
        }
        sync();
      }).catch((error: unknown) => {
        if (!mounted || version !== generation) return;
        ready = false;
        accountId = null;
        if (restoreSessionEnabled) {
          setSessionState({ status: 'unauthenticated', session: null });
          setRestoreError(
            error && typeof error === 'object' && 'safeMessage' in error
              ? String((error as { safeMessage: string }).safeMessage)
              : 'Oturum açılamadı. Tekrar deneyin.',
          );
        }
      });
    };
    const unsubscribe = services.auth.onAuthStateChange((session) => {
      // Defer runtime work until Supabase has left its auth callback lock.
      eventRevision += 1;
      const receivedRevision = eventRevision;
      Promise.resolve().then(() => {
        if (mounted && receivedRevision === eventRevision) applySession(session);
      });
    });
    const snapshotRevision = eventRevision;
    if (restoreSessionEnabled) void (async () => {
      try {
        const session = sessionResolver
          ? await sessionResolver()
          : services.auth.getSessionSnapshot
            ? unwrapAuthSnapshot(await services.auth.getSessionSnapshot())
            : (() => { throw new Error('Session snapshot is unavailable.'); })();
        if (mounted && eventRevision === snapshotRevision) applySession(session);
      } catch (error) {
        if (!mounted || eventRevision !== snapshotRevision) return;
        setSessionState({ status: 'unauthenticated', session: null });
        setRestoreError(
          error && typeof error === 'object' && 'safeMessage' in error
            ? String((error as { safeMessage: string }).safeMessage)
            : 'Oturum doğrulanamadı. Tekrar deneyin.',
        );
      }
    })();
    const updateNetwork = (state: Network.NetworkState) => {
      networkRevision += 1;
      const wasOnline = online;
      online = state.isConnected === true && state.isInternetReachable !== false;
      const downloadNetwork = !online ? 'none' : state.type === 'WIFI' ? 'wifi' :
        state.type === 'CELLULAR' ? 'cellular' :
        state.type === 'ETHERNET' ? 'ethernet' : 'unknown';
      services.downloadManager?.setNetworkType(downloadNetwork);
      if (online && !wasOnline) sync();
    };
    const networkSubscription = Network.addNetworkStateListener(updateNetwork);
    const initialNetworkRevision = networkRevision;
    void Network.getNetworkStateAsync().then((state) => {
      if (mounted && networkRevision === initialNetworkRevision) updateNetwork(state);
    }).catch(() => undefined);
    const appSubscription = AppState.addEventListener('change', (state) => {
      appState = state;
      if (state === 'active') sync();
      else services.getSyncCoordinator()?.cancel();
    });
    return () => {
      mounted = false;
      generation += 1;
      unsubscribe();
      networkSubscription?.remove?.();
      appSubscription.remove();
    };
  }, [services, sessionResolver, restoreSessionEnabled, setSessionState, setRestoreError, restoreAttempt]);

  useEffect(() => {
    if (providedServices) {
      return undefined;
    }
    return () => {
      void services.dispose();
    };
  }, [providedServices, services]);

  return <AppServicesContext.Provider value={services}>{children}</AppServicesContext.Provider>;
}

export function useAppServices(): AppServices {
  const ctx = useContext(AppServicesContext);
  if (!ctx) {
    throw new Error('useAppServices must be used within an AppServicesProvider.');
  }
  return ctx;
}

export function useOptionalAppServices(): AppServices | null {
  return useContext(AppServicesContext);
}
