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
