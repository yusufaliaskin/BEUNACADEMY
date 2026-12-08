import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import type { QueryClient } from '@tanstack/react-query';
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
  const { getAuthState, setSessionState, setRestoreError, restoreAttempt, session } = useAuthGate();
  const offlineRestored = session?.isOfflineCached === true;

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
    let accountId: string | null = null;
    let ready = false;
    let generation = 0;
    let eventRevision = 0;
    const applySession = (nextSession: AuthSession | null, event?: string) => {
      if (!mounted) return;
      // When LoginScreen / RegisterScreen / MFA is actively orchestrating sign-in,
      // do not hijack the transition or prematurely publish AUTHENTICATED before MFA completes.
      const currentAuthState = getAuthState();
      // A late/queued empty snapshot (e.g. INITIAL_SESSION) must never hijack an
      // interactive sign-in. A real SIGNED_OUT (session revocation) is always honored.
      if (nextSession === null && currentAuthState === 'AUTHENTICATING' && event !== 'SIGNED_OUT') return;
      if (nextSession !== null && currentAuthState === 'AUTHENTICATING') {
        accountId = nextSession.user.id;
        return;
      }
      const nextAccountId = nextSession?.user.id ?? null;
      const sameAccount = nextAccountId === accountId && ready;
      if (!sameAccount) {
        ready = false;
        // Only show bootstrapping state during initial restore, never flash 'loading' over an interactive screen.
        if (restoreSessionEnabled && nextSession === null && event !== 'SIGNED_OUT' && currentAuthState === 'BOOTSTRAPPING') {
          setSessionState({ status: 'loading', session: null, authState: 'BOOTSTRAPPING' });
        }
      }
      accountId = nextAccountId;
      const version = ++generation;
      void services.transitionAccount(nextAccountId).then(() => {
        if (!mounted || version !== generation) return;
        ready = true;
        if (!restoreSessionEnabled) return;
        if (nextSession) {
          setSessionState({
            status: 'authenticated',
            session: nextSession,
            authState: nextSession.isOfflineCached ? 'OFFLINE_RESTORED' : 'AUTHENTICATED',
          });
          return;
        }
        // Preserve explicit GUEST mode when a background null snapshot resolves without SIGNED_OUT.
        if (event !== 'SIGNED_OUT' && getAuthState() === 'GUEST') {
          setSessionState({ status: 'guest', session: null, authState: 'GUEST' });
          return;
        }
        setSessionState({
          status: 'unauthenticated',
          session: null,
          authState: 'UNAUTHENTICATED',
        });
      }).catch((error: unknown) => {
        if (!mounted || version !== generation) return;
        ready = false;
        accountId = null;
        if (restoreSessionEnabled) {
          setSessionState({ status: 'unauthenticated', session: null, authState: 'RECOVERABLE_ERROR' });
          setRestoreError(
            error && typeof error === 'object' && 'safeMessage' in error
              ? String((error as { safeMessage: string }).safeMessage)
              : 'Oturum açılamadı. Tekrar deneyin.',
          );
        }
      });
    };
    const unsubscribe = services.auth.onAuthStateChange((nextSession, event) => {
      // Defer runtime work until Supabase has left its auth callback lock.
      eventRevision += 1;
      const receivedRevision = eventRevision;
      Promise.resolve().then(() => {
        if (mounted && receivedRevision === eventRevision) applySession(nextSession, event);
      });
    });
    const snapshotRevision = eventRevision;
    if (restoreSessionEnabled) void (async () => {
      try {
        const restored = sessionResolver
          ? await sessionResolver()
          : services.auth.getSessionSnapshot
            ? unwrapAuthSnapshot(await services.auth.getSessionSnapshot())
            : (() => { throw new Error('Session snapshot is unavailable.'); })();
        if (mounted && eventRevision === snapshotRevision) applySession(restored);
      } catch (error) {
        if (!mounted || eventRevision !== snapshotRevision) return;
        setSessionState({ status: 'unauthenticated', session: null, authState: 'RECOVERABLE_ERROR' });
        setRestoreError(
          error && typeof error === 'object' && 'safeMessage' in error
            ? String((error as { safeMessage: string }).safeMessage)
            : 'Oturum doğrulanamadı. Tekrar deneyin.',
        );
      }
    })();
    return () => {
      mounted = false;
      generation += 1;
      unsubscribe();
    };
  }, [services, sessionResolver, restoreSessionEnabled, getAuthState, setSessionState, setRestoreError, restoreAttempt]);

  // An offline-restored identity is revalidated when the app returns to the
  // foreground; a successful refresh replaces it with a server-backed session.
  useEffect(() => {
    if (!restoreSessionEnabled || !offlineRestored) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void services.auth.getSessionSnapshot?.().then((result) => {
        if (result.ok && result.data && !result.data.isOfflineCached) {
          setSessionState({ status: 'authenticated', session: result.data, authState: 'AUTHENTICATED' });
        }
      }).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [offlineRestored, restoreSessionEnabled, services, setSessionState]);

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
