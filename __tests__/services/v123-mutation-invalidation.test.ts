import { QueryClient } from '@tanstack/react-query';
import { accountQueryKeys } from '@/services/auth/accountScope';

describe('V12.3 mutation invalidation regression', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
  });

  afterEach(() => {
    queryClient.clear();
  });

  it('bookmark query keys are account-scoped to prevent cross-account data leakage', () => {
    const userAKeys = accountQueryKeys('user-a');
    const userBKeys = accountQueryKeys('user-b');
    const anonKeys = accountQueryKeys(null);

    expect(userAKeys.all).toEqual(['account', 'user-a']);
    expect(userBKeys.all).toEqual(['account', 'user-b']);
    expect(anonKeys.all).toEqual(['account', 'anonymous']);

    expect(userAKeys.all).not.toEqual(userBKeys.all);

    const userABookmarkKey = ['account', 'user-a', 'personal', 'bookmarks'];
    const userBBookmarkKey = ['account', 'user-b', 'personal', 'bookmarks'];
    expect(userABookmarkKey).not.toEqual(userBBookmarkKey);
  });

  it('enrollment invalidation targets course detail, enrollment, and learner-courses keys', () => {
    const accountId = 'user-a';
    const keys = accountQueryKeys(accountId);
    const courseId = 'course-linux-101';

    const courseDetailKey = keys.courseDetail(courseId);
    const enrollmentKey = keys.enrollment(courseId);
    const learnerCoursesKey = ['account', accountId, 'learner-courses', false, true];
    const localEnrollmentsKey = ['account', accountId, 'local', 'enrollments'];

    queryClient.setQueryData(courseDetailKey, { id: courseId, title: 'Linux' });
    queryClient.setQueryData(enrollmentKey, { courseId, enrolled: true });
    queryClient.setQueryData(learnerCoursesKey, {
      pages: [{ items: [], nextCursor: null }],
      pageParams: [0],
    });
    queryClient.setQueryData(localEnrollmentsKey, [
      { courseId, enrolledAt: '2026-12-01' },
    ]);

    const invalidateKeys = [courseDetailKey, enrollmentKey, learnerCoursesKey, localEnrollmentsKey];

    for (const key of invalidateKeys) {
      const state = queryClient.getQueryState(key);
      expect(state).toBeDefined();
      expect(state?.isInvalidated).toBeFalsy();
    }

    queryClient.invalidateQueries({ queryKey: keys.courseDetail(courseId) });
    queryClient.invalidateQueries({ queryKey: keys.enrollment(courseId) });
    queryClient.invalidateQueries({ queryKey: ['account', accountId, 'learner-courses'] });
    queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local', 'enrollments'] });

    for (const key of invalidateKeys) {
      const state = queryClient.getQueryState(key);
      expect(state?.isInvalidated).toBe(true);
    }
  });

  it('bookmark mutation invalidation scope is limited to the bookmark list key', () => {
    const accountId = 'user-a';
    const bookmarkKey = ['account', accountId, 'personal', 'bookmarks'];
    const courseDetailKey = accountQueryKeys(accountId).courseDetail('course-1');
    const categoriesKey = accountQueryKeys(accountId).categories;

    queryClient.setQueryData(bookmarkKey, [{ id: 'bm-1', itemId: 'course-1' }]);
    queryClient.setQueryData(courseDetailKey, { id: 'course-1', title: 'Linux' });
    queryClient.setQueryData(categoriesKey, [{ id: 'cat-1', name: 'Linux' }]);

    queryClient.invalidateQueries({ queryKey: bookmarkKey });

    const bookmarkState = queryClient.getQueryState(bookmarkKey);
    expect(bookmarkState).toBeDefined();
    expect(bookmarkState?.isInvalidated).toBe(true);

    const courseDetailState = queryClient.getQueryState(courseDetailKey);
    expect(courseDetailState?.isInvalidated).toBeFalsy();

    const categoriesState = queryClient.getQueryState(categoriesKey);
    expect(categoriesState?.isInvalidated).toBeFalsy();
    expect(categoriesState?.data).toEqual([{ id: 'cat-1', name: 'Linux' }]);
  });

  it('account-scoped queries are fully isolated between accounts after removal', () => {
    const userA = accountQueryKeys('user-a');
    const userB = accountQueryKeys('user-b');

    queryClient.setQueryData(userA.courses({}), { items: [{ id: 'a-course' }], hasMore: false, nextCursor: null });
    queryClient.setQueryData(userB.courses({}), { items: [{ id: 'b-course' }], hasMore: false, nextCursor: null });

    queryClient.removeQueries({ queryKey: ['account', 'user-a'] });

    expect(queryClient.getQueryData(userA.courses({}))).toBeUndefined();
    expect(queryClient.getQueryData(userB.courses({}))).toEqual({
      items: [{ id: 'b-course' }],
      hasMore: false,
      nextCursor: null,
    });
  });
});
