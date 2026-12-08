import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthSession } from '@/contracts';

export type AuthState =
  | 'BOOTSTRAPPING'
  | 'UNAUTHENTICATED'
  | 'GUEST'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'OFFLINE_RESTORED'
  | 'SIGNING_OUT'
  | 'RECOVERABLE_ERROR';

export type AuthGateStatus = 'loading' | 'unauthenticated' | 'guest' | 'authenticated';

export interface AuthGateContextValue {
  readonly status: AuthGateStatus;
  readonly authState: AuthState;
  readonly session: AuthSession | null;
  readonly isLoading: boolean;
  readonly isBootstrapping: boolean;
  readonly isAuthenticated: boolean;
  readonly isGuest: boolean;
  readonly isOfflineRestored: boolean;
  readonly restoreError: string | null;
  readonly setSessionState: (next: {
    status: AuthGateStatus;
    session: AuthSession | null;
    authState?: AuthState;
  }) => void;
  readonly setAuthState: (next: AuthState) => void;
  /** Synchronous read of the latest authState (immune to React render batching races). */
  readonly getAuthState: () => AuthState;
  readonly enterGuestMode: () => void;
  readonly exitGuestMode: () => void;
  readonly setRestoreError: (message: string | null) => void;
  readonly retrySessionRestore: () => void;
  readonly restoreAttempt: number;
  readonly signOutLocal: () => void;
}

function deriveAuthState(status: AuthGateStatus, session: AuthSession | null): AuthState {
  if (status === 'loading') return 'BOOTSTRAPPING';
  if (status === 'guest') return 'GUEST';
  if (status === 'authenticated' && session !== null) {
    return session.isOfflineCached ? 'OFFLINE_RESTORED' : 'AUTHENTICATED';
  }
  return 'UNAUTHENTICATED';
}

const AuthGateContext = createContext<AuthGateContextValue | null>(null);

export interface AuthGateProviderProps {
  children: React.ReactNode;
  initialStatus?: AuthGateStatus;
  initialSession?: AuthSession | null;
  /**
   * Optional async session resolver wired by B1 AuthRepository.
   * When omitted, resolves synchronously to initialStatus (default 'unauthenticated') with no fake login.
   */
  resolveSession?: () => Promise<AuthSession | null>;
}

export function AuthGateProvider({
  children,
  initialStatus,
  initialSession = null,
  resolveSession,
}: AuthGateProviderProps) {
  const resolvedInitialStatus: AuthGateStatus =
    initialStatus ?? (resolveSession ? 'loading' : initialSession ? 'authenticated' : 'unauthenticated');
  const resolvedInitialSession: AuthSession | null =
    resolvedInitialStatus === 'authenticated' ? initialSession : null;

  const [status, setStatus] = useState<AuthGateStatus>(resolvedInitialStatus);
  const [authState, setAuthStateRaw] = useState<AuthState>(() =>
    deriveAuthState(resolvedInitialStatus, resolvedInitialSession),
  );
  const authStateRef = useRef<AuthState>(authState);
  const updateAuthState = useCallback((next: AuthState | ((prev: AuthState) => AuthState)) => {
    if (typeof next === 'function') {
      setAuthStateRaw((prev) => {
        const computed = next(prev);
        authStateRef.current = computed;
        return computed;
      });
    } else {
      authStateRef.current = next;
      setAuthStateRaw(next);
    }
  }, []);
  const getAuthState = useCallback(() => authStateRef.current, []);
  const [session, setSession] = useState<AuthSession | null>(resolvedInitialSession);
  const [restoreError, setRestoreErrorState] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  // Tracks the committed status so a late resolveSession result can never override
  // an interactive transition (guest mode, sign-in) that landed while it was pending.
  const statusRef = useRef<AuthGateStatus>(resolvedInitialStatus);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    if (!resolveSession) return;
    let active = true;
    resolveSession()
      .then((resolved) => {
        if (!active || statusRef.current !== 'loading') return;
        const nextStatus: AuthGateStatus = resolved ? 'authenticated' : 'unauthenticated';
        setSession(resolved);
        setStatus(nextStatus);
        updateAuthState(deriveAuthState(nextStatus, resolved));
        setRestoreErrorState(null);
      })
      .catch(() => {
        if (!active || statusRef.current !== 'loading') return;
        setSession(null);
        setStatus('unauthenticated');
        updateAuthState('RECOVERABLE_ERROR');
        setRestoreErrorState('Oturum doğrulanamadı. Tekrar deneyin.');
      });
    return () => {
      active = false;
    };
  }, [resolveSession, restoreAttempt, updateAuthState]);

  const setSessionState = useCallback(
    (next: { status: AuthGateStatus; session: AuthSession | null; authState?: AuthState }) => {
      // Guest / unauthenticated / loading states NEVER carry an authenticated session.
      const normalizedSession = next.status === 'authenticated' ? next.session : null;
      const normalizedStatus: AuthGateStatus =
        next.status === 'authenticated' && normalizedSession === null ? 'unauthenticated' : next.status;
      setStatus(normalizedStatus);
      setSession(normalizedSession);
      updateAuthState(next.authState ?? deriveAuthState(normalizedStatus, normalizedSession));
      setRestoreErrorState(null);
    },
    [updateAuthState],
  );

  const setAuthState = useCallback((next: AuthState) => {
    updateAuthState(next);
    if (next === 'GUEST') {
      setSession(null);
      setStatus('guest');
      setRestoreErrorState(null);
    } else if (next === 'UNAUTHENTICATED' || next === 'SIGNING_OUT') {
      setSession(null);
      setStatus('unauthenticated');
    } else if (next === 'BOOTSTRAPPING') {
      setStatus('loading');
    } else if (next === 'RECOVERABLE_ERROR') {
      setSession(null);
      setStatus('unauthenticated');
    }
  }, [updateAuthState]);

  const enterGuestMode = useCallback(() => {
    setSession(null);
    setStatus('guest');
    updateAuthState('GUEST');
    setRestoreErrorState(null);
  }, [updateAuthState]);

  const exitGuestMode = useCallback(() => {
    setSession((prev) => prev);
    setStatus((prev) => (prev === 'guest' ? 'unauthenticated' : prev));
    updateAuthState((prev) => (prev === 'GUEST' ? 'UNAUTHENTICATED' : prev));
  }, [updateAuthState]);

  const setRestoreError = useCallback((message: string | null) => {
    setRestoreErrorState(message);
    if (message) {
      updateAuthState((prev) => (prev === 'AUTHENTICATED' || prev === 'OFFLINE_RESTORED' ? prev : 'RECOVERABLE_ERROR'));
    }
  }, [updateAuthState]);

  const signOutLocal = useCallback(() => {
    setSession(null);
    setStatus('unauthenticated');
    updateAuthState('UNAUTHENTICATED');
    setRestoreErrorState(null);
  }, [updateAuthState]);

  const retrySessionRestore = useCallback(() => {
    setRestoreErrorState(null);
    setSession(null);
    setStatus('loading');
    updateAuthState('BOOTSTRAPPING');
    setRestoreAttempt((attempt) => attempt + 1);
  }, [updateAuthState]);

  const value = useMemo<AuthGateContextValue>(
    () => {
      const isAuthenticated =
        status === 'authenticated' &&
        session !== null &&
        (authState === 'AUTHENTICATED' || authState === 'OFFLINE_RESTORED');
      const isGuest = status === 'guest' || authState === 'GUEST';
      return {
        status,
        authState,
        session: isAuthenticated ? session : null,
        isLoading: status === 'loading' || authState === 'BOOTSTRAPPING',
        isBootstrapping: status === 'loading' || authState === 'BOOTSTRAPPING',
        isAuthenticated,
        isGuest,
        isOfflineRestored: isAuthenticated && (authState === 'OFFLINE_RESTORED' || session?.isOfflineCached === true),
        restoreError,
        setSessionState,
        setAuthState,
        getAuthState,
        enterGuestMode,
        exitGuestMode,
        setRestoreError,
        retrySessionRestore,
        restoreAttempt,
        signOutLocal,
      };
    },
    [
      status,
      authState,
      session,
      restoreError,
      setSessionState,
      setAuthState,
      getAuthState,
      enterGuestMode,
      exitGuestMode,
      setRestoreError,
      retrySessionRestore,
      restoreAttempt,
      signOutLocal,
    ],
  );

  return <AuthGateContext.Provider value={value}>{children}</AuthGateContext.Provider>;
}

export function useAuthGate(): AuthGateContextValue {
  const ctx = useContext(AuthGateContext);
  if (ctx) return ctx;
  return {
    status: 'unauthenticated',
    authState: 'UNAUTHENTICATED',
    session: null,
    isLoading: false,
    isBootstrapping: false,
    isAuthenticated: false,
    isGuest: false,
    isOfflineRestored: false,
    restoreError: null,
    setSessionState: () => {},
    setAuthState: () => {},
    getAuthState: () => 'UNAUTHENTICATED',
    enterGuestMode: () => {},
    exitGuestMode: () => {},
    setRestoreError: () => {},
    retrySessionRestore: () => {},
    restoreAttempt: 0,
    signOutLocal: () => {},
  };
}

export async function publishAuthenticatedSession(
  session: AuthSession,
  setSessionState: AuthGateContextValue['setSessionState'],
  setRestoreError: AuthGateContextValue['setRestoreError'],
  transitionAccount?: (accountId: string) => Promise<void>,
): Promise<void> {
  try {
    await transitionAccount?.(session.user.id);
    setSessionState({
      status: 'authenticated',
      session,
      authState: session.isOfflineCached ? 'OFFLINE_RESTORED' : 'AUTHENTICATED',
    });
  } catch (error) {
    setSessionState({ status: 'unauthenticated', session: null, authState: 'RECOVERABLE_ERROR' });
    setRestoreError(
      error && typeof error === 'object' && 'safeMessage' in error
        ? String((error as { safeMessage: string }).safeMessage)
        : 'Hesap hazırlanamadı. Tekrar deneyin.',
    );
    throw error;
  }
}
