import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError, Result } from '@/contracts/errors';
import type {
  AuthCallbackSession,
  AuthSession,
  PasswordResetInput,
  SignInInput,
  SignUpInput,
  SignUpOutcome,
} from '@/contracts/models';
import type { AuthRepository } from '@/contracts/repositories';
import { accountQueryKeys, defaultAccountScopeManager } from '@/services/auth/accountScope';

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.data;
}

/** Queries the current authenticated session from AuthRepository. */
export function useSession(repo: AuthRepository) {
  const accountId = defaultAccountScopeManager.getAccountId();
  return useQuery<AuthSession | null, AppError>({
    queryKey: accountQueryKeys(accountId).session,
    queryFn: async () => unwrapResult(await repo.getSession()),
    staleTime: 60_000,
  });
}

/** Signs in with email + password and invalidates/transitions account-scoped queries. */
export function useSignIn(repo: AuthRepository) {
  const queryClient = useQueryClient();
  return useMutation<AuthSession, AppError, SignInInput>({
    mutationFn: async (input) => unwrapResult(await repo.signInWithPassword(input)),
    onSuccess: (session) => {
      defaultAccountScopeManager.transitionAccount(session.user.id, queryClient);
      queryClient.setQueryData(accountQueryKeys(session.user.id).session, session);
    },
  });
}

/** Policy-gated sign-up mutation. */
export function useSignUp(repo: AuthRepository) {
  const queryClient = useQueryClient();
  return useMutation<SignUpOutcome, AppError, SignUpInput>({
    mutationFn: async (input) => unwrapResult(await repo.signUp(input)),
    onSuccess: (outcome) => {
      if (outcome.session) {
        defaultAccountScopeManager.transitionAccount(outcome.session.user.id, queryClient);
        queryClient.setQueryData(
          accountQueryKeys(outcome.session.user.id).session,
          outcome.session,
        );
      }
    },
  });
}

/** Requests a password reset email with allowlisted redirect URL. */
export function useResetPassword(repo: AuthRepository) {
  return useMutation<void, AppError, PasswordResetInput>({
    mutationFn: async (input) => unwrapResult(await repo.requestPasswordReset(input)),
  });
}

/** Exchanges a validated PKCE callback URL for a session. */
export function useExchangeAuthCode(repo: AuthRepository) {
  const queryClient = useQueryClient();
  return useMutation<AuthCallbackSession, AppError, string>({
    mutationFn: async (callbackUrl) => unwrapResult(await repo.exchangeAuthCode(callbackUrl)),
    onSuccess: (session) => {
      defaultAccountScopeManager.transitionAccount(session.user.id, queryClient);
      queryClient.setQueryData(accountQueryKeys(session.user.id).session, session);
    },
  });
}

/** Signs out and clears all private account-scoped cached queries. */
export function useSignOut(repo: AuthRepository) {
  const queryClient = useQueryClient();
  return useMutation<void, AppError, { readonly clearPendingOnConfirm?: boolean } | undefined>({
    mutationFn: async (options) => unwrapResult(await repo.signOut(options)),
    onSettled: () => {
      defaultAccountScopeManager.transitionAccount(null, queryClient);
    },
  });
}
