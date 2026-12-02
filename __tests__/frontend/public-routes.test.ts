import { isPublicCatalogBrowseRoute } from '@/providers/AuthSceneBoundary';

describe('guest public catalog routes', () => {
  it('allows catalog, category index, preview and curriculum routes', () => {
    expect(isPublicCatalogBrowseRoute('/home')).toBe(true);
    expect(isPublicCatalogBrowseRoute('/(tabs)/explore')).toBe(true);
    expect(isPublicCatalogBrowseRoute('/categories')).toBe(true);
    expect(isPublicCatalogBrowseRoute('/course/python-temelleri')).toBe(true);
    expect(isPublicCatalogBrowseRoute('/course/python-temelleri/curriculum')).toBe(true);
    expect(isPublicCatalogBrowseRoute('/course-preview/python-temelleri')).toBe(true);
  });

  it('keeps protected and unsafe routes behind the auth gate', () => {
    expect(isPublicCatalogBrowseRoute('/lesson/lesson-1')).toBe(false);
    expect(isPublicCatalogBrowseRoute('/(tabs)/my-learning')).toBe(false);
    expect(isPublicCatalogBrowseRoute('/quiz/quiz-1')).toBe(false);
    expect(isPublicCatalogBrowseRoute('/course-preview/../admin')).toBe(false);
  });
});