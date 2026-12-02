import type { LocalAuthorityDatabase } from './database';
import {
  assertLocalId,
  assertProfileExists,
  personalNotFoundError,
  personalValidationError,
} from './personalRepositorySupport';

export const LESSON_NOTE_MAX_LENGTH = 20000;

/** Single note per (profile, lesson); the local id is deterministic for retry safety. */
export interface LocalLessonNote {
  readonly id: string;
  readonly profileId: string;
  readonly lessonId: string;
  readonly courseId: string;
  readonly body: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertLocalLessonNoteInput {
  readonly profileId: string;
  readonly lessonId: string;
  readonly body: string;
}

interface NoteRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  lesson_id: string;
  course_id: string;
  body: string;
  created_at: string;
  updated_at: string;
}

function mapNote(row: NoteRow): LocalLessonNote {
  return {
    id: row.id,
    profileId: row.profile_id,
    lessonId: row.lesson_id,
    courseId: row.course_id,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeNoteBody(body: unknown): string {
  if (typeof body !== 'string') {
    throw personalValidationError('notes.bodyInvalid', 'Not içeriği metin olmalıdır.', 'INVALID_NOTE_BODY');
  }
  if (!body.trim() || body.length > LESSON_NOTE_MAX_LENGTH) {
    throw personalValidationError(
      'notes.bodyInvalid',
      'Not içeriği boş olamaz ve 20.000 karakteri aşamaz.',
      'INVALID_NOTE_BODY',
    );
  }
  return body;
}

const NOTE_SELECT = `
  SELECT n.id, n.profile_id, n.lesson_id, m.course_id, n.body, n.created_at, n.updated_at
  FROM local_lesson_notes n
  JOIN local_lessons l ON l.id = n.lesson_id
  JOIN local_modules m ON m.id = l.module_id
`;

/**
 * Profile-isolated lesson notes over the local authority database.
 * Every statement filters by `profile_id`, so one profile can never read or
 * mutate another profile's notes even when both target the same lesson.
 */
export class LocalLessonNotesRepository {
  constructor(private readonly authority: LocalAuthorityDatabase) {}

  async get(profileId: string, lessonId: string): Promise<LocalLessonNote | null> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(lessonId, 'Ders');
    return this.authority.read(async (db) => {
      const row = await db.get<NoteRow>(
        `${NOTE_SELECT} WHERE n.profile_id = ? AND n.lesson_id = ?`,
        [profileId, lessonId],
      );
      return row ? mapNote(row) : null;
    });
  }

  async listByLesson(profileId: string, lessonId: string): Promise<readonly LocalLessonNote[]> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(lessonId, 'Ders');
    return this.authority.read(async (db) => {
      const rows = await db.all<NoteRow>(
        `${NOTE_SELECT} WHERE n.profile_id = ? AND n.lesson_id = ? ORDER BY n.updated_at DESC, n.id`,
        [profileId, lessonId],
      );
      return rows.map(mapNote);
    });
  }

  async listByCourse(profileId: string, courseId: string): Promise<readonly LocalLessonNote[]> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(courseId, 'Kurs');
    return this.authority.read(async (db) => {
      const rows = await db.all<NoteRow>(
        `${NOTE_SELECT} WHERE n.profile_id = ? AND m.course_id = ?
         ORDER BY n.updated_at DESC, n.id`,
        [profileId, courseId],
      );
      return rows.map(mapNote);
    });
  }

  async upsert(input: UpsertLocalLessonNoteInput): Promise<LocalLessonNote> {
    const profileId = assertLocalId(input?.profileId, 'Profil');
    const lessonId = assertLocalId(input?.lessonId, 'Ders');
    const body = normalizeNoteBody(input?.body);
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const lesson = await tx.get<{ course_id: string }>(
        `SELECT m.course_id FROM local_lessons l
         JOIN local_modules m ON m.id = l.module_id WHERE l.id = ?`,
        [lessonId],
      );
      if (!lesson) {
        throw personalNotFoundError('notes.lessonMissing', 'Ders bulunamadı.', 'LESSON_MISSING');
      }
      const now = new Date().toISOString();
      await tx.run(
        `INSERT INTO local_lesson_notes (id, profile_id, lesson_id, body, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (profile_id, lesson_id) DO UPDATE SET
           body = excluded.body,
           updated_at = excluded.updated_at`,
        [`local-lesson-note:${profileId}:${lessonId}`, profileId, lessonId, body, now, now],
      );
      const saved = await tx.get<NoteRow>(
        `${NOTE_SELECT} WHERE n.profile_id = ? AND n.lesson_id = ?`,
        [profileId, lessonId],
      );
      if (!saved) throw new Error('Local lesson note write was not persisted');
      return mapNote(saved);
    });
  }

  /** Deletes only the caller profile's note; another profile's note is left untouched. */
  async delete(profileId: string, lessonId: string): Promise<boolean> {
    assertLocalId(profileId, 'Profil');
    assertLocalId(lessonId, 'Ders');
    return this.authority.transaction(async (tx) => {
      await assertProfileExists(tx, profileId);
      const result = await tx.run(
        'DELETE FROM local_lesson_notes WHERE profile_id = ? AND lesson_id = ?',
        [profileId, lessonId],
      );
      return result.changes > 0;
    });
  }
}