import type { UserId } from '@/contracts/models';
import { useAuthGate } from '@/providers/AuthGateContext';

export interface PersonalAccountScope {
  /** Resolved authenticated user id, or null in guest/unauthenticated/bootstrapping states. */
  readonly accountId: UserId | null;
  readonly isAuthenticated: boolean;
  readonly isGuest: boolean;
  readonly isBootstrapping: boolean;
  /** True only when real authenticated user data may be queried and displayed. */
  readonly canAccessPersonalData: boolean;
  readonly isOfflineCached: boolean;
}

type ExtendedAuthGate = ReturnType<typeof useAuthGate> & {
  readonly authState?: string;
  readonly isGuest?: boolean;
  readonly isBootstrapping?: boolean;
  readonly isOfflineRestored?: boolean;
};

function readAuthFlags(auth: ExtendedAuthGate) {
  const authStatus = String(auth.status);
  const authState = auth.authState;

  const isBootstrapping =
    Boolean(auth.isBootstrapping) ||
    auth.isLoading ||
    authStatus === 'loading' ||
    authState === 'BOOTSTRAPPING' ||
    authState === 'AUTHENTICATING' ||
    authState === 'SIGNING_OUT';

  const explicitGuest =
    Boolean(auth.isGuest) ||
    authStatus === 'guest' ||
    authState === 'GUEST';

  const unauthenticated =
    explicitGuest ||
    authStatus === 'unauthenticated' ||
    authState === 'UNAUTHENTICATED' ||
    authState === 'RECOVERABLE_ERROR';

  return { authStatus, authState, isBootstrapping, explicitGuest, unauthenticated };
}

/**
 * Resolves the active account scope with strict guest, unauthenticated, and
 * bootstrapping isolation. Never leaks a stale session into guest mode.
 */
export function usePersonalAccountScope(
  accountIdOverride?: UserId | null,
): PersonalAccountScope {
  const auth = useAuthGate() as ExtendedAuthGate;
  const { authStatus, authState, isBootstrapping, explicitGuest, unauthenticated } =
    readAuthFlags(auth);

  if (accountIdOverride === null) {
    return {
      accountId: null,
      isAuthenticated: false,
      isGuest: true,
      isBootstrapping: false,
      canAccessPersonalData: false,
      isOfflineCached: false,
    };
  }

  if (accountIdOverride !== undefined) {
    const allowed =
      Boolean(accountIdOverride) &&
      !isBootstrapping &&
      !explicitGuest &&
      authStatus !== 'unauthenticated';
    return {
      accountId: allowed ? accountIdOverride : null,
      isAuthenticated: allowed,
      isGuest: !allowed && !isBootstrapping,
      isBootstrapping,
      canAccessPersonalData: allowed,
      isOfflineCached:
        allowed && Boolean(auth.session?.isOfflineCached || auth.isOfflineRestored),
    };
  }

  const sessionAccountId = auth.session?.user.id ?? null;
  const isAuthenticated =
    !explicitGuest &&
    !unauthenticated &&
    !isBootstrapping &&
    auth.isAuthenticated === true &&
    (authStatus === 'authenticated' ||
      authState === 'AUTHENTICATED' ||
      authState === 'OFFLINE_RESTORED') &&
    Boolean(sessionAccountId);

  return {
    accountId: isAuthenticated ? sessionAccountId : null,
    isAuthenticated,
    isGuest: !isAuthenticated && !isBootstrapping,
    isBootstrapping,
    canAccessPersonalData: isAuthenticated,
    isOfflineCached:
      isAuthenticated && Boolean(auth.session?.isOfflineCached || auth.isOfflineRestored),
  };
}

/**
 * Returns true only when personal TanStack Query hooks are permitted to fire
 * for the given accountId (authenticated, non-guest, non-bootstrapping).
 */
export function usePersonalQueryEnabled(
  accountId: UserId | null | undefined,
  extraEnabled = true,
): boolean {
  const auth = useAuthGate() as ExtendedAuthGate;
  const { authStatus, isBootstrapping, explicitGuest } = readAuthFlags(auth);
  return (
    Boolean(accountId) &&
    extraEnabled &&
    !isBootstrapping &&
    !explicitGuest &&
    authStatus !== 'unauthenticated' &&
    (auth.isAuthenticated || authStatus === 'authenticated')
  );
}
