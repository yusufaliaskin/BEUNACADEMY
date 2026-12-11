import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppError, type Result } from '@/contracts/errors';
import type { Category, CourseListQuery, CourseSummary, PaginatedResult, UserId } from '@/contracts/models';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import type { PublicCatalogCategory, PublicCatalogCourseDetail, PublicCatalogCourseSummary, PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';

function unwrap<T>(result: Result<T>): T { if (!result.ok) throw result.error; return result.data; }

function fromLegacyCategory(category: Category): PublicCatalogCategory { return { slug: category.slug, name: category.name }; }
function fromLegacyCourse(course: CourseSummary): PublicCatalogCourseSummary {
  return {
    id: course.id, slug: course.slug, title: course.title, subtitle: course.subtitle,
    description: course.description, coverKey: course.coverKey, coverUrl: course.coverUrl,
    difficulty: course.difficulty, language: course.language, estimatedMinutes: course.estimatedMinutes,
    category: course.category ? { slug: course.category.slug, name: course.category.name } : null,
  };
}

function unavailableError(): AppError {
  return new AppError({ code: 'NETWORK', messageKey: 'catalog.unavailable', safeMessage: 'Katalog kaynağı kullanılamıyor.' });
}

function unavailable<T>(): Result<T> {
  return { ok: false, error: unavailableError() };
}

async function listFrom(repo: PublicCatalogRepository | null, fallback: SupabaseCatalogRepository | null, query: CourseListQuery, accountId: UserId | null): Promise<Result<PaginatedResult<PublicCatalogCourseSummary>>> {
  if (repo) return repo.listCourses(query);
  if (!fallback) return unavailable();
  let fallbackQuery = query;
  if (query.category) {
    const categories = await fallback.listCategories();
    if (!categories.ok) return categories;
    const category = categories.data.find((item) => item.slug === query.category || item.id === query.category);
    if (!category) return { ok: true, data: { items: [], nextCursor: null, hasMore: false } };
    fallbackQuery = { ...query, category: category.id };
  }
  const result = await fallback.listCourses(fallbackQuery);
  return result.ok ? { ok: true, data: { ...result.data, items: result.data.items.map(fromLegacyCourse) } } : result;
}

export function useCatalogBrowse(
  publicRepo: PublicCatalogRepository | null,
  fallbackRepo: SupabaseCatalogRepository | null,
  query: CourseListQuery = {},
  enabled = true,
  accountId: UserId | null = null,
) {
  const source = publicRepo ? 'public' : 'fallback';
  const categoriesQuery = useQuery<readonly PublicCatalogCategory[], AppError>({
    queryKey: ['catalog-browse', source, accountId ?? 'public', 'categories'],
    queryFn: async () => {
      if (publicRepo) return unwrap(await publicRepo.listCategories());
      if (!fallbackRepo) throw unavailableError();
      return unwrap(await fallbackRepo.listCategories()).map(fromLegacyCategory);
    },
    enabled: enabled && Boolean(publicRepo || fallbackRepo), staleTime: 5 * 60_000, refetchOnWindowFocus: false,
  });
  const coursesQuery = useQuery<PaginatedResult<PublicCatalogCourseSummary>, AppError>({
    queryKey: ['catalog-browse', source, accountId ?? 'public', 'courses', query],
    queryFn: async () => unwrap(await listFrom(publicRepo, fallbackRepo, query, accountId)),
    enabled: enabled && Boolean(publicRepo || fallbackRepo), staleTime: 5 * 60_000, refetchOnWindowFocus: false,
  });
  const listCourses = useMemo(() => (nextQuery: CourseListQuery) => listFrom(publicRepo, fallbackRepo, nextQuery, accountId), [accountId, fallbackRepo, publicRepo]);
  return { categoriesQuery, coursesQuery, listCourses };
}

export function usePublicCourse(repo: PublicCatalogRepository | null, slug: string, enabled = true) {
  return useQuery<PublicCatalogCourseDetail, AppError>({
    queryKey: ['catalog-browse', 'public', 'course', slug],
    queryFn: async () => {
      if (!repo) throw unavailableError();
      return unwrap(await repo.getCourse(slug));
    },
    enabled: enabled && Boolean(repo) && slug.trim().length > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
