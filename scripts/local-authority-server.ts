import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { AppError } from '../src/contracts/errors';
import type { QuizAnswerPayload } from '../src/contracts/models';
import { LessonBlockManifestSchema } from '../content/catalog.schema';
import {
  readLocalQuizAttemptReceipt,
  readLocalQuizDefinition,
  submitLocalQuizAttempt,
} from '../src/features/assessment/server/localQuizAuthority';
import {
  listLocalFinalAttempts,
  readLocalCourseFinal,
  readLocalFinalAttemptReceipt,
  readLocalFinalDefinition,
  submitLocalFinalAttempt,
} from '../src/features/assessment/server/localFinalAuthority';
import {
  RequestError,
  enrollLearningPath,
  handleAdminStudioAction,
  learningPathDetail,
  listLearningPaths,
  listLocalNotifications,
  markAllLocalNotificationsRead,
  markLocalNotificationRead,
  myLearningPaths,
  myQuizHistory,
  createContentReport,
  listCourseProjects,
  projectDetail,
  saveProjectProgress,
  myProjects,
  courseCompletionSummary,
  courseDetail,
  coursePreview,
  setAuthorityIdFactory,
} from '../src/features/local-authority/authorityCore';
import { openLocalAuthority, type LocalAuthorityDatabase } from '../src/storage/authority/database';
import { LocalAuthService } from '../src/storage/authority/localAuthService';
import { LocalProfilePreferencesRepository, type LocalProfilePreferences } from '../src/storage/authority/profilePreferencesRepository';
import { NodePasswordCrypto } from '../src/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '../src/storage/sqlite/driver';

const LOOPBACK_HOST = '127.0.0.1';
const MAX_URL_LENGTH = 2048;
const MAX_REQUESTS = 64;
const MAX_JSON_BYTES = 16 * 1024;
const MAX_AUTH_KDF_IN_FLIGHT = 2;
const SESSION_COOKIE = 'beun_local_session';

export interface LocalAuthorityServerOptions {
  readonly databasePath: string;
  readonly port?: number;
  readonly allowedOrigins: readonly string[];
}

export interface LocalAuthorityServer extends Server {
  closeAsync(): Promise<void>;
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



function isLoopback(address: string | undefined): boolean {
  if (!address) return false;
  const normalized = address.startsWith('::ffff:') ? address.slice(7) : address;
  return normalized === '127.0.0.1' || normalized === '::1' || (isIP(normalized) === 4 && normalized.startsWith('127.'));
}

function send(response: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  const encoded = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(encoded),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    ...headers,
  });
  response.end(encoded);
}

function sendEmpty(response: ServerResponse, status: number, headers: Record<string, string | string[]> = {}): void {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  response.end();
}

function statusForError(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof RequestError) return { status: error.status, code: error.code, message: error.message };
  if (error instanceof AppError) {
    const status = error.code === 'AUTH_REQUIRED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : error.code === 'RATE_LIMIT' ? 429 : error.code === 'VALIDATION' ? 400 : 500;
    return { status, code: error.code, message: status < 500 ? error.safeMessage : 'Request failed' };
  }
  const message = error instanceof Error ? error.message : '';
  if (/already used for a different request|revision conflict|quiz version conflict/i.test(message)) return { status: 409, code: 'CONFLICT', message: 'The operation conflicts with current data.' };
  if (/active course enrollment is required|active enrollment required/i.test(message)) return { status: 403, code: 'FORBIDDEN', message: 'An active or completed course enrollment is required.' };
  if (/does not exist|not found/i.test(message)) return { status: 404, code: 'NOT_FOUND', message: 'The requested item was not found.' };
  if (/required|must be|progress must|completed lesson progress/i.test(message)) return { status: 400, code: 'VALIDATION', message: 'The request data is invalid.' };
  return { status: 500, code: 'INTERNAL', message: 'Request failed' };
}

function sendError(response: ServerResponse, error: unknown): void {
  const mapped = statusForError(error);
  send(response, mapped.status, { error: { code: mapped.code, message: mapped.message } });
}

function rejectRequest(request: IncomingMessage, response: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  request.resume();
  send(response, status, body, headers);
}

function readSessionToken(request: IncomingMessage): string | null {
  const cookie = request.headers.cookie;
  if (!cookie || cookie.length > 4096) return null;
  const matches = cookie.split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (matches.length !== 1) return null;
  const token = matches[0]!.slice(SESSION_COOKIE.length + 1);
  return /^[A-Za-z0-9_-]{32,256}$/.test(token) ? token : null;
}

function setSessionCookie(token: string, expiresAtUnixSeconds: number, origin: string): string {
  const remaining = Math.max(0, expiresAtUnixSeconds - Math.floor(Date.now() / 1000));
  const expires = new Date(expiresAtUnixSeconds * 1000).toUTCString();
  const secure = origin.startsWith('https:') ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${remaining}; Expires=${expires}${secure}`;
}

const CLEAR_SESSION_COOKIE = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;

function sessionDto(principal: { session: unknown; profile: { id: string; displayName: string }; role: string }) {
  return { session: principal.session, profile: principal.profile, role: principal.role };
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = request.headers['content-type'];
  if (!contentType || !/^application\/json(?:\s*;|$)/i.test(contentType)) throw new RequestError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
  const contentLength = request.headers['content-length'];
  if (contentLength !== undefined) {
    if (!/^\d+$/.test(contentLength)) throw new RequestError(400, 'INVALID_CONTENT_LENGTH', 'Invalid request length.');
    if (Number(contentLength) > MAX_JSON_BYTES) throw new RequestError(413, 'BODY_TOO_LARGE', 'Request body exceeds the allowed size.');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of request) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += bytes.length;
      if (length > MAX_JSON_BYTES) throw new RequestError(413, 'BODY_TOO_LARGE', 'Request body exceeds the allowed size.');
      chunks.push(bytes);
    }
  } catch (error) {
    request.resume();
    throw error;
  }
  if (length === 0) throw new RequestError(400, 'INVALID_JSON', 'A JSON request body is required.');
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RequestError(400, 'INVALID_JSON', 'Request body is not valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError(400, 'INVALID_JSON', 'A JSON object is required.');
  return value as Record<string, unknown>;
}

function assertFields(body: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): void {
  const allowed = new Set([...required, ...optional]);
  if (required.some((field) => !(field in body)) || Object.keys(body).some((field) => !allowed.has(field))) {
    throw new RequestError(400, 'VALIDATION', 'Request fields do not match this endpoint.');
  }
}

function validOperationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(value);
}

function validRequestHash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function parseQuizAnswers(value: unknown): Record<string, QuizAnswerPayload> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return null;
  for (const [questionId, answer] of entries) {
    if (questionId.length === 0 || !answer || typeof answer !== 'object' || Array.isArray(answer)) return null;
  }
  return value as Record<string, QuizAnswerPayload>;
}

function validateCsrf(request: IncomingMessage): void {
  if (request.headers['sec-fetch-site'] !== 'same-origin') {
    throw new RequestError(403, 'CSRF_REJECTED', 'Same-origin request metadata is required.');
  }
}

function requireSession(principal: Awaited<ReturnType<LocalAuthService['resolveSessionWithin']>>) {
  if (!principal) throw new RequestError(401, 'AUTH_REQUIRED', 'Sign in is required.');
  return principal;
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

/** Starts a read-only HTTP projection on IPv4 loopback. Requests cannot choose a file, SQL, or mutation. */
export async function startLocalAuthorityServer(options: LocalAuthorityServerOptions): Promise<LocalAuthorityServer> {
  if (!options.databasePath || !Array.isArray(options.allowedOrigins)) throw new Error('Database path and explicit origin allowlist are required');
  const allowedOrigins = new Set(options.allowedOrigins);
  for (const origin of allowedOrigins) {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || !['localhost', '127.0.0.1'].includes(parsed.hostname) || parsed.origin !== origin) {
      throw new Error('Origin allowlist entries must be exact loopback origins');
    }
  }
  // Shared handlers generate ids through this factory; the loopback server owns it here.
  setAuthorityIdFactory(() => randomUUID());
  const database = await openLocalAuthority(options.databasePath, { openDriver: NodeSqliteDriver.open });
  const adminEmail = process.env.BEUN_LOCAL_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.BEUN_LOCAL_ADMIN_PASSWORD;
  const auth = new LocalAuthService({
    authority: database,
    crypto: new NodePasswordCrypto(),
    developmentAdminBootstrapEnabled: Boolean(adminEmail && adminPassword),
  });
  if (adminEmail && adminPassword) {
    try {
      await auth.bootstrapDevelopmentAdmin({
        email: adminEmail,
        password: adminPassword,
        displayName: process.env.BEUN_LOCAL_ADMIN_DISPLAY_NAME?.trim() || 'BEÜN Yönetici',
      });
    } catch { /* Admin already exists or the bootstrap input is invalid; normal auth stays available. */ }
  }
  let inFlight = 0;
  let authInFlight = 0;
  let boundPort = -1;
  const server = createServer({ maxHeaderSize: 8192 }, (request, response) => {
    void handleRequest(request, response, database, auth, allowedOrigins, () => {
      inFlight += 1;
      if (inFlight > MAX_REQUESTS) { inFlight -= 1; return false; }
      return true;
    }, () => { inFlight -= 1; }, () => {
      if (authInFlight >= MAX_AUTH_KDF_IN_FLIGHT) return false;
      authInFlight += 1;
      return true;
    }, () => { authInFlight -= 1; }, boundPort);
  }) as LocalAuthorityServer;
  server.maxHeadersCount = 20;
  server.headersTimeout = 10_000;
  server.requestTimeout = 10_000;
  server.keepAliveTimeout = 2_000;

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port ?? 0, LOOPBACK_HOST, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Loopback server did not bind a TCP port');
    boundPort = address.port;
  } catch (error) {
    await database.close();
    throw error;
  }
  server.closeAsync = () => new Promise<void>((resolve, reject) => {
    if (!server.listening) { resolve(); return; }
    server.close((error?: Error) => error ? reject(error) : resolve());
  }).finally(() => database.close());
  return server;
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  database: LocalAuthorityDatabase,
  auth: LocalAuthService,
  allowedOrigins: ReadonlySet<string>,
  acquire: () => boolean,
  release: () => void,
  acquireAuth: () => boolean,
  releaseAuth: () => void,
  boundPort: number,
): Promise<void> {
  if (!acquire()) { rejectRequest(request, response, 503, { error: { code: 'BUSY', message: 'Server busy' } }); return; }
  try {
    const address = request.socket.remoteAddress;
    if (!isLoopback(address)) { rejectRequest(request, response, 403, { error: { code: 'FORBIDDEN', message: 'Loopback clients only' } }); return; }
    const host = request.headers.host;
    const hostMatch = host ? /^(localhost|127\.0\.0\.1):(\d{1,5})$/.exec(host) : null;
    if (!hostMatch || Number(hostMatch[2]) !== boundPort) {
      rejectRequest(request, response, 400, { error: { code: 'INVALID_HOST', message: 'Invalid Host header' } }); return;
    }
    const origin = request.headers.origin;
    if (!origin || !allowedOrigins.has(origin)) { rejectRequest(request, response, 403, { error: { code: 'ORIGIN_DENIED', message: 'Origin is not allowed' } }); return; }
    if (request.url === undefined || request.url.length > MAX_URL_LENGTH) {
      rejectRequest(request, response, 414, { error: { code: 'URI_TOO_LONG', message: 'Request URL is too long' } }); return;
    }
    if (!request.url.startsWith('/') || request.url.startsWith('//')) {
      rejectRequest(request, response, 400, { error: { code: 'INVALID_URL', message: 'Origin-form request target required' } }); return;
    }
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.search || url.hash) { rejectRequest(request, response, 400, { error: { code: 'INVALID_URL', message: 'Query and fragment are not accepted' } }); return; }
    const path = url.pathname;
    const publicDetail = /^\/api\/public\/courses\/([a-z0-9-]{1,100})$/.exec(path);
    const publicPreview = /^\/api\/public\/courses\/([a-z0-9-]{1,100})\/preview$/.exec(path);
    const learningPathsRoute = path === '/api/public/learning-paths';
    const learningPathRoute = /^\/api\/public\/learning-paths\/([a-z0-9-]{1,100})$/.exec(path);
    const learningPathEnrollRoute = /^\/api\/learning-paths\/([A-Za-z0-9_-]{1,150})\/enroll$/.exec(path);
    const myLearningPathsRoute = path === '/api/me/learning-paths';
    const courseProjectsRoute = /^\/api\/public\/courses\/([a-z0-9-]{1,100})\/projects$/.exec(path);
    const projectRoute = /^\/api\/public\/projects\/([a-z0-9-]{1,100})$/.exec(path);
    const projectProgressRoute = /^\/api\/projects\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    const myProjectsRoute = path === '/api/me/projects';
    const quizHistoryRoute = path === '/api/me/quiz-attempts';
    const contentReportsRoute = path === '/api/content-reports';
    const enrollmentRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/enroll$/.exec(path);
    const progressRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    const lessonProgressRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/lessons\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    const lessonRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/lessons\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    const quizRoute = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    const quizAttemptsRoute = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})\/attempts$/.exec(path);
    const practiceAttemptsRoute = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})\/practice-attempts$/.exec(path);
    const quizAttemptRoute = /^\/api\/quiz-attempts\/([A-Za-z0-9._:-]{8,128})$/.exec(path);
    const courseFinalRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/final$/.exec(path);
    const courseCompletionRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/completion$/.exec(path);
    const finalRoute = /^\/api\/finals\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    const finalAttemptsRoute = /^\/api\/finals\/([A-Za-z0-9_-]{1,150})\/attempts$/.exec(path);
    const finalAttemptRoute = /^\/api\/final-attempts\/([A-Za-z0-9._:-]{8,128})$/.exec(path);
    const myFinalAttemptsRoute = path === '/api/me/final-attempts';
    const bookmarksRoute = path === '/api/me/bookmarks';
    const bookmarkCourseRoute = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/bookmark$/.exec(path);
    const notificationsRoute = path === '/api/me/notifications';
    const notificationsReadAllRoute = path === '/api/me/notifications/read-all';
    const notificationReadRoute = /^\/api\/me\/notifications\/([A-Za-z0-9._:-]{1,150})\/read$/.exec(path);
    const preferencesRoute = path === '/api/me/preferences';
    const profileRoute = path === '/api/me/profile';
    const passwordRoute = path === '/api/me/password';
    const adminStudioRoute = path === '/api/admin/studio';
    const recoveryRequestRoute = path === '/api/auth/recovery/request';
    const recoveryCompleteRoute = path === '/api/auth/recovery/complete';
    const knownRoute = path === '/api/public/catalog' || path === '/api/me/enrollments' || Boolean(publicDetail) || Boolean(publicPreview) ||
      learningPathsRoute || Boolean(learningPathRoute) || Boolean(learningPathEnrollRoute) || myLearningPathsRoute ||
      quizHistoryRoute || contentReportsRoute || Boolean(courseProjectsRoute) || Boolean(projectRoute) || Boolean(projectProgressRoute) || myProjectsRoute ||
      path === '/api/auth/register' || path === '/api/auth/login' || path === '/api/auth/session' || path === '/api/auth/logout' ||
      recoveryRequestRoute || recoveryCompleteRoute ||
      Boolean(enrollmentRoute) || Boolean(progressRoute) || Boolean(lessonRoute) || Boolean(lessonProgressRoute) ||
      Boolean(quizRoute) || Boolean(quizAttemptsRoute) || Boolean(practiceAttemptsRoute) || Boolean(quizAttemptRoute) ||
      Boolean(courseCompletionRoute) || Boolean(courseFinalRoute) || Boolean(finalRoute) || Boolean(finalAttemptsRoute) || Boolean(finalAttemptRoute) || myFinalAttemptsRoute ||
      bookmarksRoute || Boolean(bookmarkCourseRoute) ||
      notificationsRoute || notificationsReadAllRoute || Boolean(notificationReadRoute) || preferencesRoute || profileRoute || passwordRoute || adminStudioRoute;
    if (!knownRoute) { rejectRequest(request, response, 404, { error: { code: 'NOT_FOUND', message: 'Route not found' } }); return; }
    if (profileRoute && request.method !== 'GET' && request.method !== 'PUT') {
      rejectRequest(request, response, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or PUT for this route.' } }, { Allow: 'GET, PUT' }); return;
    }
    if (preferencesRoute && request.method !== 'GET' && request.method !== 'PUT') {
      rejectRequest(request, response, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or PUT for this route.' } }, { Allow: 'GET, PUT' }); return;
    }
    const expectedMethod = path === '/api/auth/session' || path === '/api/public/catalog' || path === '/api/me/enrollments' || bookmarksRoute || notificationsRoute || publicDetail || publicPreview || progressRoute || lessonRoute || quizRoute || quizAttemptRoute ||
      Boolean(courseCompletionRoute) || Boolean(courseFinalRoute) || Boolean(finalRoute) || Boolean(finalAttemptRoute) || myFinalAttemptsRoute ||
      learningPathsRoute || Boolean(learningPathRoute) || myLearningPathsRoute || quizHistoryRoute || Boolean(courseProjectsRoute) || Boolean(projectRoute) || myProjectsRoute
      ? 'GET'
      : projectProgressRoute ? 'PUT' : bookmarkCourseRoute ? 'PUT' : lessonProgressRoute ? 'PUT' : notificationReadRoute ? 'PUT' : notificationsReadAllRoute ? 'PUT' : 'POST';
    if (!preferencesRoute && !profileRoute && request.method !== expectedMethod) {
      response.setHeader('Allow', expectedMethod);
      rejectRequest(request, response, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: `Use ${expectedMethod} for this route.` } }, { Allow: expectedMethod }); return;
    }
    if (request.method === 'GET') {
      if (Number(request.headers['content-length'] ?? 0) > 0 || request.headers['transfer-encoding']) {
        throw new RequestError(400, 'UNEXPECTED_BODY', 'Request bodies are not accepted.');
      }
    } else {
      validateCsrf(request);
    }

    if (path === '/api/public/catalog') {
      const courses = await listCourses(database);
      send(response, 200, { data: courses.map(courseDto) });
      return;
    }
    if (publicPreview) {
      const preview = await coursePreview(database, publicPreview[1]!);
      if (!preview) { send(response, 404, { error: { code: 'NOT_FOUND', message: 'Course not found' } }); return; }
      send(response, 200, { data: preview });
      return;
    }
    if (learningPathsRoute) {
      send(response, 200, { data: await listLearningPaths(database) });
      return;
    }
    if (learningPathRoute) {
      send(response, 200, { data: await learningPathDetail(database, auth, readSessionToken(request), learningPathRoute[1]!) });
      return;
    }
    if (myLearningPathsRoute) {
      send(response, 200, { data: await myLearningPaths(database, auth, readSessionToken(request)) });
      return;
    }
    if (quizHistoryRoute) {
      send(response, 200, { data: await myQuizHistory(database, auth, readSessionToken(request)) });
      return;
    }
    if (contentReportsRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['category', 'message'], ['courseId', 'lessonId', 'quizId', 'blockId']);
      send(response, 201, { data: await createContentReport(database, auth, readSessionToken(request), body) });
      return;
    }
    if (courseProjectsRoute) {
      send(response, 200, { data: await listCourseProjects(database, auth, readSessionToken(request), courseProjectsRoute[1]!) });
      return;
    }
    if (projectRoute) {
      send(response, 200, { data: await projectDetail(database, auth, readSessionToken(request), projectRoute[1]!) });
      return;
    }
    if (myProjectsRoute) {
      send(response, 200, { data: await myProjects(database, auth, readSessionToken(request)) });
      return;
    }
    if (projectProgressRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['checkedIndexes'], ['completed']);
      send(response, 200, { data: await saveProjectProgress(database, auth, readSessionToken(request), projectProgressRoute[1]!, body) });
      return;
    }
    if (learningPathEnrollRoute) {
      const body = await readJsonBody(request);
      assertFields(body, [], ['operationId']);
      const token = readSessionToken(request);
      send(response, 200, { data: await enrollLearningPath(database, auth, token, learningPathEnrollRoute[1]!) });
      return;
    }
    if (path === '/api/me/enrollments') {
      send(response, 200, { data: await myEnrollments(database, auth, readSessionToken(request)) });
      return;
    }
    if (bookmarksRoute) {
      const token = readSessionToken(request);
      const items = await database.read(async (db) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
        const rows = await db.all<{ id: string; profile_id: string; course_id: string; created_at: string }>(
          `SELECT id, profile_id, course_id, created_at FROM local_course_bookmarks
           WHERE profile_id = ? ORDER BY created_at DESC, course_id`, [principal.profile.id],
        );
        return rows.map((row) => ({
          id: row.id,
          profileId: row.profile_id,
          itemType: 'course' as const,
          itemId: row.course_id,
          bookmarked: true,
          revision: 1,
          updatedAt: row.created_at,
        }));
      });
      send(response, 200, { data: { items } });
      return;
    }
    if (notificationsRoute) {
      const data = await listLocalNotifications(database, auth, readSessionToken(request));
      send(response, 200, { data });
      return;
    }
    if (notificationsReadAllRoute) {
      const data = await markAllLocalNotificationsRead(database, auth, readSessionToken(request));
      send(response, 200, { data });
      return;
    }
    if (notificationReadRoute) {
      const data = await markLocalNotificationRead(database, auth, readSessionToken(request), notificationReadRoute[1]!);
      send(response, 200, { data });
      return;
    }
    if (publicDetail) {
      const course = await courseDetail(database, publicDetail[1]!);
      if (!course) { send(response, 404, { error: { code: 'NOT_FOUND', message: 'Course not found' } }); return; }
      send(response, 200, { data: course });
      return;
    }
    const allowlistedOrigin = request.headers.origin!;
    if (path === '/api/auth/register' || path === '/api/auth/login') {
      if (!acquireAuth()) { rejectRequest(request, response, 429, { error: { code: 'RATE_LIMIT', message: 'Authentication is busy. Try again shortly.' } }, { 'Retry-After': '2' }); return; }
      try {
        const body = await readJsonBody(request);
        if (path === '/api/auth/register') {
          assertFields(body, ['email', 'password', 'displayName', 'acceptTerms']);
          if (typeof body.email !== 'string' || typeof body.password !== 'string' || typeof body.displayName !== 'string' || body.acceptTerms !== true) {
            throw new RequestError(400, 'VALIDATION', 'Registration fields are invalid.');
          }
          const grant = await auth.register({ email: body.email, password: body.password, displayName: body.displayName, acceptTerms: true });
          send(response, 201, { data: sessionDto(grant) }, { 'Set-Cookie': setSessionCookie(grant.sessionToken, grant.session.expiresAtUnixSeconds, allowlistedOrigin) });
        } else {
          assertFields(body, ['email', 'password']);
          if (typeof body.email !== 'string' || typeof body.password !== 'string') throw new RequestError(400, 'VALIDATION', 'Login fields are invalid.');
          const grant = await auth.signInWithPassword({ email: body.email, password: body.password });
          send(response, 200, { data: sessionDto(grant) }, { 'Set-Cookie': setSessionCookie(grant.sessionToken, grant.session.expiresAtUnixSeconds, allowlistedOrigin) });
        }
      } finally {
        releaseAuth();
      }
      return;
    }
    if (path === '/api/auth/session') {
      const token = readSessionToken(request);
      const principal = token ? await database.read((tx) => auth.resolveSessionWithin(tx, token)) : null;
      send(response, 200, { data: principal ? sessionDto(principal) : null }, token && !principal ? { 'Set-Cookie': CLEAR_SESSION_COOKIE } : {});
      return;
    }
    if (path === '/api/auth/logout') {
      if ((request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0') || request.headers['transfer-encoding']) {
        throw new RequestError(400, 'UNEXPECTED_BODY', 'Logout does not accept a request body.');
      }
      const token = readSessionToken(request);
      if (token) await auth.signOut(token);
      sendEmpty(response, 204, { 'Set-Cookie': CLEAR_SESSION_COOKIE });
      return;
    }
    if (recoveryRequestRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['email']);
      if (typeof body.email !== 'string') throw new RequestError(400, 'VALIDATION', 'Recovery e-mail is invalid.');
      if (!acquireAuth()) { rejectRequest(request, response, 429, { error: { code: 'RATE_LIMIT', message: 'Recovery is busy. Try again shortly.' } }, { 'Retry-After': '2' }); return; }
      try {
        const code = await auth.startPasswordRecovery({ email: body.email });
        // There is no mail transport in the local authority. Only an explicit development
        // switch echoes the code to the requesting client; otherwise delivery is reported
        // as unavailable so the UI never fakes a sent e-mail.
        // Production builds can never echo a recovery code, even with the switch set.
        const echo = process.env.BEUN_LOCAL_AUTH_RECOVERY_ECHO === '1' && process.env.NODE_ENV !== 'production';
        send(response, 200, { data: echo ? { delivery: 'development', code } : { delivery: 'unavailable' } });
      } finally {
        releaseAuth();
      }
      return;
    }
    if (recoveryCompleteRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['email', 'code', 'newPassword']);
      if (typeof body.email !== 'string' || typeof body.code !== 'string' || typeof body.newPassword !== 'string') {
        throw new RequestError(400, 'VALIDATION', 'Recovery fields are invalid.');
      }
      if (!acquireAuth()) { rejectRequest(request, response, 429, { error: { code: 'RATE_LIMIT', message: 'Recovery is busy. Try again shortly.' } }, { 'Retry-After': '2' }); return; }
      try {
        await auth.completePasswordRecovery({ email: body.email, code: body.code, newPassword: body.newPassword });
      } finally {
        releaseAuth();
      }
      sendEmpty(response, 204);
      return;
    }
    if (profileRoute) {
      const token = readSessionToken(request);
      const principal = requireSession(token ? await database.read((db) => auth.resolveSessionWithin(db, token)) : null);
      const row = await database.read((db) => db.get<{ display_name: string; created_at: string }>(
        'SELECT display_name, created_at FROM local_profiles WHERE id = ?', [principal.profile.id],
      ));
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Profile not found.');
      if (request.method === 'GET') {
        send(response, 200, { data: profileDto(principal.profile.id, row.display_name, principal.role, row.created_at) });
        return;
      }
      const body = await readJsonBody(request);
      assertFields(body, [], ['displayName', 'username', 'bio']);
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 2 || body.displayName.trim().length > 80) {
        throw new RequestError(400, 'VALIDATION', 'Display name must be 2 to 80 characters.');
      }
      const displayName = body.displayName.trim();
      await database.transaction((tx) => tx.run('UPDATE local_profiles SET display_name = ? WHERE id = ?', [displayName, principal.profile.id]));
      send(response, 200, { data: profileDto(principal.profile.id, displayName, principal.role, row.created_at) });
      return;
    }
    if (preferencesRoute && request.method === 'GET') {
      const token = readSessionToken(request);
      const principal = requireSession(token ? await database.read((db) => auth.resolveSessionWithin(db, token)) : null);
      const preferences = await new LocalProfilePreferencesRepository(database).get(principal.profile.id);
      send(response, 200, { data: preferencesDto(preferences) });
      return;
    }
    if (preferencesRoute) {
      const allowed = ['language', 'themePreference', 'timezone', 'dailyGoalMinutes', 'remindersEnabled', 'reminderTime',
        'notifyCourseUpdates', 'notifyAchievements', 'notifyMissions', 'notifyWeeklySummary', 'reduceMotion', 'fontScale', 'highContrast', 'level', 'interests'] as const;
      const body = await readJsonBody(request);
      assertFields(body, [], allowed);
      const patch: Record<string, unknown> = {};
      for (const field of allowed) if (body[field] !== undefined && field !== 'level' && field !== 'interests') patch[field] = body[field];
      const token = readSessionToken(request);
      const principal = requireSession(token ? await database.read((db) => auth.resolveSessionWithin(db, token)) : null);
      const repository = new LocalProfilePreferencesRepository(database);
      const preferences = Object.keys(patch).length > 0 ? await repository.update(principal.profile.id, patch) : await repository.get(principal.profile.id);
      send(response, 200, { data: preferencesDto(preferences) });
      return;
    }
    if (passwordRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['currentPassword', 'newPassword']);
      if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
        throw new RequestError(400, 'VALIDATION', 'Password fields are invalid.');
      }
      if (!acquireAuth()) {
        rejectRequest(request, response, 429, { error: { code: 'RATE_LIMIT', message: 'Password change is busy. Try again shortly.' } }, { 'Retry-After': '2' });
        return;
      }
      try {
        const token = readSessionToken(request);
        if (!token) throw new RequestError(401, 'AUTH_REQUIRED', 'Sign in is required.');
        await auth.changePassword(token, body.currentPassword, body.newPassword);
      } finally {
        releaseAuth();
      }
      sendEmpty(response, 204);
      return;
    }
    if (adminStudioRoute) {
      const body = await readJsonBody(request);
      const token = readSessionToken(request);
      const principal = requireSession(token ? await database.read((db) => auth.resolveSessionWithin(db, token)) : null);
      if (principal.role !== 'admin') throw new RequestError(403, 'FORBIDDEN', 'An admin role is required.');
      const data = await handleAdminStudioAction(database, body, principal.profile.id);
      send(response, 200, { data });
      return;
    }
    if (bookmarkCourseRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['bookmarked']);
      if (typeof body.bookmarked !== 'boolean') throw new RequestError(400, 'VALIDATION', 'Bookmark state is invalid.');
      const courseId = bookmarkCourseRoute[1]!;
      const token = readSessionToken(request);
      const item = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        const now = new Date().toISOString();
        if (body.bookmarked) {
          const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ? AND published = 1', [courseId]);
          if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
          await tx.run(
            `INSERT OR IGNORE INTO local_course_bookmarks (id, profile_id, course_id, created_at) VALUES (?, ?, ?, ?)`,
            [`local-course-bookmark:${principal.profile.id}:${courseId}`, principal.profile.id, courseId, now],
          );
        } else {
          await tx.run('DELETE FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?', [principal.profile.id, courseId]);
        }
        const row = await tx.get<{ id: string; created_at: string }>(
          'SELECT id, created_at FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?', [principal.profile.id, courseId],
        );
        return {
          id: row?.id ?? `local-course-bookmark:${principal.profile.id}:${courseId}`,
          profileId: principal.profile.id,
          itemType: 'course' as const,
          itemId: courseId,
          bookmarked: Boolean(row),
          revision: 1,
          updatedAt: row?.created_at ?? now,
        };
      });
      send(response, 200, { data: item });
      return;
    }
    if (enrollmentRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['operationId']);
      if (!validOperationId(body.operationId)) throw new RequestError(400, 'VALIDATION', 'A valid operationId is required.');
      const token = readSessionToken(request);
      const result = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        const receipt = await database.enrollInCourseWithin(tx, principal.profile.id, enrollmentRoute[1]!, body.operationId as string);
        const enrollment = await tx.get<{ status: string }>(
          'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [principal.profile.id, enrollmentRoute[1]!],
        );
        if (!enrollment) throw new Error('Enrollment receipt did not produce a course membership.');
        if (enrollment.status !== 'active') {
          throw new RequestError(409, 'ENROLLMENT_NOT_ACTIVE', 'This course membership is not active.');
        }
        return { status: 'active' as const, created: receipt.enrolled };
      });
      send(response, 200, { data: { courseId: enrollmentRoute[1], ...result } });
      return;
    }
    if (progressRoute) {
      const data = await courseProgress(database, auth, readSessionToken(request), progressRoute[1]!);
      send(response, 200, { data });
      return;
    }
    if (lessonRoute) {
      const data = await protectedLesson(database, auth, readSessionToken(request), lessonRoute[1]!, lessonRoute[2]!);
      send(response, 200, { data });
      return;
    }
    if (quizRoute) {
      const data = await localQuizDefinition(database, auth, readSessionToken(request), quizRoute[1]!);
      send(response, 200, { data });
      return;
    }
    if (quizAttemptsRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['operationId', 'quizVersion', 'requestHash', 'answers']);
      if (!validOperationId(body.operationId) || !Number.isInteger(body.quizVersion) || (body.quizVersion as number) < 1 || !validRequestHash(body.requestHash)) {
        throw new RequestError(400, 'VALIDATION', 'Quiz submission fields are invalid.');
      }
      const answers = parseQuizAnswers(body.answers);
      if (!answers) throw new RequestError(400, 'VALIDATION', 'Quiz answers are invalid.');
      const token = readSessionToken(request);
      const receipt = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        return submitLocalQuizAttempt({
          authority: database,
          tx,
          profileId: principal.profile.id,
          quizId: quizAttemptsRoute[1]!,
          clientAttemptId: body.operationId as string,
          quizVersion: body.quizVersion as number,
          requestHash: body.requestHash as string,
          answers,
        });
      });
      send(response, 200, { data: { status: 'VERIFIED', receipt } });
      return;
    }
    if (practiceAttemptsRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['operationId', 'quizVersion', 'requestHash', 'answers', 'questionIds']);
      if (!validOperationId(body.operationId) || !Number.isInteger(body.quizVersion) || (body.quizVersion as number) < 1 ||
          !validRequestHash(body.requestHash) || !Array.isArray(body.questionIds) || body.questionIds.length === 0) {
        throw new RequestError(400, 'VALIDATION', 'Practice submission fields are invalid.');
      }
      const answers = parseQuizAnswers(body.answers);
      if (!answers) throw new RequestError(400, 'VALIDATION', 'Quiz answers are invalid.');
      const questionIds = body.questionIds.filter((id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(id));
      if (questionIds.length !== body.questionIds.length) throw new RequestError(400, 'VALIDATION', 'Question ids are invalid.');
      const token = readSessionToken(request);
      const receipt = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        return submitLocalQuizAttempt({
          authority: database,
          tx,
          profileId: principal.profile.id,
          quizId: practiceAttemptsRoute[1]!,
          clientAttemptId: body.operationId as string,
          quizVersion: body.quizVersion as number,
          requestHash: body.requestHash as string,
          answers,
          mode: 'practice',
          questionIds,
        });
      });
      send(response, 200, { data: { status: 'VERIFIED', receipt } });
      return;
    }
    if (quizAttemptRoute) {
      const data = await localQuizReceipt(database, auth, readSessionToken(request), quizAttemptRoute[1]!);
      send(response, 200, { data });
      return;
    }
    if (courseCompletionRoute) {
      const data = await courseCompletionSummary(database, auth, readSessionToken(request), courseCompletionRoute[1]!);
      send(response, 200, { data });
      return;
    }
    if (courseFinalRoute) {
      const token = readSessionToken(request);
      const data = await database.read(async (db) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
        const enrollment = await db.get(
          "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
          [principal.profile.id, courseFinalRoute[1]!],
        );
        if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'A course enrollment is required.');
        return readLocalCourseFinal(db, courseFinalRoute[1]!);
      });
      send(response, 200, { data });
      return;
    }
    if (finalRoute) {
      const token = readSessionToken(request);
      const data = await database.read(async (db) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
        const detail = await readLocalFinalDefinition(db, finalRoute[1]!);
        if (!detail) return null;
        const enrollment = await db.get(
          "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
          [principal.profile.id, detail.final.courseId],
        );
        if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'A course enrollment is required.');
        return detail;
      });
      send(response, 200, { data });
      return;
    }
    if (finalAttemptsRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['operationId', 'finalVersion', 'requestHash', 'answers']);
      if (!validOperationId(body.operationId) || !Number.isInteger(body.finalVersion) || (body.finalVersion as number) < 1 || !validRequestHash(body.requestHash)) {
        throw new RequestError(400, 'VALIDATION', 'Final submission fields are invalid.');
      }
      const answers = parseQuizAnswers(body.answers);
      if (!answers) throw new RequestError(400, 'VALIDATION', 'Final answers are invalid.');
      const token = readSessionToken(request);
      const receipt = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        return submitLocalFinalAttempt({
          authority: database,
          tx,
          profileId: principal.profile.id,
          finalId: finalAttemptsRoute[1]!,
          clientAttemptId: body.operationId as string,
          finalVersion: body.finalVersion as number,
          requestHash: body.requestHash as string,
          answers,
        });
      });
      send(response, 200, { data: { status: 'VERIFIED', receipt } });
      return;
    }
    if (finalAttemptRoute) {
      const token = readSessionToken(request);
      const data = await database.read(async (db) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
        return readLocalFinalAttemptReceipt(db, principal.profile.id, finalAttemptRoute[1]!);
      });
      send(response, 200, { data });
      return;
    }
    if (myFinalAttemptsRoute) {
      const token = readSessionToken(request);
      const data = await database.read(async (db) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(db, token) : null);
        return listLocalFinalAttempts(db, principal.profile.id);
      });
      send(response, 200, { data });
      return;
    }
    if (lessonProgressRoute) {
      const body = await readJsonBody(request);
      assertFields(body, ['operationId', 'completedPercent', 'completed'], ['expectedRevision']);
      if (!validOperationId(body.operationId) || !Number.isInteger(body.completedPercent) || typeof body.completed !== 'boolean' ||
          (body.expectedRevision !== undefined && (!Number.isInteger(body.expectedRevision) || Number(body.expectedRevision) < 0))) {
        throw new RequestError(400, 'VALIDATION', 'Progress fields are invalid.');
      }
      const token = readSessionToken(request);
      const result = await database.transaction(async (tx) => {
        const principal = requireSession(token ? await auth.resolveSessionWithin(tx, token) : null);
        const lesson = await tx.get<{ course_id: string; published: number; lesson_type: string }>(
          `SELECT m.course_id, c.published, l.type AS lesson_type
           FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
           JOIN local_courses c ON c.id = m.course_id WHERE l.id = ?`, [lessonProgressRoute[2]!],
        );
        if (!lesson || lesson.course_id !== lessonProgressRoute[1] || lesson.published !== 1) {
          throw new RequestError(404, 'NOT_FOUND', 'The lesson was not found in this course.');
        }
        if (lesson.lesson_type !== 'reading' && lesson.lesson_type !== 'practice') {
          throw new RequestError(403, 'FORBIDDEN', 'Progress can only be saved for written lessons.');
        }
        return database.saveLessonProgressWithin(
          tx, principal.profile.id, lessonProgressRoute[2]!, body.operationId as string,
          body.completedPercent as number, body.completed as boolean,
          body.expectedRevision === undefined ? undefined : body.expectedRevision as number,
        );
      });
      send(response, 200, { data: { courseId: lessonProgressRoute[1], lessonId: lessonProgressRoute[2], revision: result.revision } });
      return;
    }
  } catch (error) {
    request.resume();
    if (!response.headersSent) sendError(response, error);
    else response.destroy();
  } finally {
    release();
  }
}
