import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthSession } from '@/contracts';

export type AuthGateStatus = 'loading' | 'unauthenticated' | 'authenticated';

export interface AuthGateContextValue {
  readonly status: AuthGateStatus;
  readonly session: AuthSession | null;
  readonly isLoading: boolean;
  readonly isAuthenticated: boolean;
  readonly restoreError: string | null;
  readonly setSessionState: (next: { status: AuthGateStatus; session: AuthSession | null }) => void;
  readonly setRestoreError: (message: string | null) => void;
  readonly retrySessionRestore: () => void;
  readonly restoreAttempt: number;
  readonly signOutLocal: () => void;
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
  const [status, setStatus] = useState<AuthGateStatus>(
    initialStatus ?? (resolveSession ? 'loading' : initialSession ? 'authenticated' : 'unauthenticated'),
  );
  const [session, setSession] = useState<AuthSession | null>(initialSession);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  useEffect(() => {
    if (!resolveSession) return;
    let active = true;
    resolveSession()
      .then((resolved) => {
        if (!active) return;
        setSession(resolved);
        setStatus(resolved ? 'authenticated' : 'unauthenticated');
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setStatus('unauthenticated');
        setRestoreError('Oturum doğrulanamadı. Tekrar deneyin.');
      });
    return () => {
      active = false;
    };
  }, [resolveSession, restoreAttempt]);

  const setSessionState = useCallback(
    (next: { status: AuthGateStatus; session: AuthSession | null }) => {
      setStatus(next.status);
      setSession(next.session);
      setRestoreError(null);
    },
    [],
  );

  const signOutLocal = useCallback(() => {
    setSession(null);
    setStatus('unauthenticated');
    setRestoreError(null);
  }, []);

  const retrySessionRestore = useCallback(() => {
    setRestoreError(null);
    setSession(null);
    setStatus('loading');
    setRestoreAttempt((attempt) => attempt + 1);
  }, []);

  const value = useMemo<AuthGateContextValue>(
    () => ({
      status,
      session,
      isLoading: status === 'loading',
      isAuthenticated: status === 'authenticated' && session !== null,
      restoreError,
      setSessionState,
      setRestoreError,
      retrySessionRestore,
      restoreAttempt,
      signOutLocal,
    }),
    [status, session, restoreError, setSessionState, retrySessionRestore, restoreAttempt, signOutLocal],
  );

  return <AuthGateContext.Provider value={value}>{children}</AuthGateContext.Provider>;
}

export function useAuthGate(): AuthGateContextValue {
  const ctx = useContext(AuthGateContext);
  if (ctx) return ctx;
  return {
    status: 'unauthenticated',
    session: null,
    isLoading: false,
    isAuthenticated: false,
    restoreError: null,
    setSessionState: () => {},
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
  setSessionState({ status: 'loading', session: null });
  try {
    await transitionAccount?.(session.user.id);
    setSessionState({ status: 'authenticated', session });
  } catch (error) {
    setSessionState({ status: 'unauthenticated', session: null });
    setRestoreError(
      error && typeof error === 'object' && 'safeMessage' in error
        ? String((error as { safeMessage: string }).safeMessage)
        : 'Hesap hazırlanamadı. Tekrar deneyin.',
    );
    throw error;
  }
}
