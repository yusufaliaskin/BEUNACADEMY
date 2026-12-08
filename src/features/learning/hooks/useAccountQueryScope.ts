import type { UserId } from '@/contracts/models';
import { useAuthGate } from '@/providers/AuthGateContext';

export interface PersonalAccountScope {
  /** Resolved authenticated user id, or null while unauthenticated/bootstrapping. */
  readonly accountId: UserId | null;
  readonly isAuthenticated: boolean;
  readonly isBootstrapping: boolean;
  /** True only when real authenticated user data may be queried and displayed. */
  readonly canAccessPersonalData: boolean;
  readonly isOfflineCached: boolean;
}

type ExtendedAuthGate = ReturnType<typeof useAuthGate> & {
  readonly authState?: string;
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

  const unauthenticated =
    authStatus === 'unauthenticated' ||
    authState === 'UNAUTHENTICATED' ||
    authState === 'RECOVERABLE_ERROR';

  return { authStatus, authState, isBootstrapping, unauthenticated };
}

/** Resolves the active account scope with strict unauthenticated and bootstrapping isolation. */
export function usePersonalAccountScope(
  accountIdOverride?: UserId | null,
): PersonalAccountScope {
  const auth = useAuthGate() as ExtendedAuthGate;
  const { authStatus, authState, isBootstrapping, unauthenticated } = readAuthFlags(auth);

  if (accountIdOverride === null) {
    return {
      accountId: null,
      isAuthenticated: false,
      isBootstrapping: false,
      canAccessPersonalData: false,
      isOfflineCached: false,
    };
  }

  if (accountIdOverride !== undefined) {
    const allowed = Boolean(accountIdOverride) && !isBootstrapping && authStatus !== 'unauthenticated';
    return {
      accountId: allowed ? accountIdOverride : null,
      isAuthenticated: allowed,
      isBootstrapping,
      canAccessPersonalData: allowed,
      isOfflineCached:
        allowed && Boolean(auth.session?.isOfflineCached || auth.isOfflineRestored),
    };
  }

  const sessionAccountId = auth.session?.user.id ?? null;
  const isAuthenticated =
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
    isBootstrapping,
    canAccessPersonalData: isAuthenticated,
    isOfflineCached:
      isAuthenticated && Boolean(auth.session?.isOfflineCached || auth.isOfflineRestored),
  };
}

/** Returns true only when personal TanStack Query hooks are permitted to fire for the accountId. */
export function usePersonalQueryEnabled(
  accountId: UserId | null | undefined,
  extraEnabled = true,
): boolean {
  const auth = useAuthGate() as ExtendedAuthGate;
  const { authStatus, isBootstrapping } = readAuthFlags(auth);
  return (
    Boolean(accountId) &&
    extraEnabled &&
    !isBootstrapping &&
    authStatus !== 'unauthenticated'
  );
}
