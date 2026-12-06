import { isCourseSortOption } from '@/features/courses/data/publicCatalogRepository';
import { SORT_LABELS } from '@/features/discovery/ui/catalogUiHelpers';

describe('V13F most-liked sort contract', () => {
  it('accepts the liked sort option and exposes Turkish/English labels', () => {
    expect(isCourseSortOption('liked')).toBe(true);
    expect(isCourseSortOption('unknown')).toBe(false);
    expect(SORT_LABELS.liked).toBe('En Çok Beğenilen');
  });
});
