import { LessonBlockManifestSchema } from '../../../content/catalog.schema';
import { readLocalQuizAttemptReceipt, readLocalQuizDefinition } from '@/features/assessment/server/localQuizAuthority';
import { parseYouTubeVideoSource } from '@/features/media/youtubeSource';
import { parseLessonBlock, sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import type { LocalAuthService } from '@/storage/authority/localAuthService';
import type { LocalAuthorityDatabase } from '@/storage/authority/database';
import type { SqliteExecutor } from '@/storage/sqlite/driver';
import { syncCourseCompletion } from '@/storage/authority/database';
import type { LocalProfilePreferences } from '@/storage/authority/profilePreferencesRepository';

let authorityIdFactory: (() => string) | null = null;
export function setAuthorityIdFactory(factory: () => string): void { authorityIdFactory = factory; }
function nextId(): string {
  if (!authorityIdFactory) throw new Error('Authority id factory is not configured');
  return authorityIdFactory();
}

interface CatalogCourseRow extends Record<string, unknown> {
  id: string; slug: string; title: string; subtitle: string; description: string;
  cover_key: string | null; difficulty: string; language: string; estimated_minutes: number;
  category_name: string; category_slug: string;
}

interface CourseDetailRow extends CatalogCourseRow {
  module_id: string | null;
  module_name: string | null;
  module_description: string | null;
  module_position: number | null;
  lesson_id: string | null;
  lesson_title: string | null;
  lesson_position: number | null;
}

interface LessonAccessRow extends Record<string, unknown> {
  course_id: string; course_slug: string; course_title: string;
  module_id: string; module_title: string; module_position: number;
  lesson_id: string; lesson_title: string; lesson_type: string;
  lesson_position: number; estimated_minutes: number; objective: string;
  block_id: string | null; block_type: string | null; block_position: number | null; block_payload: string | null;
}

interface ProgressRow extends Record<string, unknown> {
  lesson_id: string; completed_percent: number; completed: number; revision: number;
  started_at: string | null; completed_at: string | null; updated_at: string;
}

interface EnrollmentCourseRow extends CatalogCourseRow {
  enrollment_id: string; course_id: string; enrollment_status: 'active' | 'completed'; enrolled_at: string; enrollment_completed_at: string | null;
}

interface CourseLearningAggregate extends Record<string, unknown> {
  total_lessons: number; completed_lessons: number; percent: number | null;
  total_modules: number; completed_modules: number; last_activity_at: string | null;
  last_lesson_id: string | null; last_lesson_title: string | null;
  last_module_id: string | null; last_module_title: string | null; last_lesson_position: number | null;
}

class RequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

function requireSession(principal: Awaited<ReturnType<LocalAuthService['resolveSessionWithin']>>) {
  if (!principal) throw new RequestError(401, 'AUTH_REQUIRED', 'Sign in is required.');
  return principal;
}

interface LocalNotificationRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  kind: string;
  title: string;
  body: string | null;
  screen_route: string | null;
  read_at: string | null;
  created_at: string;
}

const LOCAL_NOTIFICATION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,150}$/;

function notificationDto(row: LocalNotificationRow) {
  return {
    id: row.id,
    profileId: row.profile_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    screenRoute: row.screen_route,
    read: row.read_at !== null,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

/** Profile-scoped notification inbox; never returns rows from another profile. */
export async function listLocalNotifications(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  limit = 50,
) {
  const bounded = Number.isInteger(limit) ? Math.min(50, Math.max(1, limit)) : 50;
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const rows = await db.all<LocalNotificationRow>(
      `SELECT id, profile_id, kind, title, body, screen_route, read_at, created_at
       FROM local_notifications WHERE profile_id = ?
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      [principal.profile.id, bounded],
    );
    return { items: rows.map(notificationDto), nextCursor: null, hasMore: false };
  });
}

export async function markLocalNotificationRead(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  notificationId: string,
) {
  if (!LOCAL_NOTIFICATION_ID_PATTERN.test(notificationId)) {
    throw new RequestError(400, 'VALIDATION', 'Notification id is invalid.');
  }
  return database.transaction(async (tx) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
    const updated = await tx.run(
      `UPDATE local_notifications SET read_at = COALESCE(read_at, ?)
       WHERE profile_id = ? AND id = ?`,
      [new Date().toISOString(), principal.profile.id, notificationId],
    );
    if (updated.changes === 0) throw new RequestError(404, 'NOT_FOUND', 'Notification not found.');
    return { updated: true };
  });
}

export async function markAllLocalNotificationsRead(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
) {
  return database.transaction(async (tx) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
    const updated = await tx.run(
      'UPDATE local_notifications SET read_at = ? WHERE profile_id = ? AND read_at IS NULL',
      [new Date().toISOString(), principal.profile.id],
    );
    return { updated: updated.changes };
  });
}

function courseDto(row: CatalogCourseRow) {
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
    category: { name: row.category_name, slug: row.category_slug },
  };
}

async function listCourses(database: LocalAuthorityDatabase): Promise<readonly CatalogCourseRow[]> {
  return database.read((db) => db.all<CatalogCourseRow>(
    `SELECT c.id, c.slug, c.title, c.subtitle, c.description, c.cover_key, c.difficulty,
            c.language, c.estimated_minutes, cat.name AS category_name, cat.slug AS category_slug
     FROM local_courses c JOIN local_categories cat ON cat.id = c.category_id
     WHERE c.published = 1 ORDER BY cat.position, c.id`,
  ));
}

async function courseDetail(database: LocalAuthorityDatabase, slug: string) {
  return database.read(async (db) => {
    const rows = await db.all<CourseDetailRow>(
      `SELECT c.id, c.slug, c.title, c.subtitle, c.description, c.cover_key, c.difficulty,
              c.language, c.estimated_minutes, cat.name AS category_name, cat.slug AS category_slug,
              m.id AS module_id, m.name AS module_name, m.description AS module_description,
              m.position AS module_position, l.id AS lesson_id, l.title AS lesson_title,
              l.position AS lesson_position
       FROM local_courses c JOIN local_categories cat ON cat.id = c.category_id
       LEFT JOIN local_modules m ON m.course_id = c.id
       LEFT JOIN local_lessons l ON l.module_id = m.id
       WHERE c.published = 1 AND (c.slug = ? OR c.id = ?)
       ORDER BY m.position, l.position`, [slug, slug],
    );
    if (rows.length === 0) return null;

    const modules = new Map<string, {
      id: string; courseId: string; title: string; description: string; position: number;
      lessons: { id: string; moduleId: string; title: string; position: number }[];
    }>();
    for (const row of rows) {
      if (row.module_id === null || row.module_name === null || row.module_description === null || row.module_position === null) continue;
      let module = modules.get(row.module_id);
      if (!module) {
        module = {
          id: row.module_id,
          courseId: row.id,
          title: row.module_name,
          description: row.module_description,
          position: row.module_position,
          lessons: [],
        };
        modules.set(row.module_id, module);
      }
      if (row.lesson_id !== null && row.lesson_title !== null && row.lesson_position !== null) {
        module.lessons.push({ id: row.lesson_id, moduleId: module.id, title: row.lesson_title, position: row.lesson_position });
      }
    }
    return { ...courseDto(rows[0]!), modules: [...modules.values()] };
  });
}

async function coursePreview(database: LocalAuthorityDatabase, slug: string) {
  return database.read(async (db) => {
    const course = await db.get<{ id: string; slug: string }>(
      'SELECT id, slug FROM local_courses WHERE slug = ? AND published = 1', [slug],
    );
    if (!course) return null;
    const lesson = await db.get<{ id: string; title: string; type: string; position: number; estimated_minutes: number }>(
      `SELECT l.id, l.title, l.type, l.position, l.estimated_minutes
       FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
       WHERE m.course_id = ? AND l.preview = 1 AND l.type IN ('reading', 'practice')
       ORDER BY m.position, l.position, l.id LIMIT 1`, [course.id],
    );
    const rows = lesson ? await db.all<{ id: string; type: string; position: number; payload_json: string }>(
      'SELECT id, type, position, payload_json FROM local_lesson_blocks WHERE lesson_id = ? ORDER BY position', [lesson.id],
    ) : [];
    const blocks = rows.flatMap((row) => {
      let payload: unknown;
      try { payload = JSON.parse(row.payload_json); } catch { throw new Error('Stored preview block is invalid.'); }
      const parsed = LessonBlockManifestSchema.safeParse({ id: row.id, type: row.type, position: row.position, payload });
      // Guest preview is a public projection: unsupported or admin-added blocks are skipped, never fatal.
      if (!parsed.success) return [];
      if (parsed.data.type === 'image') return [];
      return [parsed.data];
    });
    return {
      courseId: course.id,
      courseSlug: course.slug,
      available: lesson !== null,
      blocks,
      lesson: lesson ? {
        id: lesson.id,
        title: lesson.title,
        type: lesson.type,
        position: lesson.position,
        estimatedMinutes: lesson.estimated_minutes,
      } : null,
    };
  });
}

async function myEnrollments(database: LocalAuthorityDatabase, auth: LocalAuthService, token: string | null) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const enrollments = await db.all<EnrollmentCourseRow>(
      `SELECT e.profile_id || ':' || e.course_id AS enrollment_id, e.course_id, e.status AS enrollment_status,
              e.enrolled_at, e.completed_at AS enrollment_completed_at,
              c.id, c.slug, c.title, c.subtitle, c.description, c.cover_key, c.difficulty,
              c.language, c.estimated_minutes, cat.name AS category_name, cat.slug AS category_slug
       FROM local_enrollments e
       JOIN local_courses c ON c.id = e.course_id AND c.published = 1
       JOIN local_categories cat ON cat.id = c.category_id
       WHERE e.profile_id = ? AND e.status IN ('active', 'completed')
       ORDER BY e.enrolled_at DESC, e.course_id DESC`, [principal.profile.id],
    );
    const items = [];
    for (const enrollment of enrollments) {
      const aggregate = await db.get<CourseLearningAggregate>(
        `SELECT COUNT(l.id) AS total_lessons,
                COALESCE(SUM(CASE WHEN p.completed = 1 THEN 1 ELSE 0 END), 0) AS completed_lessons,
                CASE WHEN COUNT(l.id) = 0 THEN NULL ELSE ROUND(AVG(COALESCE(p.completed_percent, 0))) END AS percent,
                (SELECT COUNT(*) FROM local_modules tm WHERE tm.course_id = target.course_id) AS total_modules,
                (SELECT COUNT(*) FROM local_modules tm
                 WHERE tm.course_id = target.course_id
                   AND EXISTS (SELECT 1 FROM local_lessons tl WHERE tl.module_id = tm.id)
                   AND NOT EXISTS (
                     SELECT 1 FROM local_lessons tl
                     LEFT JOIN local_lesson_progress tp ON tp.lesson_id = tl.id AND tp.profile_id = ?
                     WHERE tl.module_id = tm.id AND COALESCE(tp.completed, 0) = 0
                   )) AS completed_modules,
                MAX(p.updated_at) AS last_activity_at
         FROM (SELECT ? AS course_id) target
         LEFT JOIN local_modules m ON m.course_id = target.course_id
         LEFT JOIN local_lessons l ON l.module_id = m.id
         LEFT JOIN local_lesson_progress p ON p.lesson_id = l.id AND p.profile_id = ? AND p.course_id = target.course_id`,
        [principal.profile.id, enrollment.course_id, principal.profile.id],
      );
      const lastLesson = await db.get<CourseLearningAggregate>(
        `SELECT l.id AS last_lesson_id, l.title AS last_lesson_title,
                m.id AS last_module_id, m.name AS last_module_title, l.position AS last_lesson_position
         FROM local_lesson_progress p
         JOIN local_lessons l ON l.id = p.lesson_id
         JOIN local_modules m ON m.id = l.module_id
         WHERE p.profile_id = ? AND p.course_id = ?
         ORDER BY p.updated_at DESC, l.id DESC LIMIT 1`, [principal.profile.id, enrollment.course_id],
      );
      items.push({
        enrollment: {
          id: enrollment.enrollment_id,
          courseId: enrollment.course_id,
          status: enrollment.enrollment_status,
          enrolledAt: enrollment.enrolled_at,
          completedAt: enrollment.enrollment_completed_at,
        },
        course: courseDto(enrollment),
        progress: {
          percent: aggregate?.percent ?? null,
          completedLessons: aggregate?.completed_lessons ?? 0,
          totalLessons: aggregate?.total_lessons ?? 0,
          completedModules: aggregate?.completed_modules ?? 0,
          totalModules: aggregate?.total_modules ?? 0,
          lastLessonId: lastLesson?.last_lesson_id ?? null,
          lastActivityAt: aggregate?.last_activity_at ?? null,
          completedAt: enrollment.enrollment_completed_at,
        },
        lastLesson: lastLesson ? {
          id: lastLesson.last_lesson_id,
          title: lastLesson.last_lesson_title,
          moduleId: lastLesson.last_module_id,
          moduleTitle: lastLesson.last_module_title,
          position: lastLesson.last_lesson_position,
        } : null,
      });
    }
    return { items };
  });
}

async function protectedLesson(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  courseId: string,
  lessonId: string,
) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const enrollment = await db.get(
      "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
      [principal.profile.id, courseId],
    );
    if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'An active or completed course enrollment is required.');
    const rows = await db.all<LessonAccessRow>(
      `SELECT c.id AS course_id, c.slug AS course_slug, c.title AS course_title,
              m.id AS module_id, m.name AS module_title, m.position AS module_position,
              l.id AS lesson_id, l.title AS lesson_title, l.type AS lesson_type,
              l.position AS lesson_position, l.estimated_minutes, l.objective,
              b.id AS block_id, b.type AS block_type, b.position AS block_position, b.payload_json AS block_payload
       FROM local_courses c
       JOIN local_modules m ON m.course_id = c.id
       JOIN local_lessons l ON l.module_id = m.id
       LEFT JOIN local_lesson_blocks b ON b.lesson_id = l.id
       WHERE c.id = ? AND c.published = 1 AND l.id = ?
       ORDER BY b.position`, [courseId, lessonId],
    );
    if (rows.length === 0) throw new RequestError(404, 'NOT_FOUND', 'The lesson was not found.');
    const first = rows[0]!;
    if (first.lesson_type !== 'reading' && first.lesson_type !== 'practice') {
      throw new RequestError(403, 'FORBIDDEN', 'Only written lesson content is available from this endpoint.');
    }
    const blocks = rows.flatMap((row) => {
      if (row.block_id === null || row.block_type === null || row.block_position === null || row.block_payload === null) return [];
      let payload: unknown;
      try { payload = JSON.parse(row.block_payload); }
      catch { throw new Error('Stored lesson block is invalid.'); }
      const parsed = LessonBlockManifestSchema.safeParse({ id: row.block_id, type: row.block_type, position: row.block_position, payload });
      if (!parsed.success) throw new Error('Stored lesson block does not match the public block contract.');
      if (parsed.data.type === 'image') return [];
      return [parsed.data];
    });
    // Quiz meta only: id/title/passPercent. Answer keys, options and explanations stay private.
    const quiz = await db.get<{ id: string; title: string; pass_percent: number }>(
      `SELECT q.id, q.title, q.pass_percent FROM local_quizzes q
       JOIN local_courses c ON c.id = q.course_id
       WHERE q.lesson_id = ? AND q.course_id = ? AND c.published = 1`,
      [first.lesson_id, first.course_id],
    );
    const ordered = await db.all<{ id: string; title: string }>(
      `SELECT l.id, l.title FROM local_lessons l
       JOIN local_modules m ON m.id = l.module_id
       WHERE m.course_id = ? ORDER BY m.position, l.position`,
      [first.course_id],
    );
    const position = ordered.findIndex((item) => item.id === first.lesson_id);
    const previousLesson = position > 0 ? ordered[position - 1]! : null;
    const nextLesson = position >= 0 && position < ordered.length - 1 ? ordered[position + 1]! : null;
    return {
      course: { id: first.course_id, slug: first.course_slug, title: first.course_title },
      module: { id: first.module_id, title: first.module_title, position: first.module_position },
      lesson: {
        id: first.lesson_id,
        title: first.lesson_title,
        type: first.lesson_type,
        position: first.lesson_position,
        estimatedMinutes: first.estimated_minutes,
        objective: first.objective,
      },
      quiz: quiz ? { id: quiz.id, title: quiz.title, passPercent: quiz.pass_percent } : null,
      previousLesson,
      nextLesson,
      blocks,
    };
  });
}

function profileDto(id: string, displayName: string, role: string, createdAt: string) {
  return {
    id,
    displayName,
    username: null,
    avatarId: null,
    avatarUrl: null,
    bio: null,
    role: role === 'admin' ? 'admin' : 'user',
    onboardingCompleted: true,
    onboardingStep: 3,
    createdAt,
    updatedAt: createdAt,
  };
}

function preferencesDto(preferences: LocalProfilePreferences) {
  return {
    profileId: preferences.profileId,
    themePreference: preferences.themePreference,
    language: preferences.language,
    timezone: preferences.timezone,
    dailyGoalMinutes: preferences.dailyGoalMinutes,
    level: null,
    interests: [] as string[],
    reminderTime: preferences.reminderTime,
    remindersEnabled: preferences.remindersEnabled,
    notifyCourseUpdates: preferences.notifyCourseUpdates,
    notifyAchievements: preferences.notifyAchievements,
    notifyMissions: preferences.notifyMissions,
    notifyWeeklySummary: preferences.notifyWeeklySummary,
    reduceMotion: preferences.reduceMotion,
    fontScale: preferences.fontScale,
    highContrast: preferences.highContrast,
    updatedAt: preferences.updatedAt,
  };
}

interface StudioCourseRow extends Record<string, unknown> {
  id: string; slug: string; title: string; subtitle: string; description: string;
  cover_key: string | null; difficulty: string; language: string; estimated_minutes: number;
  published: number; content_version: number; category_id: string;
  category_slug: string; category_name: string; category_accent: string;
  requires_projects: number; min_quiz_percent: number; requires_final: number;
}

function studioCourseDto(row: StudioCourseRow) {
  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.category_id,
    category: { id: row.category_id, slug: row.category_slug, name: row.category_name, accent: row.category_accent },
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    coverKey: row.cover_key,
    coverUrl: null,
    difficulty: row.difficulty,
    language: row.language,
    estimatedMinutes: row.estimated_minutes,
    skills: [] as string[],
    published: row.published === 1,
    contentVersion: row.content_version,
    requiresProjects: row.requires_projects === 1,
    minQuizPercent: row.min_quiz_percent,
    requiresFinal: row.requires_final === 1,
    moduleCount: null,
    lessonCount: null,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
  };
}

const STUDIO_COURSE_SELECT = `SELECT c.id, c.slug, c.title, c.subtitle, c.description, c.cover_key,
  c.difficulty, c.language, c.estimated_minutes, c.published, c.content_version, c.category_id,
  c.requires_projects, c.min_quiz_percent, c.requires_final,
  cat.slug AS category_slug, cat.name AS category_name, cat.accent AS category_accent
  FROM local_courses c JOIN local_categories cat ON cat.id = c.category_id`;



interface CourseSnapshot {
  readonly course: {
    title: string; subtitle: string; description: string; coverKey: string | null;
    difficulty: string; language: string; estimatedMinutes: number;
    outcomesJson: string; prerequisitesJson: string; skillsJson: string;
    targetAudience: string; instructorName: string; instructorTitle: string | null;
  };
  readonly modules: readonly { id: string; name: string; description: string; position: number }[];
  readonly lessons: readonly {
    id: string; moduleId: string; title: string; type: string; estimatedMinutes: number;
    objective: string; completionRule: string; preview: number; position: number; xpReward: number;
  }[];
  readonly blocks: readonly { id: string; lessonId: string; type: string; position: number; payloadJson: string }[];
  readonly quizzes: readonly {
    id: string; lessonId: string; title: string; description: string | null; quizVersion: number;
    passPercent: number; xpReward: number; position: number; timeLimitSeconds: number | null;
  }[];
  readonly questions: readonly { id: string; quizId: string; type: string; prompt: string; payloadJson: string; points: number; position: number }[];
  readonly answers: readonly { id: string; questionId: string; label: string; isCorrect: number; matchKey: string | null; position: number }[];
  readonly details: readonly { questionId: string; explanation: string }[];
}

type StudioTx = SqliteExecutor;

/** Publish quality gate: returns human-readable blockers for a course. */
async function validateCourseForPublish(tx: StudioTx, courseId: string): Promise<string[]> {
  const problems: string[] = [];
  const course = await tx.get<{ title: string; description: string; category_id: string }>(
    'SELECT title, description, category_id FROM local_courses WHERE id = ?', [courseId],
  );
  if (!course) return ['Kurs bulunamadı'];
  if (course.title.trim().length < 3) problems.push('Kurs başlığı çok kısa');
  if (course.description.trim().length < 20) problems.push('Kurs açıklaması en az 20 karakter olmalı');
  if (!course.category_id) problems.push('Kategori eksik');
  const modules = await tx.all<{ id: string }>('SELECT id FROM local_modules WHERE course_id = ?', [courseId]);
  if (modules.length === 0) problems.push('En az bir modül gerekli');
  for (const module of modules) {
    const lessons = await tx.all<{ id: string; title: string; completion_rule: string }>(
      'SELECT id, title, completion_rule FROM local_lessons WHERE module_id = ?', [module.id],
    );
    if (lessons.length === 0) problems.push('Boş modül var');
    for (const lesson of lessons) {
      const block = await tx.get<{ total: number }>(
        'SELECT COUNT(*) AS total FROM local_lesson_blocks WHERE lesson_id = ?', [lesson.id],
      );
      if (Number(block?.total ?? 0) === 0) problems.push(`"${lesson.title}" dersinde içerik yok`);
      if (lesson.completion_rule === 'quiz_pass') {
        const quiz = await tx.get<{ id: string }>('SELECT id FROM local_quizzes WHERE lesson_id = ?', [lesson.id]);
        if (!quiz) {
          problems.push(`"${lesson.title}" için sınav eksik`);
          continue;
        }
        const questions = await tx.all<{ id: string }>('SELECT id FROM local_questions WHERE quiz_id = ?', [quiz.id]);
        if (questions.length === 0) problems.push(`"${lesson.title}" sınavında soru yok`);
        for (const question of questions) {
          const correct = await tx.get<{ total: number }>(
            'SELECT COUNT(*) AS total FROM local_private_answers WHERE question_id = ? AND is_correct = 1', [question.id],
          );
          if (Number(correct?.total ?? 0) === 0) problems.push(`"${lesson.title}" sınavında cevap anahtarı eksik`);
        }
      }
    }
  }
  return problems;
}

async function buildCourseSnapshot(tx: StudioTx, courseId: string): Promise<CourseSnapshot | null> {
  const course = await tx.get<Record<string, any>>(
    `SELECT title, subtitle, description, cover_key, difficulty, language, estimated_minutes,
            outcomes_json, prerequisites_json, skills_json, target_audience, instructor_name, instructor_title
     FROM local_courses WHERE id = ?`, [courseId],
  );
  if (!course) return null;
  const modules = await tx.all<Record<string, any>>(
    'SELECT id, name, description, position FROM local_modules WHERE course_id = ? ORDER BY position', [courseId],
  );
  const lessons = await tx.all<Record<string, any>>(
    `SELECT l.id, l.module_id, l.title, l.type, l.estimated_minutes, l.objective, l.completion_rule,
            l.preview, l.position, l.xp_reward
     FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
     WHERE m.course_id = ? ORDER BY m.position, l.position`, [courseId],
  );
  const blocks = await tx.all<Record<string, any>>(
    `SELECT b.id, b.lesson_id, b.type, b.position, b.payload_json FROM local_lesson_blocks b
     JOIN local_lessons l ON l.id = b.lesson_id JOIN local_modules m ON m.id = l.module_id
     WHERE m.course_id = ? ORDER BY b.lesson_id, b.position`, [courseId],
  );
  const quizzes = await tx.all<Record<string, any>>(
    `SELECT id, lesson_id, title, description, quiz_version, pass_percent, xp_reward, position, time_limit_seconds
     FROM local_quizzes WHERE course_id = ? ORDER BY position`, [courseId],
  );
  const questions = await tx.all<Record<string, any>>(
    `SELECT q.id, q.quiz_id, q.type, q.prompt, q.payload_json, q.points, q.position FROM local_questions q
     JOIN local_quizzes z ON z.id = q.quiz_id WHERE z.course_id = ? ORDER BY z.position, q.position`, [courseId],
  );
  const answers = await tx.all<Record<string, any>>(
    `SELECT a.id, a.question_id, a.label, a.is_correct, a.match_key, a.position FROM local_private_answers a
     JOIN local_questions q ON q.id = a.question_id JOIN local_quizzes z ON z.id = q.quiz_id
     WHERE z.course_id = ? ORDER BY q.position, a.position`, [courseId],
  );
  const details = await tx.all<Record<string, any>>(
    `SELECT d.question_id, d.explanation FROM local_private_question_details d
     JOIN local_questions q ON q.id = d.question_id JOIN local_quizzes z ON z.id = q.quiz_id
     WHERE z.course_id = ?`, [courseId],
  );
  return {
    course: {
      title: course.title, subtitle: course.subtitle, description: course.description,
      coverKey: course.cover_key, difficulty: course.difficulty, language: course.language,
      estimatedMinutes: course.estimated_minutes, outcomesJson: course.outcomes_json,
      prerequisitesJson: course.prerequisites_json, skillsJson: course.skills_json,
      targetAudience: course.target_audience, instructorName: course.instructor_name,
      instructorTitle: course.instructor_title,
    },
    modules: modules.map((row) => ({ id: row.id, name: row.name, description: row.description, position: row.position })),
    lessons: lessons.map((row) => ({
      id: row.id, moduleId: row.module_id, title: row.title, type: row.type,
      estimatedMinutes: row.estimated_minutes, objective: row.objective, completionRule: row.completion_rule,
      preview: row.preview, position: row.position, xpReward: row.xp_reward,
    })),
    blocks: blocks.map((row) => ({ id: row.id, lessonId: row.lesson_id, type: row.type, position: row.position, payloadJson: row.payload_json })),
    quizzes: quizzes.map((row) => ({
      id: row.id, lessonId: row.lesson_id, title: row.title, description: row.description,
      quizVersion: row.quiz_version, passPercent: row.pass_percent, xpReward: row.xp_reward,
      position: row.position, timeLimitSeconds: row.time_limit_seconds,
    })),
    questions: questions.map((row) => ({
      id: row.id, quizId: row.quiz_id, type: row.type, prompt: row.prompt,
      payloadJson: row.payload_json, points: row.points, position: row.position,
    })),
    answers: answers.map((row) => ({
      id: row.id, questionId: row.question_id, label: row.label,
      isCorrect: row.is_correct, matchKey: row.match_key, position: row.position,
    })),
    details: details.map((row) => ({ questionId: row.question_id, explanation: row.explanation })),
  };
}

type AdminQuestionType = 'single' | 'multiple' | 'boolean' | 'fill' | 'ordering' | 'matching' | 'image';

interface NormalizedAdminQuestion {
  readonly type: AdminQuestionType;
  readonly prompt: string;
  readonly points: number;
  readonly explanation: string;
  readonly payload: Record<string, unknown>;
  readonly answers: readonly { label: string; isCorrect: boolean; matchKey: string | null; position: number }[];
}

const QUESTION_TYPES: readonly AdminQuestionType[] = ['single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image'];

function adminTextArray(value: unknown, min: number, max: number, field: string): string[] {
  if (!Array.isArray(value)) throw new RequestError(400, 'VALIDATION', `${field} must be a list.`);
  const items = value.map((item) => (typeof item === 'string' ? item.trim() : ''));
  if (items.length < min || items.length > max || items.some((item) => !item)) {
    throw new RequestError(400, 'VALIDATION', `${field} must contain ${min} to ${max} non-empty values.`);
  }
  return items;
}

/** Validates the admin quiz payload for all seven question types into storable rows. */
function parseAdminQuizQuestions(raw: unknown): NormalizedAdminQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    throw new RequestError(400, 'VALIDATION', 'A quiz needs 1 to 50 questions.');
  }
  return raw.map((entry, index) => {
    if (!isRecordValue(entry)) throw new RequestError(400, 'VALIDATION', `Question ${index + 1} is invalid.`);
    const type = entry.type;
    if (!QUESTION_TYPES.includes(type as AdminQuestionType)) {
      throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an unsupported type.`);
    }
    const prompt = typeof entry.prompt === 'string' ? entry.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs a prompt.`);
    const points = entry.points === undefined ? 1 : entry.points;
    if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 100) {
      throw new RequestError(400, 'VALIDATION', `Question ${index + 1} points must be 1 to 100.`);
    }
    const explanation = typeof entry.explanation === 'string' ? entry.explanation.slice(0, 2000) : '';
    const typed = type as AdminQuestionType;
    const optionAnswers = (labels: string[], correctIndexes: number[]) => labels.map((label, optionIndex) => ({
      label,
      isCorrect: correctIndexes.includes(optionIndex),
      matchKey: null,
      position: optionIndex + 1,
    }));
    const correctIndexes = (max: number, exactlyOne: boolean): number[] => {
      const value = entry.correctIndexes;
      if (!Array.isArray(value) || value.length === 0 || (exactlyOne && value.length !== 1)) {
        throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs ${exactlyOne ? 'one' : 'at least one'} correct option.`);
      }
      const unique = [...new Set(value)];
      if (unique.some((item) => typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item >= max)) {
        throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an invalid correct option.`);
      }
      return unique as number[];
    };
    switch (typed) {
      case 'single': {
        const options = adminTextArray(entry.options, 2, 6, `Question ${index + 1} options`);
        return { type: typed, prompt, points, explanation, payload: {}, answers: optionAnswers(options, correctIndexes(options.length, true)) };
      }
      case 'boolean': {
        const options = entry.options === undefined ? ['Doğru', 'Yanlış'] : adminTextArray(entry.options, 2, 2, `Question ${index + 1} options`);
        return { type: typed, prompt, points, explanation, payload: {}, answers: optionAnswers(options, correctIndexes(2, true)) };
      }
      case 'multiple': {
        const options = adminTextArray(entry.options, 2, 8, `Question ${index + 1} options`);
        const correct = correctIndexes(options.length, false);
        return {
          type: typed, prompt, points, explanation,
          payload: { minSelections: 1, maxSelections: options.length },
          answers: optionAnswers(options, correct),
        };
      }
      case 'fill': {
        const accepted = adminTextArray(entry.accepted, 1, 10, `Question ${index + 1} accepted answers`);
        return {
          type: typed, prompt, points, explanation,
          payload: {
            placeholder: typeof entry.placeholder === 'string' ? entry.placeholder.slice(0, 200) : null,
            maxLength: 500,
            caseSensitive: entry.caseSensitive === true,
          },
          answers: accepted.map((label, optionIndex) => ({ label, isCorrect: true, matchKey: null, position: optionIndex + 1 })),
        };
      }
      case 'ordering': {
        const options = adminTextArray(entry.options, 2, 10, `Question ${index + 1} options`);
        return {
          type: typed, prompt, points, explanation, payload: {},
          answers: options.map((label, optionIndex) => ({
            label, isCorrect: false, matchKey: String(optionIndex + 1), position: optionIndex + 1,
          })),
        };
      }
      case 'matching': {
        if (!Array.isArray(entry.pairs) || entry.pairs.length < 2 || entry.pairs.length > 10) {
          throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs 2 to 10 matching pairs.`);
        }
        const pairs = entry.pairs.map((pair) => {
          if (!isRecordValue(pair) || typeof pair.left !== 'string' || typeof pair.right !== 'string' || !pair.left.trim() || !pair.right.trim()) {
            throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an invalid pair.`);
          }
          return { left: pair.left.trim(), right: pair.right.trim() };
        });
        return {
          type: typed, prompt, points, explanation,
          payload: { matchOptions: [...new Set(pairs.map((pair) => pair.right))] },
          answers: pairs.map((pair, optionIndex) => ({
            label: pair.left, isCorrect: false, matchKey: pair.right, position: optionIndex + 1,
          })),
        };
      }
      case 'image': {
        const imageUrl = typeof entry.imageUrl === 'string' ? sanitizeMediaUri(entry.imageUrl) : null;
        if (!imageUrl) throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs a safe image URL.`);
        if (!Array.isArray(entry.regions) || entry.regions.length === 0 || entry.regions.length > 20) {
          throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs 1 to 20 regions.`);
        }
        let correctCount = 0;
        const regions = entry.regions.map((region) => {
          if (!isRecordValue(region)) throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an invalid region.`);
          const { regionId, label, shape, xNorm, yNorm, widthNorm, heightNorm } = region;
          if (typeof regionId !== 'string' || !regionId || typeof label !== 'string' || !label) {
            throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an invalid region label.`);
          }
          if (shape !== 'rect' && shape !== 'circle') throw new RequestError(400, 'VALIDATION', `Question ${index + 1} region shape must be rect or circle.`);
          const numbers = [xNorm, yNorm, widthNorm, heightNorm];
          if (numbers.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
            throw new RequestError(400, 'VALIDATION', `Question ${index + 1} region geometry is invalid.`);
          }
          const [x, y, width, height] = numbers as [number, number, number, number];
          if (width <= 0 || height <= 0 || x < 0 || y < 0 || x + width > 1 || y + height > 1) {
            throw new RequestError(400, 'VALIDATION', `Question ${index + 1} region geometry is out of bounds.`);
          }
          const correct = region.isCorrect === true;
          if (correct) correctCount += 1;
          return { regionId, label: label.trim(), shape, xNorm: x, yNorm: y, widthNorm: width, heightNorm: height, correct };
        });
        if (correctCount !== 1) throw new RequestError(400, 'VALIDATION', `Question ${index + 1} needs exactly one correct region.`);
        return {
          type: typed, prompt, points, explanation,
          payload: {
            imageUrl,
            imageAlt: typeof entry.imageAlt === 'string' ? entry.imageAlt.slice(0, 300) : '',
            aspectRatio: typeof entry.aspectRatio === 'number' && Number.isFinite(entry.aspectRatio) && entry.aspectRatio > 0 ? entry.aspectRatio : 16 / 9,
            selectionMode: 'region',
            regions: regions.map(({ correct, ...region }) => region),
          },
          answers: regions.map((region, optionIndex) => ({
            label: region.label, isCorrect: region.correct, matchKey: region.regionId, position: optionIndex + 1,
          })),
        };
      }
      default:
        throw new RequestError(400, 'VALIDATION', `Question ${index + 1} has an unsupported type.`);
    }
  });
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function handleAdminStudioAction(
  database: LocalAuthorityDatabase,
  body: Record<string, unknown>,
  actorProfileId: string | null = null,
): Promise<unknown> {
  const action = body.action;
  const stringField = (name: string) => {
    const value = body[name];
    if (typeof value !== 'string' || !value.trim()) throw new RequestError(400, 'VALIDATION', `${name} is required.`);
    return value.trim();
  };
  const audit = async (
    tx: StudioTx,
    auditAction: string,
    targetType: string,
    targetId: string | null,
    detail?: Record<string, unknown>,
  ): Promise<void> => {
    await tx.run(
      `INSERT INTO local_audit_log (id, actor_profile_id, action, target_type, target_id, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        `audit-local-${nextId()}`,
        actorProfileId,
        auditAction.slice(0, 80),
        targetType.slice(0, 40),
        targetId,
        detail ? JSON.stringify(detail) : null,
        new Date().toISOString(),
      ],
    );
  };
  if (action === 'listCourses') {
    return database.read(async (db) => {
      const rows = await db.all<StudioCourseRow>(`${STUDIO_COURSE_SELECT} ORDER BY c.published DESC, c.title`);
      return { items: rows.map(studioCourseDto) };
    });
  }
  if (action === 'analytics') {
    return database.read(async (db) => {
      const row = await db.get<Record<string, number | null>>(`
        SELECT
          (SELECT COUNT(*) FROM local_courses) AS courses,
          (SELECT COUNT(*) FROM local_courses WHERE published = 1) AS published_courses,
          (SELECT COUNT(*) FROM local_modules) AS modules,
          (SELECT COUNT(*) FROM local_lessons) AS lessons,
          (SELECT COUNT(*) FROM local_quizzes) AS quizzes,
          (SELECT COUNT(*) FROM local_questions) AS questions,
          (SELECT COUNT(*) FROM local_enrollments) AS enrollments,
          (SELECT COUNT(*) FROM local_lesson_progress WHERE completed = 1) AS completed_lessons,
          (SELECT COUNT(*) FROM local_quiz_attempts) AS quiz_attempts,
          (SELECT COUNT(*) FROM local_course_bookmarks) AS bookmarks,
          (SELECT COUNT(*) FROM local_notifications WHERE read_at IS NULL) AS unread_notifications
      `);
      const number = (key: string) => Number(row?.[key] ?? 0);
      return {
        courses: number('courses'),
        publishedCourses: number('published_courses'),
        modules: number('modules'),
        lessons: number('lessons'),
        quizzes: number('quizzes'),
        questions: number('questions'),
        enrollments: number('enrollments'),
        completedLessons: number('completed_lessons'),
        quizAttempts: number('quiz_attempts'),
        bookmarks: number('bookmarks'),
        unreadNotifications: number('unread_notifications'),
      };
    });
  }
  if (action === 'listCategories') {
    return database.read(async (db) => {
      const rows = await db.all<{
        id: string; slug: string; name: string; description: string;
        accent: string; artwork_key: string; position: number;
      }>('SELECT id, slug, name, description, accent, artwork_key, position FROM local_categories ORDER BY position, name');
      return {
        items: rows.map((row) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          description: row.description,
          accent: row.accent,
          artworkKey: row.artwork_key,
          position: row.position,
        })),
      };
    });
  }
  if (action === 'createCategory') {
    const name = stringField('name');
    if (name.length > 120) throw new RequestError(400, 'VALIDATION', 'Category name is too long.');
    const slug = stringField('slug').toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new RequestError(400, 'VALIDATION', 'Category slug must use lowercase letters, digits, or hyphens.');
    const accent = typeof body.accent === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.accent) ? body.accent : '#0032A0';
    return database.transaction(async (tx) => {
      const existing = await tx.get('SELECT 1 AS present FROM local_categories WHERE slug = ?', [slug]);
      if (existing) throw new RequestError(409, 'CONFLICT', 'This category slug is already used.');
      const next = await tx.get<{ position: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_categories');
      const id = `category-local-${nextId()}`;
      const position = next?.position ?? 1;
      await tx.run(
        `INSERT INTO local_categories (id, slug, name, description, accent, artwork_key, position, revision)
         VALUES (?, ?, ?, '', ?, ?, ?, 1)`,
        [id, slug, name, accent, slug, position],
      );
      await audit(tx, 'category.create', 'category', id, { slug });
      return { id, slug, name, description: '', accent, artworkKey: slug, position };
    });
  }
  if (action === 'createCourse') {
    const title = stringField('title');
    const slug = stringField('slug').toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new RequestError(400, 'VALIDATION', 'Slug must use lowercase letters, digits, or hyphens.');
    const subtitle = typeof body.subtitle === 'string' ? body.subtitle : '';
    const description = typeof body.description === 'string' ? body.description : '';
    return database.transaction(async (tx) => {
      const existing = await tx.get('SELECT 1 AS present FROM local_courses WHERE slug = ?', [slug]);
      if (existing) throw new RequestError(409, 'CONFLICT', 'This slug is already used.');
      const category = body.categoryId
        ? await tx.get<{ id: string }>('SELECT id FROM local_categories WHERE id = ?', [String(body.categoryId)])
        : await tx.get<{ id: string }>('SELECT id FROM local_categories ORDER BY position LIMIT 1');
      if (!category) throw new RequestError(400, 'VALIDATION', 'A course category is required.');
      const id = `course-local-${nextId()}`;
      await tx.run(
        `INSERT INTO local_courses
         (id, category_id, slug, title, subtitle, description, cover_key, difficulty, language,
          estimated_minutes, outcomes_json, prerequisites_json, skills_json, target_audience,
          instructor_name, instructor_title, published, content_version, revision)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 'beginner', 'tr', 60, '[]', '[]', '[]', '', 'BEÜN', NULL, 0, 1, 1)`,
        [id, category.id, slug, title, subtitle, description],
      );
      await audit(tx, 'course.create', 'course', id, { slug });
      const row = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [id]);
      return studioCourseDto(row!);
    });
  }
  if (action === 'getCourse') {
    const courseId = stringField('courseId');
    return database.read(async (db) => {
      const course = await db.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      const modules = await db.all<{ id: string; name: string; description: string; position: number }>(
        'SELECT id, name, description, position FROM local_modules WHERE course_id = ? ORDER BY position', [courseId],
      );
      const lessons = await db.all<{ id: string; module_id: string; title: string; type: string; position: number; preview: number }>(
        `SELECT l.id, l.module_id, l.title, l.type, l.position, l.preview FROM local_lessons l
         JOIN local_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.position, l.position`, [courseId],
      );
      const blocks = await db.all<{ id: string; lesson_id: string; type: string; payload_json: string }>(
        `SELECT b.id, b.lesson_id, b.type, b.payload_json FROM local_lesson_blocks b
         JOIN local_lessons l ON l.id = b.lesson_id JOIN local_modules m ON m.id = l.module_id
         WHERE m.course_id = ? ORDER BY b.lesson_id, b.position`, [courseId],
      );
      const lessonContent = new Map<string, {
        body: string;
        youtubeUrl: string | null;
        materials: { id: string; title: string; url: string; description: string | null }[];
      }>();
      for (const block of blocks) {
        const entry = lessonContent.get(block.lesson_id) ?? { body: '', youtubeUrl: null, materials: [] };
        try {
          const payload = JSON.parse(block.payload_json) as Record<string, unknown>;
          if (block.type === 'paragraph' && typeof payload.text === 'string') entry.body = payload.text;
          if (block.type === 'youtube' && typeof payload.videoId === 'string') entry.youtubeUrl = `https://www.youtube.com/watch?v=${payload.videoId}`;
          if (block.type === 'resource' && typeof payload.title === 'string' && typeof payload.uri === 'string') {
            entry.materials.push({
              id: block.id,
              title: payload.title,
              url: payload.uri,
              description: typeof payload.description === 'string' ? payload.description : null,
            });
          }
        } catch { /* ignore malformed admin preview block */ }
        lessonContent.set(block.lesson_id, entry);
      }
      const quizRows = await db.all<{
        id: string; lesson_id: string; title: string; pass_percent: number; question_count: number;
      }>(
        `SELECT z.id, z.lesson_id, z.title, z.pass_percent,
                (SELECT COUNT(*) FROM local_questions q WHERE q.quiz_id = z.id) AS question_count
         FROM local_quizzes z
         WHERE z.course_id = ?`, [courseId],
      );
      return {
        course: studioCourseDto(course),
        policy: { requiresProjects: course.requires_projects === 1, minQuizPercent: course.min_quiz_percent, requiresFinal: course.requires_final === 1 },
        modules: modules.map((module) => ({
          id: module.id, name: module.name, description: module.description, position: module.position,
          lessons: lessons.filter((lesson) => lesson.module_id === module.id).map((lesson) => {
            const quiz = quizRows.find((row) => row.lesson_id === lesson.id);
            return {
              id: lesson.id, title: lesson.title, type: lesson.type, position: lesson.position, preview: lesson.preview === 1,
              body: lessonContent.get(lesson.id)?.body ?? '',
              youtubeUrl: lessonContent.get(lesson.id)?.youtubeUrl ?? null,
              materials: lessonContent.get(lesson.id)?.materials ?? [],
              quiz: quiz
                ? { id: quiz.id, title: quiz.title, passPercent: quiz.pass_percent, questionCount: Number(quiz.question_count ?? 0) }
                : null,
            };
          }),
        })),
      };
    });
  }
  if (action === 'updateCourse') {
    const courseId = stringField('courseId');
    return database.transaction(async (tx) => {
      const existing = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title;
      const subtitle = typeof body.subtitle === 'string' ? body.subtitle : existing.subtitle;
      const description = typeof body.description === 'string' ? body.description : existing.description;
      await tx.run('UPDATE local_courses SET title = ?, subtitle = ?, description = ?, revision = revision + 1 WHERE id = ?',
        [title, subtitle, description, courseId]);
      await audit(tx, 'course.update', 'course', courseId);
      const row = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      return studioCourseDto(row!);
    });
  }
  if (action === 'publishCourse') {
    const courseId = stringField('courseId');
    if (typeof body.published !== 'boolean') throw new RequestError(400, 'VALIDATION', 'published must be boolean.');
    return database.transaction(async (tx) => {
      const existing = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      if (body.published) {
        const problems = await validateCourseForPublish(tx, courseId);
        if (problems.length > 0) {
          throw new RequestError(409, 'PUBLISH_BLOCKED', `Yayın engellendi: ${problems.slice(0, 3).join('; ')}`);
        }
      }
      await tx.run(
        'UPDATE local_courses SET published = ?, content_version = content_version + ?, revision = revision + 1 WHERE id = ?',
        [body.published ? 1 : 0, body.published ? 1 : 0, courseId],
      );
      if (body.published) {
        // Immutable snapshot per publish keeps a restorable history of exactly what went live.
        const snapshot = await buildCourseSnapshot(tx, courseId);
        const version = existing.content_version + 1;
        await tx.run(
          `INSERT OR REPLACE INTO local_course_versions (id, course_id, version, snapshot_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [`version-local:${courseId}:${version}`, courseId, version, JSON.stringify(snapshot), actorProfileId, new Date().toISOString()],
        );
      }
      await audit(tx, body.published ? 'course.publish' : 'course.unpublish', 'course', courseId, {
        version: existing.content_version + (body.published ? 1 : 0),
      });
      // Real event: an unpublished course becoming public again notifies its active learners.
      if (body.published && existing.published !== 1) {
        const enrolled = await tx.all<{ profile_id: string }>(
          "SELECT profile_id FROM local_enrollments WHERE course_id = ? AND status = 'active'",
          [courseId],
        );
        const createdAt = new Date().toISOString();
        const version = existing.content_version + 1;
        for (const learner of enrolled) {
          await tx.run(
            `INSERT OR IGNORE INTO local_notifications
               (id, profile_id, kind, title, body, screen_route, read_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
            [
              `local-notification:publish:${courseId}:${learner.profile_id}:${version}`,
              learner.profile_id,
              'course_published',
              `${existing.title} yeniden yayında`,
              'Kayıtlı olduğunuz eğitim güncellendi. Değişiklikleri inceleyebilirsiniz.',
              `/course/${courseId}`,
              createdAt,
            ],
          );
        }
      }
      const row = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      return studioCourseDto(row!);
    });
  }
  if (action === 'addModule') {
    const courseId = stringField('courseId');
    const name = stringField('name');
    return database.transaction(async (tx) => {
      const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ?', [courseId]);
      if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      const next = await tx.get<{ position: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_modules WHERE course_id = ?', [courseId]);
      const id = `module-local-${nextId()}`;
      await tx.run('INSERT INTO local_modules (id, course_id, name, description, position) VALUES (?, ?, ?, ?, ?)',
        [id, courseId, name, '', next?.position ?? 1]);
      await audit(tx, 'module.create', 'module', id, { courseId });
      return { id, courseId, name, position: next?.position ?? 1 };
    });
  }
  if (action === 'addLesson') {
    const moduleId = stringField('moduleId');
    const title = stringField('title');
    return database.transaction(async (tx) => {
      const module = await tx.get<{ course_id: string }>('SELECT course_id FROM local_modules WHERE id = ?', [moduleId]);
      if (!module) throw new RequestError(404, 'NOT_FOUND', 'Module not found.');
      const next = await tx.get<{ position: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_lessons WHERE module_id = ?', [moduleId]);
      const id = `lesson-local-${nextId()}`;
      const position = next?.position ?? 1;
      await tx.run(
        `INSERT INTO local_lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position, xp_reward)
         VALUES (?, ?, ?, 'reading', 10, '', 'view', 0, ?, 0)`, [id, moduleId, title, position],
      );
      await tx.run(
        'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
        [`block-local-${nextId()}`, id, 'heading', 1, JSON.stringify({ level: 1, text: title })],
      );
      await audit(tx, 'lesson.create', 'lesson', id, { moduleId });
      return { id, moduleId, title, type: 'reading', position };
    });
  }
  if (action === 'updateLesson') {
    const lessonId = stringField('lessonId');
    return database.transaction(async (tx) => {
      const lesson = await tx.get<{ id: string; title: string; module_id: string }>(
        'SELECT id, title, module_id FROM local_lessons WHERE id = ?', [lessonId],
      );
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : lesson.title;
      await tx.run('UPDATE local_lessons SET title = ? WHERE id = ?', [title, lessonId]);
      if (typeof body.body === 'string') {
        const text = body.body.trim();
        await tx.run("DELETE FROM local_lesson_blocks WHERE lesson_id = ? AND type = 'paragraph'", [lessonId]);
        if (text) {
          const next = await tx.get<{ position: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_lesson_blocks WHERE lesson_id = ?', [lessonId]);
          await tx.run(
            'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
            [`block-local-${nextId()}`, lessonId, 'paragraph', next?.position ?? 1, JSON.stringify({ text })],
          );
        }
      }
      await audit(tx, 'lesson.update', 'lesson', lessonId);
      return { id: lessonId, title };
    });
  }
  if (action === 'setLessonPreview') {
    const lessonId = stringField('lessonId');
    if (typeof body.preview !== 'boolean') throw new RequestError(400, 'VALIDATION', 'preview must be boolean.');
    return database.transaction(async (tx) => {
      const lesson = await tx.get('SELECT 1 AS present FROM local_lessons WHERE id = ?', [lessonId]);
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      await tx.run('UPDATE local_lessons SET preview = ? WHERE id = ?', [body.preview ? 1 : 0, lessonId]);
      await audit(tx, 'lesson.preview.set', 'lesson', lessonId, { preview: body.preview });
      return { lessonId, preview: body.preview };
    });
  }
  if (action === 'addYoutube') {
    const lessonId = stringField('lessonId');
    const source = parseYouTubeVideoSource(stringField('url'));
    if (!source) throw new RequestError(400, 'VALIDATION', 'A valid YouTube URL or video ID is required.');
    return database.transaction(async (tx) => {
      const lesson = await tx.get('SELECT 1 AS present FROM local_lessons WHERE id = ?', [lessonId]);
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      await tx.run("DELETE FROM local_lesson_blocks WHERE lesson_id = ? AND type = 'youtube'", [lessonId]);
      const next = await tx.get<{ position: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_lesson_blocks WHERE lesson_id = ?', [lessonId]);
      const position = next?.position ?? 1;
      await tx.run(
        'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
        [`block-local-${nextId()}`, lessonId, 'youtube', position, JSON.stringify({ videoId: source.videoId, title: 'Video ders' })],
      );
      await audit(tx, 'lesson.youtube.set', 'lesson', lessonId, { videoId: source.videoId });
      return { lessonId, videoId: source.videoId, position };
    });
  }
  if (action === 'addQuiz') {
    const lessonId = stringField('lessonId');
    const title = stringField('title');
    const prompt = stringField('prompt');
    const options = body.options;
    if (!Array.isArray(options) || options.length < 2 || options.length > 6) {
      throw new RequestError(400, 'VALIDATION', 'Quiz requires 2 to 6 options.');
    }
    const labels = options.map((option) => typeof option === 'string' ? option.trim() : '');
    if (labels.some((label) => !label)) throw new RequestError(400, 'VALIDATION', 'Every quiz option needs text.');
    const correctIndex = body.correctIndex;
    if (typeof correctIndex !== 'number' || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= labels.length) {
      throw new RequestError(400, 'VALIDATION', 'A valid correct option is required.');
    }
    const passPercent = body.passPercent === undefined ? 70 : body.passPercent;
    if (typeof passPercent !== 'number' || !Number.isInteger(passPercent) || passPercent < 0 || passPercent > 100) {
      throw new RequestError(400, 'VALIDATION', 'passPercent must be an integer from 0 to 100.');
    }
    return database.transaction(async (tx) => {
      const lesson = await tx.get<{ course_id: string }>(
        `SELECT m.course_id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id WHERE l.id = ?`, [lessonId],
      );
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      const existing = await tx.get<{ id: string }>('SELECT id FROM local_quizzes WHERE lesson_id = ?', [lessonId]);
      const quizId = existing?.id ?? `quiz-local-${nextId()}`;
      if (existing) {
        await tx.run('DELETE FROM local_private_question_details WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)', [quizId]);
        await tx.run('DELETE FROM local_private_answers WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)', [quizId]);
        await tx.run('DELETE FROM local_questions WHERE quiz_id = ?', [quizId]);
        await tx.run(
          'UPDATE local_quizzes SET title = ?, pass_percent = ?, quiz_version = quiz_version + 1 WHERE id = ?',
          [title, passPercent, quizId],
        );
      } else {
        await tx.run(
          `INSERT INTO local_quizzes (id, lesson_id, course_id, title, description, quiz_version, pass_percent, xp_reward, position, time_limit_seconds)
           VALUES (?, ?, ?, ?, NULL, 1, ?, 0, 1, NULL)`,
          [quizId, lessonId, lesson.course_id, title, passPercent],
        );
      }
      const questionId = `question-local-${nextId()}`;
      await tx.run(
        `INSERT INTO local_questions (id, quiz_id, type, prompt, payload_json, points, position)
         VALUES (?, ?, 'single', ?, '{}', 1, 1)`, [questionId, quizId, prompt],
      );
      for (const [index, label] of labels.entries()) {
        await tx.run(
          `INSERT INTO local_private_answers (id, question_id, label, is_correct, match_key, position)
           VALUES (?, ?, ?, ?, NULL, ?)`,
          [`answer-local-${nextId()}`, questionId, label, index === correctIndex ? 1 : 0, index + 1],
        );
      }
      await tx.run('INSERT INTO local_private_question_details (question_id, explanation) VALUES (?, ?)', [questionId, '']);
      await tx.run("UPDATE local_lessons SET completion_rule = 'quiz_pass' WHERE id = ?", [lessonId]);
      await audit(tx, 'quiz.save', 'quiz', quizId, { lessonId, questions: 1 });
      return { quizId, questionId, passPercent };
    });
  }
  if (action === 'listProjectsAdmin') {
    const courseId = typeof body.courseId === 'string' && body.courseId.trim() ? body.courseId.trim() : null;
    return database.read(async (db) => {
      const rows = await db.all<MiniProjectRow & { course_title: string }>(
        `SELECT p.*, c.title AS course_title FROM local_mini_projects p
         JOIN local_courses c ON c.id = p.course_id
         ${courseId ? 'WHERE p.course_id = ?' : ''}
         ORDER BY c.title, p.position, p.title`,
        courseId ? [courseId] : [],
      );
      return {
        items: rows.map((row) => ({
          ...miniProjectDto(row, true),
          courseTitle: row.course_title,
          published: row.published === 1,
        })),
      };
    });
  }
  if (action === 'getLessonEditor') {
    const lessonId = stringField('lessonId');
    return database.read(async (db) => {
      const lesson = await db.get<{ id: string; title: string; module_id: string }>(
        'SELECT id, title, module_id FROM local_lessons WHERE id = ?', [lessonId],
      );
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      const blocks = await db.all<{ id: string; type: string; position: number; payload_json: string }>(
        'SELECT id, type, position, payload_json FROM local_lesson_blocks WHERE lesson_id = ? ORDER BY position', [lessonId],
      );
      return {
        lessonId: lesson.id,
        title: lesson.title,
        blocks: blocks.map((block) => {
          let payload: unknown = {};
          try { payload = JSON.parse(block.payload_json); } catch { payload = {}; }
          return { id: block.id, type: block.type, position: block.position, payload: isRecordValue(payload) ? payload : {} };
        }),
      };
    });
  }
  if (action === 'saveLessonBlocks') {
    const lessonId = stringField('lessonId');
    if (!Array.isArray(body.blocks) || body.blocks.length > 100) {
      throw new RequestError(400, 'VALIDATION', 'Blocks must be a list of at most 100 items.');
    }
    const ALLOWED_BLOCK_TYPES = new Set([
      'heading', 'paragraph', 'markdown', 'callout', 'key_concept', 'warning', 'quote', 'bullets', 'steps',
      'flashcards', 'code', 'image', 'video', 'youtube', 'resource', 'quiz_link', 'table', 'expandable', 'term',
      'knowledge_check', 'predict', 'summary', 'references', 'comparison', 'practice',
    ]);
    const normalized = body.blocks.map((block, index) => {
      if (!isRecordValue(block) || typeof block.type !== 'string' || !ALLOWED_BLOCK_TYPES.has(block.type)) {
        throw new RequestError(400, 'VALIDATION', `Block ${index + 1} has an unsupported type.`);
      }
      if (block.payload !== undefined && !isRecordValue(block.payload)) {
        throw new RequestError(400, 'VALIDATION', `Block ${index + 1} payload must be an object.`);
      }
      const payload = isRecordValue(block.payload) ? block.payload : {};
      const parsed = parseLessonBlock({
        id: `validate-${index}`, lessonId, position: index + 1, type: block.type, payload,
      });
      if (parsed.type === 'unknown') {
        throw new RequestError(400, 'VALIDATION', `Block ${index + 1} content is invalid.`);
      }
      return { type: block.type, payload, position: index + 1 };
    });
    return database.transaction(async (tx) => {
      const lesson = await tx.get('SELECT 1 AS present FROM local_lessons WHERE id = ?', [lessonId]);
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      await tx.run('DELETE FROM local_lesson_blocks WHERE lesson_id = ?', [lessonId]);
      for (const block of normalized) {
        await tx.run(
          'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
          [`block-local-${nextId()}`, lessonId, block.type, block.position, JSON.stringify(block.payload)],
        );
      }
      await audit(tx, 'lesson.blocks.save', 'lesson', lessonId, { blocks: normalized.length });
      return { lessonId, blocks: normalized.length };
    });
  }
  if (action === 'setMiniProjectPublished') {
    const projectId = stringField('projectId');
    if (typeof body.published !== 'boolean') throw new RequestError(400, 'VALIDATION', 'published must be boolean.');
    return database.transaction(async (tx) => {
      const existing = await tx.get('SELECT 1 AS present FROM local_mini_projects WHERE id = ?', [projectId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Mini project not found.');
      await tx.run(
        'UPDATE local_mini_projects SET published = ?, updated_at = ?, revision = revision + 1 WHERE id = ?',
        [body.published ? 1 : 0, new Date().toISOString(), projectId],
      );
      await audit(tx, body.published ? 'project.publish' : 'project.archive', 'mini_project', projectId);
      return { id: projectId, published: body.published };
    });
  }
  if (action === 'saveMiniProject') {
    const projectId = typeof body.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : null;
    const courseId = stringField('courseId');
    const title = stringField('title').slice(0, 200);
    const slug = stringField('slug').toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new RequestError(400, 'VALIDATION', 'Project slug must use lowercase letters, digits, or hyphens.');
    const description = typeof body.description === 'string' ? body.description.slice(0, 2000) : '';
    const level = body.level === 'intermediate' || body.level === 'advanced' ? body.level : 'beginner';
    const minutes = body.estimatedMinutes === undefined ? 60 : body.estimatedMinutes;
    if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 5 || minutes > 2400) {
      throw new RequestError(400, 'VALIDATION', 'Estimated minutes must be 5 to 2400.');
    }
    const list = (value: unknown, max: number): string[] => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().slice(0, 500)).filter(Boolean).slice(0, max)
        : []
    );
    const steps = (Array.isArray(body.steps) ? body.steps : [])
      .filter(isRecordValue)
      .map((step) => ({
        title: typeof step.title === 'string' ? step.title.trim().slice(0, 200) : '',
        description: typeof step.description === 'string' ? step.description.slice(0, 1000) : '',
      }))
      .filter((step) => step.title && step.description)
      .slice(0, 20);
    const checklist = list(body.checklist, 15);
    if (checklist.length === 0) throw new RequestError(400, 'VALIDATION', 'A project needs a completion checklist.');
    const published = body.published === true;
    return database.transaction(async (tx) => {
      const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ?', [courseId]);
      if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      const slugOwner = await tx.get<{ id: string }>('SELECT id FROM local_mini_projects WHERE slug = ?', [slug]);
      if (slugOwner && slugOwner.id !== projectId) throw new RequestError(409, 'CONFLICT', 'This project slug is already used.');
      const now = new Date().toISOString();
      const values = [
        courseId, slug, title, description, level, minutes,
        JSON.stringify(list(body.goals, 10)), JSON.stringify(list(body.requirements, 10)), JSON.stringify(steps),
        typeof body.starterCode === 'string' ? body.starterCode.slice(0, 20000) : '',
        typeof body.starterLanguage === 'string' ? body.starterLanguage.slice(0, 40) : 'text',
        JSON.stringify(list(body.hints, 10)),
        typeof body.expectedOutput === 'string' ? body.expectedOutput.slice(0, 4000) : '',
        typeof body.solutionCode === 'string' ? body.solutionCode.slice(0, 20000) : '',
        typeof body.solutionLanguage === 'string' ? body.solutionLanguage.slice(0, 40) : 'text',
        JSON.stringify(checklist), published ? 1 : 0, now,
      ];
      let id = projectId;
      if (id) {
        const existing = await tx.get('SELECT 1 AS present FROM local_mini_projects WHERE id = ?', [id]);
        if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Mini project not found.');
        await tx.run(
          `UPDATE local_mini_projects SET course_id = ?, slug = ?, title = ?, description = ?, level = ?,
             estimated_minutes = ?, goals_json = ?, requirements_json = ?, steps_json = ?, starter_code = ?,
             starter_language = ?, hints_json = ?, expected_output = ?, solution_code = ?, solution_language = ?,
             checklist_json = ?, published = ?, updated_at = ?, revision = revision + 1 WHERE id = ?`,
          [...values, id],
        );
      } else {
        id = `project-local-${nextId()}`;
        await tx.run(
          `INSERT INTO local_mini_projects
             (id, course_id, slug, title, description, level, estimated_minutes, goals_json, requirements_json,
              steps_json, starter_code, starter_language, hints_json, expected_output, solution_code, solution_language,
              checklist_json, published, position, revision, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                  COALESCE((SELECT MAX(position) FROM local_mini_projects WHERE course_id = ?), 0) + 1, 1, ?, ?
           `,
          [id, ...values.slice(0, 17), courseId, now, now],
        );
      }
      await audit(tx, projectId ? 'project.update' : 'project.create', 'mini_project', id, { published, courseId });
      return { id, slug, title, published };
    });
  }
  if (action === 'updateCoursePolicy') {
    const courseId = stringField('courseId');
    const requiresProjects = body.requiresProjects === true;
    const requiresFinal = body.requiresFinal === true;
    const minQuizPercent = body.minQuizPercent === undefined ? 70 : body.minQuizPercent;
    if (typeof minQuizPercent !== 'number' || !Number.isInteger(minQuizPercent) || minQuizPercent < 0 || minQuizPercent > 100) {
      throw new RequestError(400, 'VALIDATION', 'minQuizPercent must be an integer from 0 to 100.');
    }
    return database.transaction(async (tx) => {
      const existing = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ?', [courseId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      if (requiresFinal) {
        const final = await tx.get(
          'SELECT 1 AS present FROM local_course_finals WHERE course_id = ? AND published = 1', [courseId],
        );
        if (!final) throw new RequestError(409, 'CONFLICT', 'Publish a final assessment before requiring it for completion.');
      }
      await tx.run(
        'UPDATE local_courses SET requires_projects = ?, min_quiz_percent = ?, requires_final = ?, revision = revision + 1 WHERE id = ?',
        [requiresProjects ? 1 : 0, minQuizPercent, requiresFinal ? 1 : 0, courseId],
      );
      await audit(tx, 'course.policy.update', 'course', courseId, { requiresProjects, minQuizPercent, requiresFinal });
      return { courseId, requiresProjects, minQuizPercent, requiresFinal };
    });
  }
  if (action === 'listCourseFinals') {
    return database.read(async (db) => {
      const rows = await db.all<{
        id: string; course_id: string; title: string; description: string | null; final_version: number;
        pass_percent: number; time_limit_seconds: number | null; published: number;
        question_count: number;
      } & Record<string, unknown>>(
        `SELECT f.id, f.course_id, f.title, f.description, f.final_version, f.pass_percent,
                f.time_limit_seconds, f.published,
                (SELECT COUNT(*) FROM local_final_questions q WHERE q.final_id = f.id) AS question_count
         FROM local_course_finals f ORDER BY f.title`,
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          courseId: row.course_id,
          title: row.title,
          description: row.description,
          version: row.final_version,
          passPercent: row.pass_percent,
          timeLimitSeconds: row.time_limit_seconds,
          published: row.published === 1,
          questionCount: Number(row.question_count ?? 0),
        })),
      };
    });
  }
  if (action === 'getFinalEditor') {
    const finalId = stringField('finalId');
    return database.read(async (db) => {
      const row = await db.get<{
        id: string; course_id: string; title: string; description: string | null; final_version: number;
        pass_percent: number; time_limit_seconds: number | null; published: number;
      }>('SELECT id, course_id, title, description, final_version, pass_percent, time_limit_seconds, published FROM local_course_finals WHERE id = ?', [finalId]);
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Final assessment not found.');
      const questions = await db.all<{
        id: string; type: string; prompt: string; payload_json: string; points: number; position: number;
      }>('SELECT id, type, prompt, payload_json, points, position FROM local_final_questions WHERE final_id = ? ORDER BY position', [finalId]);
      const explanations = await db.all<{ question_id: string; explanation: string }>(
        `SELECT d.question_id, d.explanation FROM local_private_final_details d
         JOIN local_final_questions q ON q.id = d.question_id WHERE q.final_id = ?`, [finalId],
      );
      const options = await db.all<{ question_id: string; label: string; is_correct: number; match_key: string | null }>(
        `SELECT a.question_id, a.label, a.is_correct, a.match_key FROM local_private_final_answers a
         JOIN local_final_questions q ON q.id = a.question_id WHERE q.final_id = ? ORDER BY a.question_id, a.position`, [finalId],
      );
      return {
        final: {
          id: row.id, courseId: row.course_id, title: row.title, description: row.description,
          version: row.final_version, passPercent: row.pass_percent, timeLimitSeconds: row.time_limit_seconds,
          published: row.published === 1,
        },
        questions: questions.map((question) => {
          let payload: Record<string, unknown> = {};
          try { payload = JSON.parse(question.payload_json) as Record<string, unknown>; } catch { payload = {}; }
          return {
            id: question.id, type: question.type, prompt: question.prompt, points: question.points,
            position: question.position, payload,
            explanation: explanations.find((entry) => entry.question_id === question.id)?.explanation ?? '',
            options: options.filter((option) => option.question_id === question.id).map((option) => ({
              label: option.label, isCorrect: option.is_correct === 1, matchKey: option.match_key,
            })),
          };
        }),
      };
    });
  }
  if (action === 'saveFinal') {
    const courseId = stringField('courseId');
    const title = stringField('title');
    const description = typeof body.description === 'string' ? body.description.slice(0, 2000) : null;
    const passPercent = body.passPercent === undefined ? 70 : body.passPercent;
    if (typeof passPercent !== 'number' || !Number.isInteger(passPercent) || passPercent < 0 || passPercent > 100) {
      throw new RequestError(400, 'VALIDATION', 'passPercent must be an integer from 0 to 100.');
    }
    const timeLimitSeconds = body.timeLimitSeconds === undefined || body.timeLimitSeconds === null
      ? null
      : body.timeLimitSeconds;
    if (timeLimitSeconds !== null && (typeof timeLimitSeconds !== 'number' || !Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 60 || timeLimitSeconds > 28800)) {
      throw new RequestError(400, 'VALIDATION', 'timeLimitSeconds must be between 60 and 28800.');
    }
    const questions = parseAdminQuizQuestions(body.questions);
    return database.transaction(async (tx) => {
      const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ?', [courseId]);
      if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
      const existing = await tx.get<{ id: string }>('SELECT id FROM local_course_finals WHERE course_id = ?', [courseId]);
      const finalId = existing?.id ?? `final-local-${nextId()}`;
      const now = new Date().toISOString();
      if (existing) {
        await tx.run(
          'DELETE FROM local_final_questions WHERE final_id = ?', [finalId],
        );
        await tx.run(
          `UPDATE local_course_finals SET title = ?, description = ?, pass_percent = ?, time_limit_seconds = ?,
             final_version = final_version + 1, updated_at = ? WHERE id = ?`,
          [title, description, passPercent, timeLimitSeconds, now, finalId],
        );
      } else {
        await tx.run(
          `INSERT INTO local_course_finals
             (id, course_id, title, description, final_version, pass_percent, time_limit_seconds, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, 0, ?, ?)`,
          [finalId, courseId, title, description, passPercent, timeLimitSeconds, now, now],
        );
      }
      for (const [questionIndex, question] of questions.entries()) {
        const questionId = `final-question-${nextId()}`;
        await tx.run(
          `INSERT INTO local_final_questions (id, final_id, type, prompt, payload_json, points, position)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [questionId, finalId, question.type, question.prompt, JSON.stringify(question.payload), question.points, questionIndex + 1],
        );
        for (const answer of question.answers) {
          await tx.run(
            `INSERT INTO local_private_final_answers (id, question_id, label, is_correct, match_key, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [`final-answer-${nextId()}`, questionId, answer.label, answer.isCorrect ? 1 : 0, answer.matchKey, answer.position],
          );
        }
        await tx.run(
          'INSERT INTO local_private_final_details (question_id, explanation) VALUES (?, ?)',
          [questionId, question.explanation],
        );
      }
      await audit(tx, 'final.save', 'course_final', finalId, { courseId, questions: questions.length });
      return { finalId, courseId, passPercent, questions: questions.length };
    });
  }
  if (action === 'setFinalPublished') {
    const finalId = stringField('finalId');
    if (typeof body.published !== 'boolean') throw new RequestError(400, 'VALIDATION', 'published must be boolean.');
    return database.transaction(async (tx) => {
      const row = await tx.get<{ course_id: string }>(
        'SELECT course_id FROM local_course_finals WHERE id = ?', [finalId],
      );
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Final assessment not found.');
      if (body.published) {
        const count = await tx.get<{ total: number }>(
          'SELECT COUNT(*) AS total FROM local_final_questions WHERE final_id = ?', [finalId],
        );
        if (Number(count?.total ?? 0) === 0) {
          throw new RequestError(409, 'CONFLICT', 'An empty final assessment cannot be published.');
        }
      }
      await tx.run(
        'UPDATE local_course_finals SET published = ?, updated_at = ? WHERE id = ?',
        [body.published ? 1 : 0, new Date().toISOString(), finalId],
      );
      await audit(tx, body.published ? 'final.publish' : 'final.unpublish', 'course_final', finalId);
      return { finalId, courseId: row.course_id, published: body.published };
    });
  }
  if (action === 'listPathsAdmin') {
    return database.read(async (db) => {
      const rows = await db.all<{
        id: string; slug: string; title: string; subtitle: string; description: string;
        level: string; published: number; position: number; estimated_minutes: number;
        purpose: string; audience: string; prerequisites_json: string; skills_json: string; next_steps: string;
      }>(
        `SELECT id, slug, title, subtitle, description, level, published, position, estimated_minutes,
                purpose, audience, prerequisites_json, skills_json, next_steps
         FROM local_learning_paths ORDER BY position, title`,
      );
      const items = [];
      for (const row of rows) {
        const courses = await db.all<{ course_id: string; title: string }>(
          `SELECT lpc.course_id, c.title FROM local_learning_path_courses lpc
           JOIN local_courses c ON c.id = lpc.course_id WHERE lpc.path_id = ? ORDER BY lpc.position`,
          [row.id],
        );
        items.push({
          id: row.id,
          slug: row.slug,
          title: row.title,
          subtitle: row.subtitle,
          description: row.description,
          level: row.level,
          purpose: row.purpose,
          audience: row.audience,
          prerequisites: pathStringList(row.prerequisites_json),
          skills: pathStringList(row.skills_json),
          nextSteps: row.next_steps,
          published: row.published === 1,
          position: row.position,
          estimatedMinutes: row.estimated_minutes,
          courses: courses.map((course) => ({ id: course.course_id, title: course.title })),
        });
      }
      return { items };
    });
  }
  if (action === 'saveLearningPath') {
    const pathId = typeof body.pathId === 'string' && body.pathId.trim() ? body.pathId.trim() : null;
    const title = stringField('title').slice(0, 200);
    const slug = stringField('slug').toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new RequestError(400, 'VALIDATION', 'Path slug must use lowercase letters, digits, or hyphens.');
    const subtitle = typeof body.subtitle === 'string' ? body.subtitle.slice(0, 300) : '';
    const description = typeof body.description === 'string' ? body.description.slice(0, 2000) : '';
    const purpose = typeof body.purpose === 'string' ? body.purpose.slice(0, 500) : '';
    const audience = typeof body.audience === 'string' ? body.audience.slice(0, 500) : '';
    const nextSteps = typeof body.nextSteps === 'string' ? body.nextSteps.slice(0, 500) : '';
    const stringList = (value: unknown, max: number): string[] => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, max)
        : []
    );
    const prerequisites = stringList(body.prerequisites, 10);
    const skills = stringList(body.skills, 12);
    const level = body.level === 'intermediate' || body.level === 'advanced' ? body.level : 'beginner';
    const published = body.published === true;
    if (!Array.isArray(body.courseIds) || body.courseIds.length === 0 || body.courseIds.length > 20) {
      throw new RequestError(400, 'VALIDATION', 'A learning path needs 1 to 20 courses.');
    }
    const courseIds = [...new Set(body.courseIds.map((id) => (typeof id === 'string' ? id.trim() : '')))];
    if (courseIds.some((id) => !/^[A-Za-z0-9_-]{1,150}$/.test(id))) {
      throw new RequestError(400, 'VALIDATION', 'Course ids are invalid.');
    }
    if (published && courseIds.length === 0) throw new RequestError(400, 'VALIDATION', 'An empty path cannot be published.');
    return database.transaction(async (tx) => {
      for (const courseId of courseIds) {
        const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ? AND published = 1', [courseId]);
        if (!course) throw new RequestError(404, 'NOT_FOUND', `Course not found: ${courseId}`);
      }
      const slugOwner = await tx.get<{ id: string }>('SELECT id FROM local_learning_paths WHERE slug = ?', [slug]);
      if (slugOwner && slugOwner.id !== pathId) throw new RequestError(409, 'CONFLICT', 'This path slug is already used.');
      const now = new Date().toISOString();
      let id = pathId;
      if (id) {
        const existing = await tx.get('SELECT 1 AS present FROM local_learning_paths WHERE id = ?', [id]);
        if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Learning path not found.');
        await tx.run(
          `UPDATE local_learning_paths SET slug = ?, title = ?, subtitle = ?, description = ?, level = ?,
             purpose = ?, audience = ?, prerequisites_json = ?, skills_json = ?, next_steps = ?,
             published = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
          [
            slug, title, subtitle, description, level,
            purpose, audience, JSON.stringify(prerequisites), JSON.stringify(skills), nextSteps,
            published ? 1 : 0, now, id,
          ],
        );
      } else {
        const next = await tx.get<{ position: number }>(
          'SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_learning_paths',
        );
        id = `path-local-${nextId()}`;
        await tx.run(
          `INSERT INTO local_learning_paths
             (id, slug, title, subtitle, description, level, estimated_minutes, published, position, revision,
              purpose, audience, prerequisites_json, skills_json, next_steps, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id, slug, title, subtitle, description, level, published ? 1 : 0, next?.position ?? 1,
            purpose, audience, JSON.stringify(prerequisites), JSON.stringify(skills), nextSteps, now, now,
          ],
        );
      }
      await tx.run('DELETE FROM local_learning_path_courses WHERE path_id = ?', [id]);
      for (const [index, courseId] of courseIds.entries()) {
        await tx.run(
          'INSERT INTO local_learning_path_courses (path_id, course_id, position) VALUES (?, ?, ?)',
          [id, courseId, index + 1],
        );
      }
      await tx.run(
        `UPDATE local_learning_paths SET estimated_minutes = (
           SELECT COALESCE(SUM(c.estimated_minutes), 0) FROM local_learning_path_courses lpc
           JOIN local_courses c ON c.id = lpc.course_id WHERE lpc.path_id = ?
         ) WHERE id = ?`,
        [id, id],
      );
      await audit(tx, pathId ? 'path.update' : 'path.create', 'learning_path', id, { published, courses: courseIds.length });
      const saved = await tx.get<{ id: string; slug: string; title: string; level: string; published: number }>(
        'SELECT id, slug, title, level, published FROM local_learning_paths WHERE id = ?', [id],
      );
      return { id: saved!.id, slug: saved!.slug, title: saved!.title, level: saved!.level, published: saved!.published === 1, courseIds };
    });
  }
  if (action === 'listContentReports') {
    const status = typeof body.status === 'string' && (CONTENT_REPORT_STATUSES as readonly string[]).includes(body.status)
      ? body.status
      : null;
    return database.read(async (db) => {
      const rows = await db.all<{
        id: string; category: string; message: string; status: string; resolution_note: string | null;
        course_id: string | null; lesson_id: string | null; quiz_id: string | null;
        created_at: string; updated_at: string; display_name: string | null;
      }>(
        `SELECT r.id, r.category, r.message, r.status, r.resolution_note, r.course_id, r.lesson_id, r.quiz_id,
                r.created_at, r.updated_at, p.display_name
         FROM local_content_reports r LEFT JOIN local_profiles p ON p.id = r.profile_id
         ${status ? 'WHERE r.status = ?' : ''}
         ORDER BY r.created_at DESC LIMIT 100`,
        status ? [status] : [],
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          category: row.category,
          message: row.message,
          status: row.status,
          resolutionNote: row.resolution_note,
          courseId: row.course_id,
          lessonId: row.lesson_id,
          quizId: row.quiz_id,
          reporterName: row.display_name,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
    });
  }
  if (action === 'updateContentReport') {
    const reportId = stringField('reportId');
    const status = body.status;
    if (typeof status !== 'string' || !(CONTENT_REPORT_STATUSES as readonly string[]).includes(status)) {
      throw new RequestError(400, 'VALIDATION', 'Report status is invalid.');
    }
    const resolutionNote = typeof body.resolutionNote === 'string' ? body.resolutionNote.slice(0, 1000) : null;
    return database.transaction(async (tx) => {
      const existing = await tx.get('SELECT 1 AS present FROM local_content_reports WHERE id = ?', [reportId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Report not found.');
      await tx.run(
        'UPDATE local_content_reports SET status = ?, resolution_note = ?, updated_at = ? WHERE id = ?',
        [status, resolutionNote, new Date().toISOString(), reportId],
      );
      await audit(tx, 'content_report.update', 'content_report', reportId, { status });
      return { id: reportId, status, resolutionNote };
    });
  }
  if (action === 'getQuizQuestions') {
    const lessonId = stringField('lessonId');
    return database.read(async (db) => {
      const quiz = await db.get<{ id: string; title: string; pass_percent: number }>(
        'SELECT id, title, pass_percent FROM local_quizzes WHERE lesson_id = ?', [lessonId],
      );
      if (!quiz) return { quiz: null, questions: [] };
      const questions = await db.all<{ id: string; type: string; prompt: string; payload_json: string; points: number; position: number }>(
        'SELECT id, type, prompt, payload_json, points, position FROM local_questions WHERE quiz_id = ? ORDER BY position', [quiz.id],
      );
      const answers = await db.all<{ question_id: string; label: string; is_correct: number; match_key: string | null; position: number }>(
        `SELECT question_id, label, is_correct, match_key, position FROM local_private_answers
         WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?) ORDER BY position`, [quiz.id],
      );
      const explanations = await db.all<{ question_id: string; explanation: string }>(
        `SELECT question_id, explanation FROM local_private_question_details
         WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)`, [quiz.id],
      );
      return {
        quiz: { id: quiz.id, title: quiz.title, passPercent: quiz.pass_percent },
        questions: questions.map((question) => {
          let payload: Record<string, unknown> = {};
          try { payload = JSON.parse(question.payload_json) as Record<string, unknown>; } catch { payload = {}; }
          const options = answers.filter((answer) => answer.question_id === question.id);
          return {
            id: question.id,
            type: question.type,
            prompt: question.prompt,
            points: question.points,
            explanation: explanations.find((entry) => entry.question_id === question.id)?.explanation ?? '',
            options: options.map((option) => ({ label: option.label, isCorrect: option.is_correct === 1, matchKey: option.match_key })),
            payload,
          };
        }),
      };
    });
  }
  if (action === 'saveQuizQuestions') {
    const lessonId = stringField('lessonId');
    const title = stringField('title');
    const passPercent = body.passPercent === undefined ? 70 : body.passPercent;
    if (typeof passPercent !== 'number' || !Number.isInteger(passPercent) || passPercent < 0 || passPercent > 100) {
      throw new RequestError(400, 'VALIDATION', 'passPercent must be an integer from 0 to 100.');
    }
    const questions = parseAdminQuizQuestions(body.questions);
    return database.transaction(async (tx) => {
      const lesson = await tx.get<{ course_id: string }>(
        `SELECT m.course_id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id WHERE l.id = ?`, [lessonId],
      );
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      const existing = await tx.get<{ id: string }>('SELECT id FROM local_quizzes WHERE lesson_id = ?', [lessonId]);
      const quizId = existing?.id ?? `quiz-local-${nextId()}`;
      if (existing) {
        await tx.run('DELETE FROM local_private_question_details WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)', [quizId]);
        await tx.run('DELETE FROM local_private_answers WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)', [quizId]);
        await tx.run('DELETE FROM local_questions WHERE quiz_id = ?', [quizId]);
        await tx.run(
          'UPDATE local_quizzes SET title = ?, pass_percent = ?, quiz_version = quiz_version + 1 WHERE id = ?',
          [title, passPercent, quizId],
        );
      } else {
        await tx.run(
          `INSERT INTO local_quizzes (id, lesson_id, course_id, title, description, quiz_version, pass_percent, xp_reward, position, time_limit_seconds)
           VALUES (?, ?, ?, ?, NULL, 1, ?, 0, 1, NULL)`,
          [quizId, lessonId, lesson.course_id, title, passPercent],
        );
      }
      for (const [questionIndex, question] of questions.entries()) {
        const questionId = `question-local-${nextId()}`;
        await tx.run(
          `INSERT INTO local_questions (id, quiz_id, type, prompt, payload_json, points, position)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [questionId, quizId, question.type, question.prompt, JSON.stringify(question.payload), question.points, questionIndex + 1],
        );
        for (const answer of question.answers) {
          await tx.run(
            `INSERT INTO local_private_answers (id, question_id, label, is_correct, match_key, position)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [`answer-local-${nextId()}`, questionId, answer.label, answer.isCorrect ? 1 : 0, answer.matchKey, answer.position],
          );
        }
        await tx.run(
          'INSERT INTO local_private_question_details (question_id, explanation) VALUES (?, ?)',
          [questionId, question.explanation],
        );
      }
      await tx.run("UPDATE local_lessons SET completion_rule = 'quiz_pass' WHERE id = ?", [lessonId]);
      await audit(tx, 'quiz.save', 'quiz', quizId, { lessonId, questions: questions.length });
      return { quizId, lessonId, passPercent, questions: questions.length };
    });
  }
  if (action === 'updateCategory') {
    const categoryId = stringField('categoryId');
    return database.transaction(async (tx) => {
      const existing = await tx.get<{
        id: string; slug: string; name: string; description: string; accent: string; artwork_key: string; position: number;
      }>('SELECT id, slug, name, description, accent, artwork_key, position FROM local_categories WHERE id = ?', [categoryId]);
      if (!existing) throw new RequestError(404, 'NOT_FOUND', 'Category not found.');
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : existing.name;
      const description = typeof body.description === 'string' ? body.description.slice(0, 1000) : existing.description;
      const accent = typeof body.accent === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.accent) ? body.accent : existing.accent;
      await tx.run(
        'UPDATE local_categories SET name = ?, description = ?, accent = ?, revision = revision + 1 WHERE id = ?',
        [name, description, accent, categoryId],
      );
      await audit(tx, 'category.update', 'category', categoryId);
      return { ...existing, name, description, accent, artworkKey: existing.artwork_key, categoryId };
    });
  }
  if (action === 'listStudents') {
    return database.read(async (db) => {
      const rows = await db.all<Record<string, any>>(
        `SELECT p.id, p.display_name, a.normalized_email, r.role,
                (SELECT COUNT(*) FROM local_enrollments e WHERE e.profile_id = p.id AND e.status = 'active') AS enrollments,
                (SELECT COUNT(*) FROM local_lesson_progress lp WHERE lp.profile_id = p.id AND lp.completed = 1) AS completed_lessons,
                (SELECT COUNT(*) FROM local_quiz_attempts qa WHERE qa.profile_id = p.id) AS quiz_attempts,
                (SELECT MAX(lp.updated_at) FROM local_lesson_progress lp WHERE lp.profile_id = p.id) AS last_activity
         FROM local_profiles p
         JOIN local_accounts a ON a.id = p.id
         JOIN local_roles r ON r.profile_id = p.id
         ORDER BY p.display_name COLLATE NOCASE
         LIMIT 200`,
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          displayName: row.display_name,
          email: row.normalized_email,
          role: row.role,
          enrollments: Number(row.enrollments ?? 0),
          completedLessons: Number(row.completed_lessons ?? 0),
          quizAttempts: Number(row.quiz_attempts ?? 0),
          lastActivityAt: row.last_activity ?? null,
        })),
      };
    });
  }
  if (action === 'createAnnouncement') {
    const title = stringField('title');
    if (title.length > 200) throw new RequestError(400, 'VALIDATION', 'Announcement title is too long.');
    const text = stringField('body');
    if (text.length > 4000) throw new RequestError(400, 'VALIDATION', 'Announcement body is too long.');
    return database.transaction(async (tx) => {
      const id = `announcement-local-${nextId()}`;
      const createdAt = new Date().toISOString();
      await tx.run(
        'INSERT INTO local_announcements (id, title, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
        [id, title, text, actorProfileId, createdAt],
      );
      const learners = await tx.all<{ profile_id: string }>(
        `SELECT r.profile_id FROM local_roles r WHERE r.role = 'student'`,
      );
      for (const learner of learners) {
        await tx.run(
          `INSERT OR IGNORE INTO local_notifications
             (id, profile_id, kind, title, body, screen_route, read_at, created_at)
           VALUES (?, ?, 'announcement', ?, ?, '/notifications', NULL, ?)`,
          [`local-notification:announcement:${id}:${learner.profile_id}`, learner.profile_id, title, text, createdAt],
        );
      }
      await audit(tx, 'announcement.create', 'announcement', id, { recipients: learners.length });
      return { id, title, body: text, createdAt, recipients: learners.length };
    });
  }
  if (action === 'listAnnouncements') {
    return database.read(async (db) => {
      const rows = await db.all<Record<string, any>>(
        'SELECT id, title, body, created_at FROM local_announcements ORDER BY created_at DESC LIMIT 50',
      );
      return {
        items: rows.map((row) => ({ id: row.id, title: row.title, body: row.body, createdAt: row.created_at })),
      };
    });
  }
  if (action === 'listAudit') {
    return database.read(async (db) => {
      const rows = await db.all<Record<string, any>>(
        `SELECT a.id, a.actor_profile_id, p.display_name AS actor_name, a.action, a.target_type, a.target_id, a.created_at
         FROM local_audit_log a LEFT JOIN local_profiles p ON p.id = a.actor_profile_id
         ORDER BY a.created_at DESC LIMIT 100`,
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          actorProfileId: row.actor_profile_id,
          actorName: row.actor_name ?? null,
          action: row.action,
          targetType: row.target_type,
          targetId: row.target_id,
          createdAt: row.created_at,
        })),
      };
    });
  }
  if (action === 'listVersions') {
    const courseId = stringField('courseId');
    return database.read(async (db) => {
      const rows = await db.all<Record<string, any>>(
        `SELECT id, version, created_by, created_at FROM local_course_versions
         WHERE course_id = ? ORDER BY version DESC LIMIT 50`, [courseId],
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          version: row.version,
          createdBy: row.created_by,
          createdAt: row.created_at,
        })),
      };
    });
  }
  if (action === 'restoreVersion') {
    const courseId = stringField('courseId');
    const versionId = stringField('versionId');
    return database.transaction(async (tx) => {
      const row = await tx.get<{ snapshot_json: string; version: number }>(
        'SELECT snapshot_json, version FROM local_course_versions WHERE id = ? AND course_id = ?',
        [versionId, courseId],
      );
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Version not found.');
      let snapshot: CourseSnapshot;
      try { snapshot = JSON.parse(row.snapshot_json) as CourseSnapshot; }
      catch { throw new RequestError(400, 'VALIDATION', 'Stored version snapshot is unreadable.'); }
      // Safe restore is non-destructive: existing rows are updated in place and missing
      // rows are re-inserted, but nothing is deleted, so learner progress cannot be lost.
      await tx.run(
        `UPDATE local_courses SET title = ?, subtitle = ?, description = ?, cover_key = ?, difficulty = ?,
           language = ?, estimated_minutes = ?, outcomes_json = ?, prerequisites_json = ?, skills_json = ?,
           target_audience = ?, instructor_name = ?, instructor_title = ?, revision = revision + 1
         WHERE id = ?`,
        [
          snapshot.course.title, snapshot.course.subtitle, snapshot.course.description, snapshot.course.coverKey,
          snapshot.course.difficulty, snapshot.course.language, snapshot.course.estimatedMinutes,
          snapshot.course.outcomesJson, snapshot.course.prerequisitesJson, snapshot.course.skillsJson,
          snapshot.course.targetAudience, snapshot.course.instructorName, snapshot.course.instructorTitle, courseId,
        ],
      );
      for (const module of snapshot.modules) {
        await tx.run(
          `INSERT INTO local_modules (id, course_id, name, description, position) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, position = excluded.position`,
          [module.id, courseId, module.name, module.description, module.position],
        );
      }
      for (const lesson of snapshot.lessons) {
        await tx.run(
          `INSERT INTO local_lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position, xp_reward)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, type = excluded.type,
             estimated_minutes = excluded.estimated_minutes, objective = excluded.objective,
             completion_rule = excluded.completion_rule, preview = excluded.preview,
             position = excluded.position, xp_reward = excluded.xp_reward`,
          [lesson.id, lesson.moduleId, lesson.title, lesson.type, lesson.estimatedMinutes, lesson.objective,
            lesson.completionRule, lesson.preview, lesson.position, lesson.xpReward],
        );
      }
      for (const block of snapshot.blocks) {
        await tx.run(
          `INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET type = excluded.type, position = excluded.position, payload_json = excluded.payload_json`,
          [block.id, block.lessonId, block.type, block.position, block.payloadJson],
        );
      }
      for (const quiz of snapshot.quizzes) {
        await tx.run(
          `INSERT INTO local_quizzes (id, lesson_id, course_id, title, description, quiz_version, pass_percent, xp_reward, position, time_limit_seconds)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, description = excluded.description,
             quiz_version = excluded.quiz_version, pass_percent = excluded.pass_percent,
             xp_reward = excluded.xp_reward, position = excluded.position, time_limit_seconds = excluded.time_limit_seconds`,
          [quiz.id, quiz.lessonId, courseId, quiz.title, quiz.description, quiz.quizVersion,
            quiz.passPercent, quiz.xpReward, quiz.position, quiz.timeLimitSeconds],
        );
      }
      for (const question of snapshot.questions) {
        await tx.run(
          `INSERT INTO local_questions (id, quiz_id, type, prompt, payload_json, points, position) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET type = excluded.type, prompt = excluded.prompt,
             payload_json = excluded.payload_json, points = excluded.points, position = excluded.position`,
          [question.id, question.quizId, question.type, question.prompt, question.payloadJson, question.points, question.position],
        );
      }
      for (const answer of snapshot.answers) {
        await tx.run(
          `INSERT INTO local_private_answers (id, question_id, label, is_correct, match_key, position) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET label = excluded.label, is_correct = excluded.is_correct,
             match_key = excluded.match_key, position = excluded.position`,
          [answer.id, answer.questionId, answer.label, answer.isCorrect, answer.matchKey, answer.position],
        );
      }
      for (const detail of snapshot.details) {
        await tx.run(
          'INSERT OR REPLACE INTO local_private_question_details (question_id, explanation) VALUES (?, ?)',
          [detail.questionId, detail.explanation],
        );
      }
      await audit(tx, 'course.version.restore', 'course', courseId, { version: row.version });
      const restored = await tx.get<StudioCourseRow>(`${STUDIO_COURSE_SELECT} WHERE c.id = ?`, [courseId]);
      return studioCourseDto(restored!);
    });
  }
  if (action === 'addMaterial') {
    const lessonId = stringField('lessonId');
    const title = stringField('title').slice(0, 200);
    const url = sanitizeMediaUri(stringField('url'));
    if (!url || !/^https?:\/\//i.test(url)) {
      throw new RequestError(400, 'VALIDATION', 'Material URL must be an http(s) link.');
    }
    const description = typeof body.description === 'string' ? body.description.slice(0, 500) : null;
    return database.transaction(async (tx) => {
      const lesson = await tx.get('SELECT 1 AS present FROM local_lessons WHERE id = ?', [lessonId]);
      if (!lesson) throw new RequestError(404, 'NOT_FOUND', 'Lesson not found.');
      const next = await tx.get<{ position: number }>(
        'SELECT COALESCE(MAX(position), 0) + 1 AS position FROM local_lesson_blocks WHERE lesson_id = ?', [lessonId],
      );
      const id = `block-local-${nextId()}`;
      const position = next?.position ?? 1;
      await tx.run(
        'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
        [id, lessonId, 'resource', position, JSON.stringify({ title, uri: url, description })],
      );
      await audit(tx, 'lesson.material.add', 'lesson', lessonId, { blockId: id });
      return { id, lessonId, title, url, description, position };
    });
  }
  if (action === 'listMaterials') {
    const lessonId = stringField('lessonId');
    return database.read(async (db) => {
      const rows = await db.all<{ id: string; payload_json: string; position: number }>(
        "SELECT id, payload_json, position FROM local_lesson_blocks WHERE lesson_id = ? AND type = 'resource' ORDER BY position",
        [lessonId],
      );
      const items = [];
      for (const row of rows) {
        try {
          const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
          if (typeof payload.title !== 'string' || typeof payload.uri !== 'string') continue;
          items.push({
            id: row.id,
            title: payload.title,
            url: payload.uri,
            description: typeof payload.description === 'string' ? payload.description : null,
            position: row.position,
          });
        } catch { /* skip unreadable legacy block */ }
      }
      return { items };
    });
  }
  if (action === 'deleteMaterial') {
    const lessonId = stringField('lessonId');
    const blockId = stringField('blockId');
    return database.transaction(async (tx) => {
      await tx.run(
        "DELETE FROM local_lesson_blocks WHERE id = ? AND lesson_id = ? AND type = 'resource'",
        [blockId, lessonId],
      );
      await audit(tx, 'lesson.material.remove', 'lesson', lessonId, { blockId });
      return { lessonId, blockId };
    });
  }
  throw new RequestError(400, 'VALIDATION', 'Unknown studio action.');
}

interface LearningPathRow extends Record<string, unknown> {
  id: string; slug: string; title: string; subtitle: string; description: string;
  level: string; estimated_minutes: number; published: number; position: number;
  purpose?: string; audience?: string; prerequisites_json?: string; skills_json?: string; next_steps?: string;
}

function pathStringList(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

interface PathCourseRow extends Record<string, unknown> {
  course_id: string; slug: string; title: string; subtitle: string; cover_key: string | null;
  difficulty: string; estimated_minutes: number; category_name: string; category_slug: string;
  position: number;
}

async function loadPathCourses(
  db: SqliteExecutor,
  pathId: string,
  profileId: string | null,
): Promise<{
  courses: {
    id: string; slug: string; title: string; subtitle: string; coverKey: string | null;
    difficulty: string; estimatedMinutes: number; category: { slug: string; name: string };
    completedLessons: number; totalLessons: number; percent: number; completed: boolean;
  }[];
}> {
  const rows = await db.all<PathCourseRow>(
    `SELECT lpc.course_id, lpc.position, c.slug, c.title, c.subtitle, c.cover_key, c.difficulty,
            c.estimated_minutes, cat.name AS category_name, cat.slug AS category_slug
     FROM local_learning_path_courses lpc
     JOIN local_courses c ON c.id = lpc.course_id AND c.published = 1
     JOIN local_categories cat ON cat.id = c.category_id
     WHERE lpc.path_id = ? ORDER BY lpc.position`, [pathId],
  );
  const courses = [];
  for (const row of rows) {
    const stats = await db.get<{ total: number; completed: number }>(
      `SELECT COUNT(l.id) AS total,
              COALESCE(SUM(CASE WHEN p.completed = 1 THEN 1 ELSE 0 END), 0) AS completed
       FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
       LEFT JOIN local_lesson_progress p ON p.lesson_id = l.id AND p.profile_id = ?
       WHERE m.course_id = ?`,
      [profileId ?? '', row.course_id],
    );
    const totalLessons = Number(stats?.total ?? 0);
    const completedLessons = Number(stats?.completed ?? 0);
    courses.push({
      id: row.course_id,
      slug: row.slug,
      title: row.title,
      subtitle: row.subtitle,
      coverKey: row.cover_key,
      difficulty: row.difficulty,
      estimatedMinutes: row.estimated_minutes,
      category: { slug: row.category_slug, name: row.category_name },
      completedLessons,
      totalLessons,
      percent: totalLessons === 0 ? 0 : Math.round((completedLessons * 100) / totalLessons),
      completed: totalLessons > 0 && completedLessons === totalLessons,
    });
  }
  return { courses };
}

function effectivePathStatus(
  storedStatus: string | null,
  courses: readonly { completed: boolean }[],
): 'active' | 'completed' | null {
  if (storedStatus === null) return null;
  if (courses.length > 0 && courses.every((course) => course.completed)) return 'completed';
  return 'active';
}

function learningPathSummary(row: LearningPathRow, courses: readonly { completed: boolean }[], enrolled: boolean) {
  const totalCourses = courses.length;
  const completedCourses = courses.filter((course) => course.completed).length;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    purpose: row.purpose ?? '',
    audience: row.audience ?? '',
    prerequisites: pathStringList(row.prerequisites_json),
    skills: pathStringList(row.skills_json),
    nextSteps: row.next_steps ?? '',
    level: row.level,
    estimatedMinutes: row.estimated_minutes,
    position: row.position,
    courseCount: totalCourses,
    completedCourses,
    enrolled,
    percent: totalCourses === 0 ? 0 : Math.round((completedCourses * 100) / totalCourses),
  };
}

async function listLearningPaths(database: LocalAuthorityDatabase) {
  return database.read(async (db) => {
    const rows = await db.all<LearningPathRow>(
      `SELECT id, slug, title, subtitle, description, level, estimated_minutes, published, position, purpose, audience, prerequisites_json, skills_json, next_steps
       FROM local_learning_paths WHERE published = 1 ORDER BY position, title`,
    );
    const items = [];
    for (const row of rows) {
      const { courses } = await loadPathCourses(db, row.id, null);
      items.push(learningPathSummary(row, courses, false));
    }
    return { items };
  });
}

async function learningPathDetail(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  slugOrId: string,
) {
  return database.read(async (db) => {
    const principal = token ? await auth.resolveSessionWithin(db, token) : null;
    const row = await db.get<LearningPathRow>(
      `SELECT id, slug, title, subtitle, description, level, estimated_minutes, published, position, purpose, audience, prerequisites_json, skills_json, next_steps
       FROM local_learning_paths WHERE published = 1 AND (slug = ? OR id = ?)`, [slugOrId, slugOrId],
    );
    if (!row) throw new RequestError(404, 'NOT_FOUND', 'The learning path was not found.');
    const enrolledRow = principal
      ? await db.get<{ status: string }>(
        'SELECT status FROM local_learning_path_enrollments WHERE profile_id = ? AND path_id = ?',
        [principal.profile.id, row.id],
      )
      : null;
    const { courses } = await loadPathCourses(db, row.id, principal?.profile.id ?? null);
    return {
      ...learningPathSummary(row, courses, Boolean(enrolledRow)),
      enrollmentStatus: effectivePathStatus(enrolledRow?.status ?? null, courses),
      courses,
    };
  });
}

async function enrollLearningPath(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  pathId: string,
) {
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(pathId)) throw new RequestError(400, 'VALIDATION', 'Path id is invalid.');
  return database.transaction(async (tx) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
    const path = await tx.get('SELECT 1 AS present FROM local_learning_paths WHERE id = ? AND published = 1', [pathId]);
    if (!path) throw new RequestError(404, 'NOT_FOUND', 'The learning path was not found.');
    const now = new Date().toISOString();
    const inserted = await tx.run(
      `INSERT OR IGNORE INTO local_learning_path_enrollments (profile_id, path_id, status, enrolled_at, completed_at)
       VALUES (?, ?, 'active', ?, NULL)`,
      [principal.profile.id, pathId, now],
    );
    return { pathId, enrolled: true, created: inserted.changes > 0 };
  });
}

async function myLearningPaths(database: LocalAuthorityDatabase, auth: LocalAuthService, token: string | null) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const rows = await db.all<LearningPathRow & { enrollment_status: string; enrolled_at: string }>(
      `SELECT lp.id, lp.slug, lp.title, lp.subtitle, lp.description, lp.level, lp.estimated_minutes,
              lp.published, lp.position, lp.purpose, lp.audience, lp.prerequisites_json, lp.skills_json, lp.next_steps,
              e.status AS enrollment_status, e.enrolled_at
       FROM local_learning_path_enrollments e
       JOIN local_learning_paths lp ON lp.id = e.path_id AND lp.published = 1
       WHERE e.profile_id = ? ORDER BY e.enrolled_at DESC`,
      [principal.profile.id],
    );
    const items = [];
    for (const row of rows) {
      const { courses } = await loadPathCourses(db, row.id, principal.profile.id);
      items.push({
        ...learningPathSummary(row, courses, true),
        enrollmentStatus: effectivePathStatus(row.enrollment_status, courses) ?? 'active',
        enrolledAt: row.enrolled_at,
      });
    }
    return { items };
  });
}

interface MiniProjectRow extends Record<string, unknown> {
  id: string; course_id: string; slug: string; title: string; description: string; level: string;
  estimated_minutes: number; goals_json: string; requirements_json: string; steps_json: string;
  starter_code: string; starter_language: string; hints_json: string; expected_output: string;
  solution_code: string; solution_language: string; checklist_json: string; published: number;
  position: number; revision: number;
  checklist_state_json?: string | null; progress_completed?: number | null; progress_updated_at?: string | null;
}

function jsonList(raw: unknown): unknown[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function miniProjectDto(row: MiniProjectRow, includeSolution: boolean) {
  const checklist = jsonList(row.checklist_json).filter((item): item is string => typeof item === 'string');
  const checked = jsonList(row.checklist_state_json ?? '[]')
    .filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < checklist.length);
  const steps = jsonList(row.steps_json)
    .filter((item): item is Record<string, unknown> => isRecordValue(item))
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title : '',
      description: typeof item.description === 'string' ? item.description : '',
    }));
  return {
    id: row.id,
    courseId: row.course_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    level: row.level,
    estimatedMinutes: row.estimated_minutes,
    goals: jsonList(row.goals_json).filter((item): item is string => typeof item === 'string'),
    requirements: jsonList(row.requirements_json).filter((item): item is string => typeof item === 'string'),
    steps,
    starterCode: row.starter_code,
    starterLanguage: row.starter_language,
    hints: jsonList(row.hints_json).filter((item): item is string => typeof item === 'string'),
    expectedOutput: row.expected_output,
    checklist,
    ...(includeSolution ? {
      solutionCode: row.solution_code,
      solutionLanguage: row.solution_language,
    } : {}),
    progress: {
      checkedIndexes: [...new Set(checked)].sort((a, b) => a - b),
      completed: row.progress_completed === 1,
      updatedAt: row.progress_updated_at ?? null,
    },
  };
}

async function listCourseProjects(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  courseSlug: string,
) {
  return database.read(async (db) => {
    const principal = token ? await auth.resolveSessionWithin(db, token) : null;
    const rows = await db.all<MiniProjectRow>(
      `SELECT p.id, p.course_id, p.slug, p.title, p.description, p.level, p.estimated_minutes,
              p.goals_json, p.requirements_json, p.steps_json, p.starter_code, p.starter_language,
              p.hints_json, p.expected_output, p.solution_code, p.solution_language, p.checklist_json,
              p.published, p.position, p.revision,
              pr.checklist_state_json, pr.completed AS progress_completed, pr.updated_at AS progress_updated_at
       FROM local_mini_projects p
       JOIN local_courses c ON c.id = p.course_id AND c.published = 1
       LEFT JOIN local_mini_project_progress pr ON pr.project_id = p.id AND pr.profile_id = ?
       WHERE (c.slug = ? OR c.id = ?) AND p.published = 1 ORDER BY p.position, p.title`,
      [principal?.profile.id ?? '', courseSlug, courseSlug],
    );
    return { items: rows.map((row) => miniProjectDto(row, false)) };
  });
}

async function projectDetail(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  projectSlug: string,
) {
  return database.read(async (db) => {
    const principal = token ? await auth.resolveSessionWithin(db, token) : null;
    const row = await db.get<MiniProjectRow>(
      `SELECT p.id, p.course_id, p.slug, p.title, p.description, p.level, p.estimated_minutes,
              p.goals_json, p.requirements_json, p.steps_json, p.starter_code, p.starter_language,
              p.hints_json, p.expected_output, p.solution_code, p.solution_language, p.checklist_json,
              p.published, p.position, p.revision,
              pr.checklist_state_json, pr.completed AS progress_completed, pr.updated_at AS progress_updated_at
       FROM local_mini_projects p
       JOIN local_courses c ON c.id = p.course_id AND c.published = 1
       LEFT JOIN local_mini_project_progress pr ON pr.project_id = p.id AND pr.profile_id = ?
       WHERE p.slug = ? AND p.published = 1`,
      [principal?.profile.id ?? '', projectSlug],
    );
    if (!row) throw new RequestError(404, 'NOT_FOUND', 'The mini project was not found.');
    return miniProjectDto(row, true);
  });
}

async function saveProjectProgress(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  projectId: string,
  body: Record<string, unknown>,
) {
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(projectId)) throw new RequestError(400, 'VALIDATION', 'Project id is invalid.');
  const rawChecked = body.checkedIndexes;
  if (!Array.isArray(rawChecked) || rawChecked.length > 50 ||
      rawChecked.some((value) => typeof value !== 'number' || !Number.isInteger(value) || value < 0)) {
    throw new RequestError(400, 'VALIDATION', 'Checklist state is invalid.');
  }
  return database.transaction(async (tx) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
    const project = await tx.get<{ checklist_json: string; course_id: string }>(
      'SELECT checklist_json, course_id FROM local_mini_projects WHERE id = ? AND published = 1', [projectId],
    );
    if (!project) throw new RequestError(404, 'NOT_FOUND', 'The mini project was not found.');
    const checklistLength = jsonList(project.checklist_json).length;
    const checked = [...new Set(rawChecked as number[])].filter((index) => index < checklistLength).sort((a, b) => a - b);
    const requestedComplete = body.completed === true;
    if (requestedComplete && checked.length !== checklistLength) {
      throw new RequestError(400, 'VALIDATION', 'All checklist items must be checked before marking complete.');
    }
    const now = new Date().toISOString();
    await tx.run(
      `INSERT INTO local_mini_project_progress
         (profile_id, project_id, checklist_state_json, completed, completed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (profile_id, project_id) DO UPDATE SET
         checklist_state_json = excluded.checklist_state_json,
         completed = excluded.completed,
         completed_at = CASE WHEN excluded.completed = 1 THEN COALESCE(local_mini_project_progress.completed_at, excluded.completed_at) ELSE NULL END,
         updated_at = excluded.updated_at`,
      [
        principal.profile.id, projectId, JSON.stringify(checked),
        requestedComplete ? 1 : 0, requestedComplete ? now : null, now,
      ],
    );
    if (requestedComplete) await syncCourseCompletion(tx, principal.profile.id, project.course_id, now);
    return { projectId, checkedIndexes: checked, completed: requestedComplete, updatedAt: now };
  });
}

async function myProjects(database: LocalAuthorityDatabase, auth: LocalAuthService, token: string | null) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const rows = await db.all<MiniProjectRow>(
      `SELECT p.id, p.course_id, p.slug, p.title, p.description, p.level, p.estimated_minutes,
              p.goals_json, p.requirements_json, p.steps_json, p.starter_code, p.starter_language,
              p.hints_json, p.expected_output, p.solution_code, p.solution_language, p.checklist_json,
              p.published, p.position, p.revision,
              pr.checklist_state_json, pr.completed AS progress_completed, pr.updated_at AS progress_updated_at
       FROM local_mini_project_progress pr
       JOIN local_mini_projects p ON p.id = pr.project_id AND p.published = 1
       JOIN local_courses c ON c.id = p.course_id AND c.published = 1
       WHERE pr.profile_id = ? ORDER BY pr.updated_at DESC LIMIT 100`,
      [principal.profile.id],
    );
    return { items: rows.map((row) => miniProjectDto(row, false)) };
  });
}

async function myQuizHistory(database: LocalAuthorityDatabase, auth: LocalAuthService, token: string | null) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const rows = await db.all<{
      operation_id: string; quiz_id: string; quiz_version: number; result_json: string; submitted_at: string;
      title: string; lesson_id: string; course_id: string; course_title: string;
    }>(
      `SELECT a.operation_id, a.quiz_id, a.quiz_version, a.result_json, a.submitted_at,
              q.title, q.lesson_id, q.course_id, c.title AS course_title
       FROM local_quiz_attempts a
       JOIN local_quizzes q ON q.id = a.quiz_id
       JOIN local_courses c ON c.id = q.course_id
       WHERE a.profile_id = ? AND a.mode = 'graded'
       ORDER BY a.submitted_at DESC LIMIT 100`,
      [principal.profile.id],
    );
    const items = [];
    for (const row of rows) {
      let percent = 0;
      let passed = false;
      try {
        const parsed = JSON.parse(row.result_json) as Record<string, unknown>;
        if (typeof parsed.percent === 'number') percent = parsed.percent;
        if (typeof parsed.passed === 'boolean') passed = parsed.passed;
      } catch {
        continue;
      }
      items.push({
        attemptId: row.operation_id,
        quizId: row.quiz_id,
        quizVersion: row.quiz_version,
        quizTitle: row.title,
        courseId: row.course_id,
        courseTitle: row.course_title,
        lessonId: row.lesson_id,
        percent,
        passed,
        submittedAt: row.submitted_at,
      });
    }
    return { items };
  });
}

const CONTENT_REPORT_CATEGORIES = ['wrong_info', 'typo', 'video', 'code', 'quiz', 'media', 'other'] as const;
const CONTENT_REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'] as const;

async function createContentReport(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  body: Record<string, unknown>,
) {
  const category = body.category;
  if (typeof category !== 'string' || !(CONTENT_REPORT_CATEGORIES as readonly string[]).includes(category)) {
    throw new RequestError(400, 'VALIDATION', 'Report category is invalid.');
  }
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 5 || message.length > 2000) {
    throw new RequestError(400, 'VALIDATION', 'Report message must be 5 to 2000 characters.');
  }
  const optionalId = (value: unknown): string | null => (
    typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,150}$/.test(value) ? value : null
  );
  return database.transaction(async (tx) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
    const hourly = await tx.get<{ total: number }>(
      `SELECT COUNT(*) AS total FROM local_content_reports
       WHERE profile_id = ? AND created_at > ?`,
      [principal.profile.id, new Date(Date.now() - 60 * 60 * 1000).toISOString()],
    );
    if (Number(hourly?.total ?? 0) >= 10) {
      throw new RequestError(429, 'RATE_LIMIT', 'Too many reports. Try again later.');
    }
    const now = new Date().toISOString();
    const id = `report-local-${nextId()}`;
    await tx.run(
      `INSERT INTO local_content_reports
         (id, profile_id, course_id, lesson_id, quiz_id, block_id, category, message, status, resolution_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?)`,
      [
        id, principal.profile.id,
        optionalId(body.courseId), optionalId(body.lessonId), optionalId(body.quizId), optionalId(body.blockId),
        category, message, now, now,
      ],
    );
    return { id, status: 'open', createdAt: now };
  });
}

async function courseProgress(database: LocalAuthorityDatabase, auth: LocalAuthService, token: string | null, courseId: string) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const enrollment = await db.get(
      "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
      [principal.profile.id, courseId],
    );
    if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'An active or completed course enrollment is required.');
    const course = await db.get('SELECT id FROM local_courses WHERE id = ? AND published = 1', [courseId]);
    if (!course) throw new RequestError(404, 'NOT_FOUND', 'The course was not found.');
    const rows = await db.all<ProgressRow>(
      `SELECT p.lesson_id, p.completed_percent, p.completed, p.revision, p.started_at, p.completed_at, p.updated_at
       FROM local_lesson_progress p
       JOIN local_lessons l ON l.id = p.lesson_id
       JOIN local_modules m ON m.id = l.module_id
       WHERE p.profile_id = ? AND p.course_id = ?
       ORDER BY m.position, l.position`, [principal.profile.id, courseId],
    );
    return { courseId, items: rows.map((row) => ({
      lessonId: row.lesson_id,
      completedPercent: row.completed_percent,
      completed: Boolean(row.completed),
      revision: row.revision,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      updatedAt: row.updated_at,
    })) };
  });
}

/** Enrollment-completion evidence: lessons, module quizzes, projects and the course final. */
async function courseCompletionSummary(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  courseId: string,
) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const enrollment = await db.get<{ status: string; completed_at: string | null }>(
      "SELECT status, completed_at FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
      [principal.profile.id, courseId],
    );
    if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'An active or completed course enrollment is required.');
    const course = await db.get<{
      id: string; title: string; slug: string; category_id: string; requires_projects: number;
      min_quiz_percent: number; requires_final: number;
    } & Record<string, unknown>>(
      `SELECT id, title, slug, category_id, requires_projects, min_quiz_percent, requires_final
       FROM local_courses WHERE id = ? AND published = 1`, [courseId],
    );
    if (!course) throw new RequestError(404, 'NOT_FOUND', 'The course was not found.');

    const lessons = await db.get<{ total: number; completed: number }>(
      `SELECT (SELECT COUNT(*) FROM local_lessons l JOIN local_modules m ON m.id = l.module_id WHERE m.course_id = ?) AS total,
              (SELECT COUNT(DISTINCT p.lesson_id) FROM local_lesson_progress p
                 JOIN local_lessons l ON l.id = p.lesson_id JOIN local_modules m ON m.id = l.module_id
               WHERE m.course_id = ? AND p.profile_id = ? AND p.completed = 1) AS completed`,
      [courseId, courseId, principal.profile.id],
    );
    const quizzes = await db.all<{ id: string; title: string }>(
      'SELECT id, title FROM local_quizzes WHERE course_id = ? ORDER BY position', [courseId],
    );
    const minQuizPercent = Number(course.min_quiz_percent ?? 0);
    const quizResults: { id: string; title: string; percent: number | null; passed: boolean }[] = [];
    for (const quiz of quizzes) {
      const latest = await db.get<{ percent: number | null }>(
        `SELECT CAST(json_extract(result_json, '$.percent') AS INTEGER) AS percent
         FROM local_quiz_attempts WHERE profile_id = ? AND quiz_id = ? AND mode = 'graded'
         ORDER BY submitted_at DESC LIMIT 1`, [principal.profile.id, quiz.id],
      );
      const percent = latest?.percent ?? null;
      quizResults.push({ id: quiz.id, title: quiz.title, percent, passed: percent !== null && percent >= minQuizPercent });
    }
    const projects = await db.get<{ total: number; completed: number }>(
      `SELECT (SELECT COUNT(*) FROM local_mini_projects p WHERE p.course_id = ? AND p.published = 1) AS total,
              (SELECT COUNT(*) FROM local_mini_project_progress pr JOIN local_mini_projects p2 ON p2.id = pr.project_id
                WHERE p2.course_id = ? AND p2.published = 1 AND pr.profile_id = ? AND pr.completed = 1) AS completed`,
      [courseId, courseId, principal.profile.id],
    );
    const final = await db.get<{ id: string; title: string; pass_percent: number }>(
      'SELECT id, title, pass_percent FROM local_course_finals WHERE course_id = ? AND published = 1', [courseId],
    );
    let finalPercent: number | null = null;
    let finalPassed = false;
    if (final) {
      const attempts = await db.all<{ percent: number; passed: number }>(
        `SELECT CAST(json_extract(result_json, '$.percent') AS INTEGER) AS percent,
                CAST(json_extract(result_json, '$.passed') AS INTEGER) AS passed
         FROM local_final_attempts WHERE profile_id = ? AND final_id = ? ORDER BY submitted_at DESC`,
        [principal.profile.id, final.id],
      );
      finalPercent = attempts[0]?.percent ?? null;
      finalPassed = attempts.some((attempt) => attempt.passed === 1);
    }
    const nextCourse = await db.get<{ id: string; slug: string; title: string }>(
      `SELECT id, slug, title FROM local_courses
       WHERE published = 1 AND id <> ? AND category_id = ? ORDER BY title LIMIT 1`, [courseId, course.category_id],
    ) ?? await db.get<{ id: string; slug: string; title: string }>(
      'SELECT id, slug, title FROM local_courses WHERE published = 1 AND id <> ? ORDER BY title LIMIT 1', [courseId],
    );

    const lessonsTotal = Number(lessons?.total ?? 0);
    const lessonsCompleted = Number(lessons?.completed ?? 0);
    const requirements = [
      {
        key: 'lessons',
        label: 'Zorunlu dersler',
        done: lessonsTotal > 0 && lessonsCompleted >= lessonsTotal,
        detail: `${lessonsCompleted}/${lessonsTotal} ders tamamlandı`,
      },
      ...quizResults.map((quiz) => ({
        key: `quiz:${quiz.id}`,
        label: `Modül sınavı: ${quiz.title}`,
        done: quiz.passed,
        detail: quiz.percent === null
          ? 'Henüz deneme yok'
          : `Son sonuç %${quiz.percent}` + (minQuizPercent > 0 ? ` (en az %${minQuizPercent})` : ''),
      })),
      ...(course.requires_projects === 1 ? [{
        key: 'projects',
        label: 'Mini projeler',
        done: Number(projects?.total ?? 0) > 0 && Number(projects?.completed ?? 0) >= Number(projects?.total ?? 0),
        detail: `${Number(projects?.completed ?? 0)}/${Number(projects?.total ?? 0)} proje tamamlandı`,
      }] : []),
      ...(course.requires_final === 1 ? [{
        key: 'final',
        label: final ? `Final değerlendirmesi: ${final.title}` : 'Final değerlendirmesi',
        done: finalPassed,
        detail: !final
          ? 'Yayınlanmış final yok'
          : finalPercent === null
            ? 'Henüz deneme yok'
            : `Son sonuç %${finalPercent} (en az %${final.pass_percent})`,
      }] : []),
    ];
    const completed = enrollment.status === 'completed';
    return {
      courseId,
      courseTitle: course.title,
      courseSlug: course.slug,
      completed,
      completedAt: enrollment.completed_at,
      percent: completed ? 100 : (lessonsTotal > 0 ? Math.round((lessonsCompleted * 100) / lessonsTotal) : 0),
      lessonsCompleted,
      lessonsTotal,
      quizzes: quizResults,
      quizzesPassed: quizResults.filter((quiz) => quiz.passed).length,
      quizzesTotal: quizResults.length,
      projectsCompleted: Number(projects?.completed ?? 0),
      projectsTotal: Number(projects?.total ?? 0),
      final: final
        ? { id: final.id, title: final.title, passPercent: final.pass_percent, percent: finalPercent, passed: finalPassed }
        : null,
      finalRequired: course.requires_final === 1,
      requirements,
      nextCourse: nextCourse ? { id: nextCourse.id, slug: nextCourse.slug, title: nextCourse.title } : null,
    };
  });
}

async function localQuizDefinition(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  quizId: string,
) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    const loaded = await readLocalQuizDefinition(db, quizId);
    if (!loaded) throw new RequestError(404, 'NOT_FOUND', 'The quiz was not found.');
    const enrollment = await db.get(
      "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
      [principal.profile.id, loaded.courseId],
    );
    if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'A course enrollment is required.');
    return loaded.detail;
  });
}

async function localQuizReceipt(
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  token: string | null,
  attemptId: string,
) {
  return database.read(async (db) => {
    const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
    return readLocalQuizAttemptReceipt(db, principal.profile.id, attemptId);
  });
}

export { RequestError, requireSession, courseDto, listCourses, courseDetail, coursePreview, myEnrollments, protectedLesson, courseProgress, courseCompletionSummary, localQuizDefinition, localQuizReceipt, profileDto, preferencesDto, handleAdminStudioAction, listLearningPaths, learningPathDetail, enrollLearningPath, myLearningPaths, myQuizHistory, createContentReport, listCourseProjects, projectDetail, saveProjectProgress, myProjects };
