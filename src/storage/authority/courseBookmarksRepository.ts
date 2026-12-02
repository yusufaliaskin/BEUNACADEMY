import type { LocalAuthorityDatabase } from './database';
import {
  assertLocalId,
  assertProfileExists,
  personalNotFoundError,
  personalValidationError,
} from './personalRepositorySupport';

/** Course summary shown inside the "Kaydedilenler" list. */
export interface LocalBookmarkedCourse {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly coverKey: string | null;
  readonly difficulty: string;
  readonly language: string;
  readonly estimatedMinutes: number;
  readonly categoryName: string;
  readonly categorySlug: string;
  readonly bookmarkedAt: string;
}

export interface CourseBookmarkState {
  readonly bookmarked: boolean;
  /** True when this call actually inserted or deleted a row. */
  readonly changed: boolean;
}

interface BookmarkedCourseRow extends Record<string, unknown> {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  cover_key: string | null;
  difficulty: string;
  language: string;
  estimated_minutes: number;
  category_name: string;
  category_slug: string;
  bookmarked_at: string;
}

function mapBookmarkedCourse(row: BookmarkedCourseRow): LocalBookmarkedCourse {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    coverKey: row.cover_key,
    difficulty: row.difficulty,
    language: row.language,
    estimatedMinutes: row.estimated_minutes,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    bookmarkedAt: row.bookmarked_at,
  };
}

/**
 * Profile-isolated course bookmarks ("Kaydedilenler").
 * `setBookmarked` is idempotent; `(profile_id, course_id)` is unique, so retries
 * can never create duplicate bookmark rows.
 */
export class LocalCourseBookmarksRepository {
  constructor(private readonly authority: LocalAuthorityDatabase) {}

  async isBookmarked(profileId: string, courseId: string): Promise<boolean> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(courseId, 'Kurs');
    return this.authority.read(async (db) => {
      const row = await db.get(
        'SELECT 1 AS present FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?',
        [profileId, courseId],
      );
      return row !== null;
    });
  }

  async setBookmarked(profileId: string, courseId: string, bookmarked: boolean): Promise<CourseBookmarkState> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(courseId, 'Kurs');
    if (typeof bookmarked !== 'boolean') {
      throw personalValidationError('bookmarks.stateInvalid', 'Kaydetme durumu geçersiz.', 'INVALID_BOOKMARK_STATE');
    }
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      if (!bookmarked) {
        const deleted = await tx.run(
          'DELETE FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?',
          [profileId, courseId],
        );
        return { bookmarked: false, changed: deleted.changes > 0 };
      }
      const course = await tx.get(
        'SELECT 1 AS present FROM local_courses WHERE id = ? AND published = 1',
        [courseId],
      );
      if (!course) {
        throw personalNotFoundError('bookmarks.courseMissing', 'Kurs bulunamadı.', 'COURSE_MISSING');
      }
      const inserted = await tx.run(
        `INSERT OR IGNORE INTO local_course_bookmarks (id, profile_id, course_id, created_at)
         VALUES (?, ?, ?, ?)`,
        [`local-course-bookmark:${profileId}:${courseId}`, profileId, courseId, new Date().toISOString()],
      );
      return { bookmarked: true, changed: inserted.changes > 0 };
    });
  }

  /** Flips the current state for this profile inside one transaction. */
  async toggle(profileId: string, courseId: string): Promise<CourseBookmarkState> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(courseId, 'Kurs');
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const existing = await tx.get(
        'SELECT 1 AS present FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?',
        [profileId, courseId],
      );
      if (existing) {
        const deleted = await tx.run(
          'DELETE FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?',
          [profileId, courseId],
        );
        return { bookmarked: false, changed: deleted.changes > 0 };
      }
      const course = await tx.get(
        'SELECT 1 AS present FROM local_courses WHERE id = ? AND published = 1',
        [courseId],
      );
      if (!course) {
        throw personalNotFoundError('bookmarks.courseMissing', 'Kurs bulunamadı.', 'COURSE_MISSING');
      }
      const inserted = await tx.run(
        `INSERT OR IGNORE INTO local_course_bookmarks (id, profile_id, course_id, created_at)
         VALUES (?, ?, ?, ?)`,
        [`local-course-bookmark:${profileId}:${courseId}`, profileId, courseId, new Date().toISOString()],
      );
      return { bookmarked: true, changed: inserted.changes > 0 };
    });
  }

  /** Newest bookmarks first, joined with the published course summary. */
  async list(profileId: string): Promise<readonly LocalBookmarkedCourse[]> {
    assertLocalId(profileId, 'Profil');
    return this.authority.read(async (db) => {
      const rows = await db.all<BookmarkedCourseRow>(
        `SELECT c.id, c.slug, c.title, c.subtitle, c.description, c.cover_key, c.difficulty,
                c.language, c.estimated_minutes, cat.name AS category_name,
                cat.slug AS category_slug, b.created_at AS bookmarked_at
         FROM local_course_bookmarks b
         JOIN local_courses c ON c.id = b.course_id AND c.published = 1
         JOIN local_categories cat ON cat.id = c.category_id
         WHERE b.profile_id = ?
         ORDER BY b.created_at DESC, b.course_id`,
        [profileId],
      );
      return rows.map(mapBookmarkedCourse);
    });
  }
}