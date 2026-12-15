import { QueryClient } from '@tanstack/react-query';
import { AccountScopeManager, accountQueryKeys } from '@/services/auth/accountScope';

describe('V12.3 cache isolation regression', () => {
  let queryClient: QueryClient;
  let manager: AccountScopeManager;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
    manager = new AccountScopeManager();
  });

  afterEach(() => {
    queryClient.clear();
  });

  it('AccountScopeManager starts with null account and epoch 0', () => {
    expect(manager.getAccountId()).toBeNull();
    expect(manager.getEpoch()).toBe(0);
    expect(manager.getAbortSignal().aborted).toBe(false);
  });

  it('transitionAccount clears previous account queries from QueryClient on switch', () => {
    const keysA = accountQueryKeys('user-a');

    manager.transitionAccount('user-a');

    queryClient.setQueryData(keysA.categories, [{ id: 'cat-1', name: 'Linux' }]);
    queryClient.setQueryData(keysA.courses({}), { items: [{ id: 'c1' }], hasMore: false, nextCursor: null });
    queryClient.setQueryData(keysA.courseDetail('linux-101'), { id: 'linux-101', title: 'Linux 101' });

    expect(queryClient.getQueryData(keysA.categories)).toBeDefined();

    manager.transitionAccount('user-b', queryClient);

    expect(queryClient.getQueryData(keysA.categories)).toBeUndefined();
    expect(queryClient.getQueryData(keysA.courses({}))).toBeUndefined();
    expect(queryClient.getQueryData(keysA.courseDetail('linux-101'))).toBeUndefined();
  });

  it('transitionAccount preserves queries from accounts other than the previous one', () => {
    const keysA = accountQueryKeys('user-a');
    const keysB = accountQueryKeys('user-b');

    manager.transitionAccount('user-a');

    queryClient.setQueryData(keysA.categories, [{ id: 'a-cat' }]);
    queryClient.setQueryData(keysB.categories, [{ id: 'b-cat' }]);

    manager.transitionAccount('user-b', queryClient);

    expect(queryClient.getQueryData(keysA.categories)).toBeUndefined();
    expect(queryClient.getQueryData(keysB.categories)).toEqual([{ id: 'b-cat' }]);
  });

  it('transitionAccount aborts in-flight signals and bumps epoch', () => {
    manager.transitionAccount('user-a');
    expect(manager.getEpoch()).toBe(1);

    const signalBefore = manager.getAbortSignal();
    expect(signalBefore.aborted).toBe(false);

    manager.transitionAccount('user-b');
    expect(manager.getEpoch()).toBe(2);
    expect(signalBefore.aborted).toBe(true);

    const signalAfter = manager.getAbortSignal();
    expect(signalAfter.aborted).toBe(false);
    expect(signalAfter).not.toBe(signalBefore);
  });

  it('transitionAccount returns false when same account is set again', () => {
    manager.transitionAccount('user-a');
    const changed = manager.transitionAccount('user-a');
    expect(changed).toBe(false);
    expect(manager.getEpoch()).toBe(1);
  });

  it('isStale detects stale epoch and aborted signal', () => {
    const captured = manager.captureRequestContext();
    expect(manager.isStale(captured.epoch)).toBe(false);

    manager.transitionAccount('user-a');
    expect(manager.isStale(captured.epoch)).toBe(true);
    expect(manager.isStale(manager.getEpoch())).toBe(false);
    expect(manager.isStale(captured.epoch, captured.signal)).toBe(true);
  });

  it('transition listeners are invoked atomically on account change', () => {
    const calls: string[] = [];
    manager.onTransition((nextId) => {
      calls.push(`transition:${nextId}`);
    });

    manager.transitionAccount('user-a');
    manager.transitionAccount('user-b');
    manager.transitionAccount('user-b');

    expect(calls).toEqual(['transition:user-a', 'transition:user-b']);
  });

  it('listener unsubscribe prevents further invocations', () => {
    const calls: string[] = [];
    const unsub = manager.onTransition((nextId) => {
      calls.push(nextId ?? 'null');
    });

    manager.transitionAccount('user-a');
    unsub();
    manager.transitionAccount('user-b');

    expect(calls).toEqual(['user-a']);
  });

  it('accountQueryKeys produces unique keys per account for all key factories', () => {
    const keysA = accountQueryKeys('user-a');
    const keysB = accountQueryKeys('user-b');

    expect(keysA.all).not.toEqual(keysB.all);
    expect(keysA.session).not.toEqual(keysB.session);
    expect(keysA.categories).not.toEqual(keysB.categories);
    expect(keysA.courses({})).not.toEqual(keysB.courses({}));
    expect(keysA.courseDetail('x')).not.toEqual(keysB.courseDetail('x'));
    expect(keysA.enrollment('c1')).not.toEqual(keysB.enrollment('c1'));
    expect(keysA.lessonDetail('c1', 'l1')).not.toEqual(keysB.lessonDetail('c1', 'l1'));
  });

  it('anonymous account uses "anonymous" scope, not null', () => {
    const keys = accountQueryKeys(null);
    expect(keys.all).toEqual(['account', 'anonymous']);
    expect(keys.categories).toEqual(['account', 'anonymous', 'catalog', 'categories']);
  });
});
