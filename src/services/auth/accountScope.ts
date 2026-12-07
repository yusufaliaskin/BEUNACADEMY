import type { QueryClient } from '@tanstack/react-query';
import { AppError, err, type Result } from '@/contracts/errors';
import type { CourseId, CourseListQuery, LessonId, UserId } from '@/contracts/models';

/** Canonical aborted-request error returned when an account transition invalidates an in-flight call. */
export function accountAbortedResult<T>(): Result<T> {
  return err(
    new AppError({
      code: 'NETWORK',
      messageKey: 'error.aborted',
      safeMessage: 'İstek hesap değişikliği nedeniyle iptal edildi.',
      retryable: false,
      causeCode: 'ABORT_ERR',
    }),
  );
}

/**
 * Account-scoped TanStack Query key factory.
 * Guarantees Account A and Account B never share cached private state.
 */
export function accountQueryKeys(accountId: UserId | null) {
  const scope = accountId ?? 'anonymous';
  return {
    all: ['account', scope] as const,
    session: ['account', scope, 'auth', 'session'] as const,
    categories: ['account', scope, 'catalog', 'categories'] as const,
    courses: (query?: CourseListQuery) =>
      ['account', scope, 'catalog', 'courses', query ?? {}] as const,
    courseDetail: (courseIdOrSlug: string) =>
      ['account', scope, 'catalog', 'course', courseIdOrSlug] as const,
    lessonDetail: (courseId: CourseId, lessonId: LessonId) =>
      ['account', scope, 'catalog', 'lesson', courseId, lessonId] as const,
    enrollment: (courseId: CourseId) => ['account', scope, 'enrollment', courseId] as const,
  };
}

export type AccountTransitionListener = (
  nextAccountId: UserId | null,
  queryClient?: QueryClient,
) => void;

/**
 * Coordinates account transitions by aborting in-flight requests from the previous
 * account epoch and clearing private QueryClient cache entries.
 */
export class AccountScopeManager {
  private currentAccountId: UserId | null = null;
  private epoch = 0;
  private abortController = new AbortController();
  private readonly transitionListeners = new Set<AccountTransitionListener>();

  /** Registers a listener invoked atomically whenever `transitionAccount` changes the active account. */
  onTransition(listener: AccountTransitionListener): () => void {
    this.transitionListeners.add(listener);
    return () => {
      this.transitionListeners.delete(listener);
    };
  }

  getAccountId(): UserId | null {
    return this.currentAccountId;
  }

  getEpoch(): number {
    return this.epoch;
  }

  getAbortSignal(): AbortSignal {
    return this.abortController.signal;
  }

  captureRequestContext(): { readonly epoch: number; readonly signal: AbortSignal } {
    return {
      epoch: this.epoch,
      signal: this.abortController.signal,
    };
  }

  isStale(epoch: number, signal?: AbortSignal): boolean {
    return Boolean(signal?.aborted) || epoch !== this.epoch;
  }

  /**
   * Transitions to `nextAccountId`. When the account changes, aborts all in-flight
   * operations for the prior account and removes all cached queries belonging to it.
   */
  transitionAccount(nextAccountId: UserId | null, queryClient?: QueryClient): boolean {
    if (nextAccountId === this.currentAccountId) {
      return false;
    }

    const previousScope = this.currentAccountId ?? 'anonymous';
    this.abortController.abort('account_switched');
    this.abortController = new AbortController();
    this.epoch += 1;
    this.currentAccountId = nextAccountId;

    if (queryClient) {
      const isPreviousAccountQuery = (query: { queryKey: readonly unknown[] }) => {
        const key = query.queryKey;
        return Array.isArray(key) && key[0] === 'account' && key[1] === previousScope;
      };
      void queryClient.cancelQueries({ predicate: isPreviousAccountQuery });
      queryClient.removeQueries({ predicate: isPreviousAccountQuery });
    }

    for (const listener of this.transitionListeners) {
      listener(nextAccountId, queryClient);
    }

    return true;
  }
}

export const defaultAccountScopeManager = new AccountScopeManager();
