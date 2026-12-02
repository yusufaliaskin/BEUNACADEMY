import { AppError } from '@/contracts/errors';
import { LocalAuthorityDatabase } from '@/storage/authority/database';
import { LocalAuthService, type LocalAuthCrypto, type LocalAuthGrant } from '@/storage/authority/localAuthService';
import { NativePasswordCrypto } from '@/storage/authority/passwordCrypto.native';
import { LocalProfilePreferencesRepository } from '@/storage/authority/profilePreferencesRepository';
import { submitLocalQuizAttempt } from '@/features/assessment/server/localQuizAuthority';
import {
  listLocalFinalAttempts,
  readLocalCourseFinal,
  readLocalFinalAttemptReceipt,
  readLocalFinalDefinition,
  submitLocalFinalAttempt,
} from '@/features/assessment/server/localFinalAuthority';
import {
  RequestError,
  courseDetail,
  courseDto,
  coursePreview,
  courseProgress,
  courseCompletionSummary,
  enrollLearningPath,
  handleAdminStudioAction,
  learningPathDetail,
  listCourses,
  listCourseProjects,
  listLearningPaths,
  listLocalNotifications,
  myLearningPaths,
  myProjects,
  myQuizHistory,
  createContentReport,
  projectDetail,
  saveProjectProgress,
  localQuizDefinition,
  localQuizReceipt,
  markAllLocalNotificationsRead,
  markLocalNotificationRead,
  myEnrollments,
  preferencesDto,
  profileDto,
  protectedLesson,
  requireSession,
  setAuthorityIdFactory,
} from './authorityCore';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

interface NativeAuthorityClientOptions {
  readonly database?: LocalAuthorityDatabase;
  readonly crypto?: LocalAuthCrypto;
  readonly tokenStore?: TokenStore;
  readonly idFactory?: () => string;
  /**
   * The in-process authority has no mail transport. When true, a requested recovery code is
   * echoed to the same device user so the flow stays functional; the UI labels it as a
   * development code. Defaults on because this client only backs the local development backend.
   */
  readonly exposeRecoveryCode?: boolean;
}

const TOKEN_KEY = 'beun_local_session_token';

function secureTokenStore(): TokenStore {
  const load = () => import('expo-secure-store');
  return {
    async get() {
      try { return (await load()).getItemAsync(TOKEN_KEY); } catch { return null; }
    },
    async set(token) {
      try { await (await load()).setItemAsync(TOKEN_KEY, token); } catch { /* in-memory copy remains authoritative for this run */ }
    },
    async clear() {
      try { await (await load()).deleteItemAsync(TOKEN_KEY); } catch { /* ignore */ }
    },
  };
}

function jsonResponse(status: number, payload?: unknown): Response {
  const text = payload === undefined ? '' : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (payload === undefined ? undefined : JSON.parse(text)),
    text: async () => text,
  } as unknown as Response;
}

function errorResponse(error: unknown): Response {
  if (error instanceof RequestError) {
    return jsonResponse(error.status, { error: { code: error.code, message: error.message } });
  }
  if (error instanceof AppError) {
    const status = error.code === 'AUTH_REQUIRED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : error.code === 'VALIDATION' ? 400 : 500;
    return jsonResponse(status, { error: { code: error.code, message: status < 500 ? error.safeMessage : 'Request failed' } });
  }
  const message = error instanceof Error ? error.message : '';
  if (/already used for a different request|revision conflict|quiz version conflict/i.test(message)) {
    return jsonResponse(409, { error: { code: 'CONFLICT', message: 'The operation conflicts with current data.' } });
  }
  if (/active course enrollment is required|active enrollment required/i.test(message)) {
    return jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'An active course enrollment is required.' } });
  }
  if (/does not exist|not found/i.test(message)) {
    return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'The requested item was not found.' } });
  }
  if (/required|must be|progress must|completed lesson progress/i.test(message)) {
    return jsonResponse(400, { error: { code: 'VALIDATION', message: 'The request data is invalid.' } });
  }
  return jsonResponse(500, { error: { code: 'INTERNAL', message: 'Request failed' } });
}

function sessionData(grant: LocalAuthGrant) {
  return {
    session: {
      ...grant.session,
      role: grant.role,
      displayName: grant.profile.displayName,
    },
    profile: { id: grant.profile.id, displayName: grant.profile.displayName },
    role: grant.role,
  };
}

function validOperationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * In-process native authority. Exposes the same HTTP-shaped contract as the web
 * loopback server so all existing local repositories are reused unchanged.
 */
export class NativeAuthorityClient {
  private token: string | null = null;
  private readonly preferences: LocalProfilePreferencesRepository;

  private constructor(
    private readonly database: LocalAuthorityDatabase,
    private readonly auth: LocalAuthService,
    private readonly tokenStore: TokenStore,
    private readonly exposeRecoveryCode: boolean,
  ) {
    this.preferences = new LocalProfilePreferencesRepository(database);
  }

  static async create(options: NativeAuthorityClientOptions = {}): Promise<NativeAuthorityClient> {
    const crypto = options.crypto ?? new NativePasswordCrypto();
    const database = options.database ?? await LocalAuthorityDatabase.open();
    setAuthorityIdFactory(options.idFactory ?? (() => crypto.createId()));
    const adminEmail = process.env.EXPO_PUBLIC_BEUN_LOCAL_ADMIN_EMAIL?.trim();
    const adminPassword = process.env.EXPO_PUBLIC_BEUN_LOCAL_ADMIN_PASSWORD;
    const auth = new LocalAuthService({
      authority: database,
      crypto,
      developmentAdminBootstrapEnabled: Boolean(adminEmail && adminPassword),
    });
    if (adminEmail && adminPassword) {
      try {
        await auth.bootstrapDevelopmentAdmin({
          email: adminEmail,
          password: adminPassword,
          displayName: process.env.EXPO_PUBLIC_BEUN_LOCAL_ADMIN_DISPLAY_NAME?.trim() || 'BEÜN Yönetici',
        });
      } catch {
        // Admin already exists or dev input is invalid; normal native auth remains available.
      }
    }
    const client = new NativeAuthorityClient(
      database,
      auth,
      options.tokenStore ?? secureTokenStore(),
      options.exposeRecoveryCode ?? (typeof __DEV__ !== 'undefined' && __DEV__),
    );
    client.token = await client.tokenStore.get();
    return client;
  }

  fetcher(): FetchLike {
    return async (input, init) => {
      const path = typeof input === 'string' ? input : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      let body: Record<string, unknown> = {};
      if (typeof init?.body === 'string' && init.body.length > 0) {
        try { body = JSON.parse(init.body) as Record<string, unknown>; } catch { return errorResponse(new RequestError(400, 'INVALID_JSON', 'Request body is not valid JSON.')); }
      }
      try {
        return await this.handle(method, path, body);
      } catch (error) {
        return errorResponse(error);
      }
    };
  }

  private async currentPrincipal() {
    if (!this.token) return null;
    const principal = await this.database.read((db) => this.auth.resolveSessionWithin(db, this.token!));
    if (!principal) {
      this.token = null;
      await this.tokenStore.clear();
    }
    return principal;
  }

  private async requireToken(): Promise<string> {
    if (!this.token) throw new RequestError(401, 'AUTH_REQUIRED', 'Sign in is required.');
    return this.token;
  }

  private async handle(method: string, path: string, body: Record<string, unknown>): Promise<Response> {
    if (path === '/api/auth/register' && method === 'POST') {
      if (typeof body.email !== 'string' || typeof body.password !== 'string' || typeof body.displayName !== 'string' || body.acceptTerms !== true) {
        throw new RequestError(400, 'VALIDATION', 'Registration fields are invalid.');
      }
      const grant = await this.auth.register({ email: body.email, password: body.password, displayName: body.displayName, acceptTerms: true });
      this.token = grant.sessionToken;
      await this.tokenStore.set(grant.sessionToken);
      return jsonResponse(201, { data: sessionData(grant) });
    }
    if (path === '/api/auth/login' && method === 'POST') {
      if (typeof body.email !== 'string' || typeof body.password !== 'string') throw new RequestError(400, 'VALIDATION', 'Login fields are invalid.');
      const grant = await this.auth.signInWithPassword({ email: body.email, password: body.password });
      this.token = grant.sessionToken;
      await this.tokenStore.set(grant.sessionToken);
      return jsonResponse(200, { data: sessionData(grant) });
    }
    if (path === '/api/auth/session' && method === 'GET') {
      const principal = await this.currentPrincipal();
      return jsonResponse(200, { data: principal ? sessionData({ ...principal, sessionToken: '' }) : null });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      if (this.token) await this.auth.signOut(this.token);
      this.token = null;
      await this.tokenStore.clear();
      return jsonResponse(204);
    }
    if (path === '/api/auth/recovery/request' && method === 'POST') {
      if (typeof body.email !== 'string') throw new RequestError(400, 'VALIDATION', 'Recovery e-mail is invalid.');
      const code = await this.auth.startPasswordRecovery({ email: body.email });
      return jsonResponse(200, {
        data: this.exposeRecoveryCode ? { delivery: 'development', code } : { delivery: 'unavailable' },
      });
    }
    if (path === '/api/auth/recovery/complete' && method === 'POST') {
      if (typeof body.email !== 'string' || typeof body.code !== 'string' || typeof body.newPassword !== 'string') {
        throw new RequestError(400, 'VALIDATION', 'Recovery fields are invalid.');
      }
      await this.auth.completePasswordRecovery({ email: body.email, code: body.code, newPassword: body.newPassword });
      // Every session was revoked by the recovery; the in-memory token is dead.
      this.token = null;
      await this.tokenStore.clear();
      return jsonResponse(204);
    }

    if (path === '/api/public/catalog' && method === 'GET') {
      const courses = await listCourses(this.database);
      return jsonResponse(200, { data: courses.map(courseDto) });
    }
    if (path === '/api/public/learning-paths' && method === 'GET') {
      return jsonResponse(200, { data: await listLearningPaths(this.database) });
    }
    const learningPathMatch = /^\/api\/public\/learning-paths\/([a-z0-9-]{1,100})$/.exec(path);
    if (learningPathMatch && method === 'GET') {
      return jsonResponse(200, { data: await learningPathDetail(this.database, this.auth, this.token, learningPathMatch[1]!) });
    }
    const courseProjectsMatch = /^\/api\/public\/courses\/([a-z0-9-]{1,100})\/projects$/.exec(path);
    if (courseProjectsMatch && method === 'GET') {
      return jsonResponse(200, { data: await listCourseProjects(this.database, this.auth, this.token, courseProjectsMatch[1]!) });
    }
    const projectMatch = /^\/api\/public\/projects\/([a-z0-9-]{1,100})$/.exec(path);
    if (projectMatch && method === 'GET') {
      return jsonResponse(200, { data: await projectDetail(this.database, this.auth, this.token, projectMatch[1]!) });
    }
    let match = /^\/api\/public\/courses\/([a-z0-9-]{1,100})\/preview$/.exec(path);
    if (match && method === 'GET') {
      const preview = await coursePreview(this.database, match[1]!);
      if (!preview) throw new RequestError(404, 'NOT_FOUND', 'Course not found');
      return jsonResponse(200, { data: preview });
    }
    match = /^\/api\/public\/courses\/([a-z0-9-]{1,100})$/.exec(path);
    if (match && method === 'GET') {
      const course = await courseDetail(this.database, match[1]!);
      if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found');
      return jsonResponse(200, { data: course });
    }

    const token = await this.requireToken();
    const me = await this.currentPrincipal();
    if (!me) throw new RequestError(401, 'AUTH_REQUIRED', 'Sign in is required.');

    if (path === '/api/me/enrollments' && method === 'GET') {
      return jsonResponse(200, { data: await myEnrollments(this.database, this.auth, token) });
    }
    if (path === '/api/me/learning-paths' && method === 'GET') {
      return jsonResponse(200, { data: await myLearningPaths(this.database, this.auth, token) });
    }
    if (path === '/api/me/projects' && method === 'GET') {
      return jsonResponse(200, { data: await myProjects(this.database, this.auth, token) });
    }
    match = /^\/api\/projects\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    if (match && method === 'PUT') {
      return jsonResponse(200, { data: await saveProjectProgress(this.database, this.auth, token, match[1]!, body) });
    }
    if (path === '/api/me/quiz-attempts' && method === 'GET') {
      return jsonResponse(200, { data: await myQuizHistory(this.database, this.auth, token) });
    }
    if (path === '/api/content-reports' && method === 'POST') {
      return jsonResponse(201, { data: await createContentReport(this.database, this.auth, token, body) });
    }
    match = /^\/api\/learning-paths\/([A-Za-z0-9_-]{1,150})\/enroll$/.exec(path);
    if (match && method === 'POST') {
      return jsonResponse(200, { data: await enrollLearningPath(this.database, this.auth, token, match[1]!) });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/enroll$/.exec(path);
    if (match && method === 'POST') {
      if (!validOperationId(body.operationId)) throw new RequestError(400, 'VALIDATION', 'A valid operationId is required.');
      const courseId = match[1]!;
      const result = await this.database.transaction(async (tx) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(tx, token));
        const receipt = await this.database.enrollInCourseWithin(tx, principal.profile.id, courseId, body.operationId as string);
        return { status: 'active' as const, created: receipt.enrolled };
      });
      return jsonResponse(200, { data: { courseId, ...result } });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    if (match && method === 'GET') {
      return jsonResponse(200, { data: await courseProgress(this.database, this.auth, token, match[1]!) });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/lessons\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    if (match && method === 'GET') {
      return jsonResponse(200, { data: await protectedLesson(this.database, this.auth, token, match[1]!, match[2]!) });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/lessons\/([A-Za-z0-9_-]{1,150})\/progress$/.exec(path);
    if (match && method === 'PUT') {
      if (!validOperationId(body.operationId) || !Number.isInteger(body.completedPercent) || typeof body.completed !== 'boolean') {
        throw new RequestError(400, 'VALIDATION', 'Progress fields are invalid.');
      }
      const courseId = match[1]!;
      const lessonId = match[2]!;
      const result = await this.database.transaction(async (tx) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(tx, token));
        const lesson = await tx.get<{ course_id: string; published: number; lesson_type: string }>(
          `SELECT m.course_id, c.published, l.type AS lesson_type FROM local_lessons l
           JOIN local_modules m ON m.id = l.module_id JOIN local_courses c ON c.id = m.course_id WHERE l.id = ?`, [lessonId],
        );
        if (!lesson || lesson.course_id !== courseId || lesson.published !== 1) throw new RequestError(404, 'NOT_FOUND', 'The lesson was not found in this course.');
        if (lesson.lesson_type !== 'reading' && lesson.lesson_type !== 'practice') throw new RequestError(403, 'FORBIDDEN', 'Progress can only be saved for written lessons.');
        return this.database.saveLessonProgressWithin(
          tx, principal.profile.id, lessonId, body.operationId as string, body.completedPercent as number,
          body.completed as boolean, typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined,
        );
      });
      return jsonResponse(200, { data: { courseId, lessonId, revision: result.revision } });
    }

    match = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    if (match && method === 'GET') {
      return jsonResponse(200, { data: await localQuizDefinition(this.database, this.auth, token, match[1]!) });
    }
    match = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})\/practice-attempts$/.exec(path);
    if (match && method === 'POST') {
      const questionIds = Array.isArray(body.questionIds)
        ? body.questionIds.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(id))
        : [];
      if (!validOperationId(body.operationId) || !Number.isInteger(body.quizVersion) || typeof body.requestHash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.requestHash) || !isRecord(body.answers) || questionIds.length === 0) {
        throw new RequestError(400, 'VALIDATION', 'Practice submission fields are invalid.');
      }
      const quizId = match[1]!;
      const receipt = await this.database.transaction(async (tx) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(tx, token));
        return submitLocalQuizAttempt({
          authority: this.database,
          tx,
          profileId: principal.profile.id,
          quizId,
          clientAttemptId: body.operationId as string,
          quizVersion: body.quizVersion as number,
          requestHash: body.requestHash as string,
          answers: body.answers as never,
          mode: 'practice',
          questionIds,
        });
      });
      return jsonResponse(200, { data: { status: 'VERIFIED', receipt } });
    }
    match = /^\/api\/quizzes\/([A-Za-z0-9_-]{1,150})\/attempts$/.exec(path);
    if (match && method === 'POST') {
      if (!validOperationId(body.operationId) || !Number.isInteger(body.quizVersion) || typeof body.requestHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.requestHash) || !isRecord(body.answers)) {
        throw new RequestError(400, 'VALIDATION', 'Quiz submission fields are invalid.');
      }
      const quizId = match[1]!;
      const receipt = await this.database.transaction(async (tx) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(tx, token));
        return submitLocalQuizAttempt({
          authority: this.database,
          tx,
          profileId: principal.profile.id,
          quizId,
          clientAttemptId: body.operationId as string,
          quizVersion: body.quizVersion as number,
          requestHash: body.requestHash as string,
          answers: body.answers as never,
        });
      });
      return jsonResponse(200, { data: { status: 'VERIFIED', receipt } });
    }
    match = /^\/api\/quiz-attempts\/([A-Za-z0-9._:-]{8,128})$/.exec(path);
    if (match && method === 'GET') {
      return jsonResponse(200, { data: await localQuizReceipt(this.database, this.auth, token, match[1]!) });
    }

    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/completion$/.exec(path);
    if (match && method === 'GET') {
      return jsonResponse(200, { data: await courseCompletionSummary(this.database, this.auth, token, match[1]!) });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/final$/.exec(path);
    if (match && method === 'GET') {
      const courseId = match[1]!;
      const data = await this.database.read(async (db) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(db, token));
        const enrollment = await db.get(
          "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
          [principal.profile.id, courseId],
        );
        if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'A course enrollment is required.');
        return readLocalCourseFinal(db, courseId);
      });
      return jsonResponse(200, { data });
    }
    match = /^\/api\/finals\/([A-Za-z0-9_-]{1,150})$/.exec(path);
    if (match && method === 'GET') {
      const finalId = match[1]!;
      const data = await this.database.read(async (db) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(db, token));
        const detail = await readLocalFinalDefinition(db, finalId);
        if (!detail) return null;
        const enrollment = await db.get(
          "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
          [principal.profile.id, detail.final.courseId],
        );
        if (!enrollment) throw new RequestError(403, 'FORBIDDEN', 'A course enrollment is required.');
        return detail;
      });
      return jsonResponse(200, { data });
    }
    match = /^\/api\/finals\/([A-Za-z0-9_-]{1,150})\/attempts$/.exec(path);
    if (match && method === 'POST') {
      if (!validOperationId(body.operationId) || !Number.isInteger(body.finalVersion) || typeof body.requestHash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.requestHash) || !isRecord(body.answers)) {
        throw new RequestError(400, 'VALIDATION', 'Final submission fields are invalid.');
      }
      const finalId = match[1]!;
      const receipt = await this.database.transaction(async (tx) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(tx, token));
        return submitLocalFinalAttempt({
          authority: this.database,
          tx,
          profileId: principal.profile.id,
          finalId,
          clientAttemptId: body.operationId as string,
          finalVersion: body.finalVersion as number,
          requestHash: body.requestHash as string,
          answers: body.answers as never,
        });
      });
      return jsonResponse(200, { data: { status: 'VERIFIED', receipt } });
    }
    match = /^\/api\/final-attempts\/([A-Za-z0-9._:-]{8,128})$/.exec(path);
    if (match && method === 'GET') {
      const finalAttemptId = match[1]!;
      const data = await this.database.read(async (db) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(db, token));
        return readLocalFinalAttemptReceipt(db, principal.profile.id, finalAttemptId);
      });
      return jsonResponse(200, { data });
    }
    if (path === '/api/me/final-attempts' && method === 'GET') {
      const data = await this.database.read(async (db) => {
        const principal = requireSession(await this.auth.resolveSessionWithin(db, token));
        return listLocalFinalAttempts(db, principal.profile.id);
      });
      return jsonResponse(200, { data });
    }

    if (path === '/api/me/notifications' && method === 'GET') {
      return jsonResponse(200, { data: await listLocalNotifications(this.database, this.auth, token) });
    }
    if (path === '/api/me/notifications/read-all' && method === 'PUT') {
      return jsonResponse(200, { data: await markAllLocalNotificationsRead(this.database, this.auth, token) });
    }
    match = /^\/api\/me\/notifications\/([A-Za-z0-9._:-]{1,150})\/read$/.exec(path);
    if (match && method === 'PUT') {
      return jsonResponse(200, { data: await markLocalNotificationRead(this.database, this.auth, token, match[1]!) });
    }

    if (path === '/api/me/bookmarks' && method === 'GET') {
      const rows = await this.database.read((db) => db.all<{ id: string; profile_id: string; course_id: string; created_at: string }>(
        'SELECT id, profile_id, course_id, created_at FROM local_course_bookmarks WHERE profile_id = ? ORDER BY created_at DESC, course_id', [me.profile.id],
      ));
      return jsonResponse(200, { data: { items: rows.map((row) => ({
        id: row.id, profileId: row.profile_id, itemType: 'course', itemId: row.course_id,
        bookmarked: true, revision: 1, updatedAt: row.created_at,
      })) } });
    }
    match = /^\/api\/courses\/([A-Za-z0-9_-]{1,150})\/bookmark$/.exec(path);
    if (match && method === 'PUT') {
      if (typeof body.bookmarked !== 'boolean') throw new RequestError(400, 'VALIDATION', 'Bookmark state is invalid.');
      const courseId = match[1]!;
      const item = await this.database.transaction(async (tx) => {
        const now = new Date().toISOString();
        if (body.bookmarked) {
          const course = await tx.get('SELECT 1 AS present FROM local_courses WHERE id = ? AND published = 1', [courseId]);
          if (!course) throw new RequestError(404, 'NOT_FOUND', 'Course not found.');
          await tx.run('INSERT OR IGNORE INTO local_course_bookmarks (id, profile_id, course_id, created_at) VALUES (?, ?, ?, ?)',
            [`local-course-bookmark:${me.profile.id}:${courseId}`, me.profile.id, courseId, now]);
        } else {
          await tx.run('DELETE FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?', [me.profile.id, courseId]);
        }
        const row = await tx.get<{ id: string; created_at: string }>('SELECT id, created_at FROM local_course_bookmarks WHERE profile_id = ? AND course_id = ?', [me.profile.id, courseId]);
        return {
          id: row?.id ?? `local-course-bookmark:${me.profile.id}:${courseId}`, profileId: me.profile.id,
          itemType: 'course', itemId: courseId, bookmarked: Boolean(row), revision: 1, updatedAt: row?.created_at ?? now,
        };
      });
      return jsonResponse(200, { data: item });
    }

    if ((path === '/api/me/preferences' || path === '/api/me/profile') && method === 'GET') {
      if (path === '/api/me/preferences') return jsonResponse(200, { data: preferencesDto(await this.preferences.get(me.profile.id)) });
      const row = await this.database.read((db) => db.get<{ display_name: string; created_at: string }>(
        'SELECT display_name, created_at FROM local_profiles WHERE id = ?', [me.profile.id],
      ));
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Profile not found.');
      return jsonResponse(200, { data: profileDto(me.profile.id, row.display_name, me.role, row.created_at) });
    }
    if (path === '/api/me/preferences' && method === 'PUT') {
      const allowed = ['language', 'themePreference', 'timezone', 'dailyGoalMinutes', 'remindersEnabled', 'reminderTime', 'notifyCourseUpdates', 'notifyAchievements', 'notifyMissions', 'notifyWeeklySummary', 'reduceMotion', 'fontScale', 'highContrast'];
      const patch: Record<string, unknown> = {};
      for (const key of allowed) if (body[key] !== undefined) patch[key] = body[key];
      const preferences = Object.keys(patch).length > 0 ? await this.preferences.update(me.profile.id, patch) : await this.preferences.get(me.profile.id);
      return jsonResponse(200, { data: preferencesDto(preferences) });
    }
    if (path === '/api/me/profile' && method === 'PUT') {
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 2 || body.displayName.trim().length > 80) {
        throw new RequestError(400, 'VALIDATION', 'Display name must be 2 to 80 characters.');
      }
      const displayName = body.displayName.trim();
      const row = await this.database.read((db) => db.get<{ created_at: string }>('SELECT created_at FROM local_profiles WHERE id = ?', [me.profile.id]));
      if (!row) throw new RequestError(404, 'NOT_FOUND', 'Profile not found.');
      await this.database.transaction((tx) => tx.run('UPDATE local_profiles SET display_name = ? WHERE id = ?', [displayName, me.profile.id]));
      return jsonResponse(200, { data: profileDto(me.profile.id, displayName, me.role, row.created_at) });
    }

    if (path === '/api/me/password' && method === 'POST') {
      if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
        throw new RequestError(400, 'VALIDATION', 'Password fields are invalid.');
      }
      await this.auth.changePassword(token, body.currentPassword, body.newPassword);
      return jsonResponse(204);
    }

    if (path === '/api/admin/studio' && method === 'POST') {
      if (me.role !== 'admin') throw new RequestError(403, 'FORBIDDEN', 'An admin role is required.');
      return jsonResponse(200, { data: await handleAdminStudioAction(this.database, body, me.profile.id) });
    }

    throw new RequestError(404, 'NOT_FOUND', 'Route not found');
  }
}

let clientPromise: Promise<NativeAuthorityClient> | null = null;
let cachedClient: NativeAuthorityClient | null = null;

export function getNativeAuthorityClient(): Promise<NativeAuthorityClient> {
  if (!clientPromise) {
    clientPromise = NativeAuthorityClient.create().then((client) => {
      cachedClient = client;
      return client;
    }).catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

export function getCachedNativeAuthorityClient(): NativeAuthorityClient | null {
  return cachedClient;
}