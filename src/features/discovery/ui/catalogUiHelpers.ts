import type { AppError } from '@/contracts/errors';
import type {
  BookmarkItem,
  CourseDifficulty,
  CourseSortOption,
  OperationId,
} from '@/contracts/models';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';

let defaultCatalogRepo: SupabaseCatalogRepository | null = null;
let defaultBookmarkRepo: SupabaseBookmarkRepository | null = null;
let defaultProfileRepo: SupabaseProfileRepository | null = null;

export function getDefaultCatalogRepo(): SupabaseCatalogRepository {
  if (!defaultCatalogRepo) {
    defaultCatalogRepo = new SupabaseCatalogRepository();
  }
  return defaultCatalogRepo;
}

export function getDefaultBookmarkRepo(): SupabaseBookmarkRepository {
  if (!defaultBookmarkRepo) {
    defaultBookmarkRepo = new SupabaseBookmarkRepository();
  }
  return defaultBookmarkRepo;
}

export function getDefaultProfileRepo(): SupabaseProfileRepository {
  if (!defaultProfileRepo) {
    defaultProfileRepo = new SupabaseProfileRepository();
  }
  return defaultProfileRepo;
}

let opCounter = 0;

/** Generates a deterministic-safe unique operation ID for idempotent mutations. */
export function createUiOperationId(prefix: string): OperationId {
  opCounter += 1;
  return `${prefix}:${Date.now()}:${opCounter}`;
}

export const DIFFICULTY_LABELS: Record<CourseDifficulty, string> = {
  beginner: 'Başlangıç',
  intermediate: 'Orta',
  advanced: 'İleri seviye',
};

export const SORT_LABELS: Record<CourseSortOption, string> = {
  newest: 'En Yeni',
  duration: 'Süre',
  title: 'Ada Göre',
  liked: 'En Çok Beğenilen',
};

export function isOfflineError(error: AppError | null | undefined): boolean {
  if (!error) return false;
  return error.code === 'NETWORK';
}

export function buildBookmarkLookup(
  items: readonly BookmarkItem[] | undefined,
): ReadonlyMap<string, BookmarkItem> {
  const map = new Map<string, BookmarkItem>();
  if (!items) return map;
  for (const item of items) {
    if (item.bookmarked) {
      map.set(item.itemId, item);
    }
  }
  return map;
}

/**
 * Suppresses a redundant category eyebrow when it repeats the exact course title
 * (e.g. "Linux ve Sistem Yönetimi"), while callers keep `categorySlug` for artwork.
 */
export function getDistinctCategoryLabel(
  categoryName: string | null | undefined,
  courseTitle: string,
): string | undefined {
  const cleanCategory = categoryName?.trim();
  if (!cleanCategory) return undefined;
  if (cleanCategory.toLocaleLowerCase('tr-TR') === courseTitle.trim().toLocaleLowerCase('tr-TR')) {
    return undefined;
  }
  return cleanCategory;
}

export interface GridSpacerCell {
  readonly __gridSpacer: true;
  readonly key: string;
}

export type GridCell<T> = T | GridSpacerCell;

export function isGridSpacerCell<T>(cell: GridCell<T>): cell is GridSpacerCell {
  return typeof cell === 'object' && cell !== null && '__gridSpacer' in cell && cell.__gridSpacer === true;
}

/**
 * Pads multi-column FlatList data with invisible spacer cells so orphan items on
 * the final row retain the exact proportional column width instead of stretching 100%.
 */
export function padGridItems<T>(items: readonly T[], numColumns: number): readonly GridCell<T>[] {
  if (numColumns <= 1 || items.length === 0) return items;
  const remainder = items.length % numColumns;
  if (remainder === 0) return items;
  const missing = numColumns - remainder;
  const spacers: GridSpacerCell[] = [];
  for (let i = 0; i < missing; i += 1) {
    spacers.push({ __gridSpacer: true, key: `__grid-spacer-${i}` });
  }
  return [...items, ...spacers];
}
