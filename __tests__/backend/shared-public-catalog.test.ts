import { createClient } from '@supabase/supabase-js';
import { isCourseSortOption } from '@/features/courses/data/publicCatalogRepository';
import {
  SharedPublicCatalogRepository,
  type SharedCatalogDatabase,
} from '@/features/courses/data/sharedPublicCatalogRepository';

const course = {
  id: 'course-python', slug: 'python', title: 'Python', subtitle: null, description: null,
  cover_key: null, difficulty: 'beginner', language: 'tr', estimated_minutes: 90,
  category_id: 'cat-code', category_slug: 'code', category_name: 'Kodlama',
  published_at: '2026-11-30T00:00:00Z',
};

function createRepository(respond: (url: URL) => Response) {
  const fetcher = jest.fn(async (input: RequestInfo | URL) => respond(new URL(String(input))));
  const client = createClient<SharedCatalogDatabase>(
    'https://example.supabase.co', 'sb_publishable_fixture',
    { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetcher } },
  );
  return { repo: new SharedPublicCatalogRepository(() => ({ ok: true, data: client })), fetcher };
}

describe('shared public catalog contract', () => {
  it('queries published rows using the canonical view, server filters and stable pagination', async () => {
    const { repo, fetcher } = createRepository(() => Response.json([course, { ...course, id: 'second' }]));
    const result = await repo.listCourses({ category: 'code', query: 'python', sort: 'duration', cursor: '2', limit: 1 });
    expect(result).toMatchObject({
      ok: true, data: { items: [{ id: 'course-python', category: { slug: 'code' } }], nextCursor: '3', hasMore: true },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/rest/v1/v_course_catalog');
    expect(url.searchParams.get('published')).toBe('eq.true');
    expect(url.searchParams.get('category_slug')).toBe('eq.code');
    expect(url.searchParams.get('search_vector')).toBe('wfts(simple).python');
    expect(url.searchParams.get('order')).toContain('estimated_minutes.asc.nullslast,id.asc');
    expect(url.searchParams.get('offset')).toBe('2');
    expect(url.searchParams.get('limit')).toBe('2');
  });

  it('orders most-liked results globally with deterministic ties', async () => {
    const { repo, fetcher } = createRepository(() => Response.json([course, { ...course, id: 'second' }]));
    expect(isCourseSortOption('liked')).toBe(true);
    const result = await repo.listCourses({ sort: 'liked', limit: 12 });
    expect(result).toMatchObject({ ok: true });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('order')).toContain('like_count.desc.nullslast');
    expect(url.searchParams.get('order')).toContain('published_at.desc.nullslast');
    expect(url.searchParams.get('order')).toContain('id.asc');
  });

  it('builds the public course detail from headers and skips lesson content', async () => {
    const { repo, fetcher } = createRepository((url) => {
      if (url.pathname.endsWith('/v_course_catalog')) return Response.json([course]);
      if (url.pathname.endsWith('/course_modules')) return Response.json([
        { id: 'module-1', course_id: course.id, name: 'Bölüm 1', description: null, position: 1 },
      ]);
      return Response.json([{ id: 'lesson-1', module_id: 'module-1', title: 'Ders 1', position: 1 }]);
    });
    expect(await repo.getCourse('python')).toMatchObject({
      ok: true, data: { modules: [{ id: 'module-1', title: 'Bölüm 1', lessons: [{ id: 'lesson-1', moduleId: 'module-1' }] }] },
    });
    const urls = fetcher.mock.calls.map(([input]) => new URL(String(input)));
    expect(urls.map((url) => url.pathname)).toEqual([
      '/rest/v1/v_course_catalog', '/rest/v1/course_modules', '/rest/v1/lessons',
    ]);
    expect(urls[2]?.searchParams.get('select')).toBe('id,module_id,title,position');
  });

  it('returns an error for an unavailable hosted relation', async () => {
    const { repo } = createRepository(() => Response.json({ code: 'PGRST205' }, { status: 404 }));
    expect(await repo.listCourses()).toMatchObject({ ok: false });
  });
});

