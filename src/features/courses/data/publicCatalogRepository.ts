import type { AppError, Result } from '@/contracts/errors';
import type { CourseDifficulty, CourseListQuery, CourseSortOption, PaginatedResult } from '@/contracts/models';
import type { LessonBlockManifest } from '../../../../content/catalog.schema';

/** Public fields that the local read-only catalog endpoint actually returns. */
export interface PublicCatalogCategory {
  readonly slug: string;
  readonly name: string;
}

export interface PublicCatalogCourseSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly coverKey: string | null;
  readonly coverUrl?: string | null;
  readonly difficulty: CourseDifficulty;
  readonly language: string;
  readonly estimatedMinutes: number | null;
  readonly category: PublicCatalogCategory | null;
}

export interface PublicCatalogLessonHeader {
  readonly id: string;
  readonly moduleId: string;
  readonly title: string;
  readonly position: number;
}

export interface PublicCatalogModuleHeader {
  readonly id: string;
  readonly courseId: string;
  readonly title: string;
  readonly description: string | null;
  readonly position: number;
  readonly lessons: readonly PublicCatalogLessonHeader[];
}

export interface PublicCatalogCourseDetail extends PublicCatalogCourseSummary {
  readonly modules: readonly PublicCatalogModuleHeader[];
}

export interface PublicCoursePreview {
  readonly courseId: string;
  readonly courseSlug: string;
  readonly available: boolean;
  readonly lesson: { readonly id: string; readonly title: string; readonly type: 'reading' | 'practice'; readonly position: number; readonly estimatedMinutes: number } | null;
  readonly blocks: readonly LessonBlockManifest[];
}

/** The portable public browse surface shared by local HTTP and any remote adapter. */
export interface PublicCatalogRepository {
  listCategories(): Promise<Result<readonly PublicCatalogCategory[], AppError>>;
  listCourses(query?: CourseListQuery): Promise<Result<PaginatedResult<PublicCatalogCourseSummary>, AppError>>;
  getCourse(slug: string): Promise<Result<PublicCatalogCourseDetail, AppError>>;
  getPreview?(slug: string): Promise<Result<PublicCoursePreview, AppError>>;
}

export function isCourseDifficulty(value: unknown): value is CourseDifficulty {
  return value === 'beginner' || value === 'intermediate' || value === 'advanced';
}

export function isCourseSortOption(value: unknown): value is CourseSortOption {
  return value === 'newest' || value === 'duration' || value === 'title' || value === 'liked';
}
