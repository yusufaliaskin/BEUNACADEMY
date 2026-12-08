import { isPublicUnauthenticatedRoute } from '@/providers/AuthSceneBoundary';

describe('login-required public route policy', () => {
  it('keeps legal consent documents reachable during registration', () => {
    expect(isPublicUnauthenticatedRoute('/legal')).toBe(true);
    expect(isPublicUnauthenticatedRoute('/legal/kullanim-kosullari')).toBe(true);
  });

  it('keeps every product surface behind the auth gate', () => {
    expect(isPublicUnauthenticatedRoute('/home')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/(tabs)/explore')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/categories')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/course/python-temelleri')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/course-preview/python-temelleri')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/lesson/lesson-1')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/(tabs)/my-learning')).toBe(false);
    expect(isPublicUnauthenticatedRoute('/quiz/quiz-1')).toBe(false);
  });
});
