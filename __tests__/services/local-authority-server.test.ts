import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AddressInfo } from 'node:net';
import { request as httpRequest } from 'node:http';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';
import { startLocalAuthorityServer, type LocalAuthorityServer } from '../../scripts/local-authority-server';

const ORIGIN = 'http://localhost:8081';
const COURSE_ID = 'course-beun-python-101';
const LESSON_ID = 'lesson-beun-python-m1-l1';
const CSRF_HEADERS = { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' };

async function request(port: number, path: string, options: {
  headers?: Record<string, string>;
  method?: string;
  body?: string;
} = {}) {
  return new Promise<{ status: number; body: string; headers: import('node:http').IncomingHttpHeaders }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body, headers: response.headers }));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

function json(method: string, value: unknown, cookie?: string, headers: Record<string, string> = {}) {
  return { method, headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: JSON.stringify(value) };
}

function cookieFrom(response: { headers: import('node:http').IncomingHttpHeaders }): string {
  const setCookie = response.headers['set-cookie']?.[0];
  if (!setCookie) throw new Error('Expected a session cookie');
  return setCookie.split(';', 1)[0]!;
}

describe('local authority authenticated loopback HTTP', () => {
  let directory: string;
  let databasePath: string;
  let runningServers: LocalAuthorityServer[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'beun-auth-loopback-'));
    databasePath = join(directory, 'authority.db');
    runningServers = [];
  });

  afterEach(async () => {
    await Promise.all(runningServers.map((server) => server.closeAsync()));
    await rm(directory, { recursive: true, force: true });
  });

  it('registers, restores, isolates, enrolls, reads written lessons, persists progress, logs out, and replays operations', async () => {
    let server = await startLocalAuthorityServer({ databasePath, port: 0, allowedOrigins: [ORIGIN] });
    runningServers.push(server);
    let port = (server.address() as AddressInfo).port;
    const guestLesson = await request(port, `/api/courses/${COURSE_ID}/lessons/${LESSON_ID}`, { headers: { Origin: ORIGIN } });
    expect(guestLesson.status).toBe(401);

    const registeredA = await request(port, '/api/auth/register', json('POST', {
      email: 'student-a@example.test', password: 'long-test-password-a', displayName: 'Student A', acceptTerms: true,
    }));
    expect(registeredA.status).toBe(201);
    const cookieA = cookieFrom(registeredA);
    const cookieSecretA = cookieA.slice(cookieA.indexOf('=') + 1);
    expect(registeredA.headers['set-cookie']?.[0]).toMatch(/HttpOnly/i);
    expect(registeredA.headers['set-cookie']?.[0]).toMatch(/SameSite=Strict/i);
    expect(registeredA.body).not.toMatch(/sessionToken|rawToken/i);
    expect(registeredA.body).not.toContain(cookieSecretA);

    const registeredB = await request(port, '/api/auth/register', json('POST', {
      email: 'student-b@example.test', password: 'long-test-password-b', displayName: 'Student B', acceptTerms: true,
    }));
    expect(registeredB.status).toBe(201);
    const cookieB = cookieFrom(registeredB);

    const notEnrolledLesson = await request(port, `/api/courses/${COURSE_ID}/lessons/${LESSON_ID}`, { headers: { Cookie: cookieB, Origin: ORIGIN } });
    expect(notEnrolledLesson.status).toBe(403);
    const bProgressWrite = await request(port, `/api/courses/${COURSE_ID}/lessons/${LESSON_ID}/progress`, json('PUT', {
      operationId: 'student-b-write-001', completedPercent: 20, completed: false, expectedRevision: 0,
    }, cookieB));
    expect(bProgressWrite.status).toBe(403);
    const enroll = () => request(port, `/api/courses/${COURSE_ID}/enroll`, json('POST', { operationId: 'enroll-student-a-001' }, cookieA));
    const enrollment = await enroll();
    expect(enrollment.status).toBe(200);
    expect(JSON.parse(enrollment.body).data).toMatchObject({ status: 'active', created: true, courseId: COURSE_ID });
    expect((await request(port, '/api/me/enrollments', { headers: { Origin: ORIGIN } })).status).toBe(401);
    const myCourses = await request(port, '/api/me/enrollments', { headers: { Origin: ORIGIN, Cookie: cookieA } });
    expect(myCourses.status).toBe(200);
    expect(JSON.parse(myCourses.body).data.items).toEqual([expect.objectContaining({ course: expect.objectContaining({ id: COURSE_ID }), progress: expect.objectContaining({ totalLessons: expect.any(Number) }) })]);
    const otherCourses = await request(port, '/api/me/enrollments', { headers: { Origin: ORIGIN, Cookie: cookieB } });
    expect(JSON.parse(otherCourses.body).data.items).toEqual([]);
    const preview = await request(port, '/api/public/courses/python-temelleri/preview', { headers: { Origin: ORIGIN } });
    expect(preview.status).toBe(200);
    expect(JSON.parse(preview.body).data).toMatchObject({ courseId: COURSE_ID, available: expect.any(Boolean) });
    const previewData = JSON.parse(preview.body).data;
    expect(previewData.lesson.id).toBe(LESSON_ID);
    expect(previewData.blocks.length).toBeGreaterThan(0);
    expect(preview.body).not.toMatch(/is_correct|match_key|answer_key|payload_json/i);
    expect(JSON.parse((await enroll()).body).data).toMatchObject({ status: 'active', created: true, courseId: COURSE_ID });
    const repeatIntent = await request(port, `/api/courses/${COURSE_ID}/enroll`, json('POST', { operationId: 'enroll-student-a-002' }, cookieA));
    expect(JSON.parse(repeatIntent.body).data).toMatchObject({ status: 'active', created: false, courseId: COURSE_ID });
    const reusedOperation = await request(port, '/api/courses/course-beun-web-101/enroll', json('POST', { operationId: 'enroll-student-a-001' }, cookieA));
    expect(reusedOperation.status).toBe(409);
    const studentBEnrollment = await request(port, '/api/courses/course-beun-web-101/enroll', json('POST', { operationId: 'enroll-student-b-001' }, cookieB));
    expect(JSON.parse(studentBEnrollment.body).data).toMatchObject({ status: 'active', created: true });
    const authorityFile = await NodeSqliteDriver.open(databasePath);
    try {
      await authorityFile.run("UPDATE local_enrollments SET status = 'withdrawn' WHERE profile_id = (SELECT id FROM local_accounts WHERE normalized_email = ?) AND course_id = ?", ['student-b@example.test', 'course-beun-web-101']);
    } finally {
      await authorityFile.close();
    }
    const withdrawnRetry = await request(port, '/api/courses/course-beun-web-101/enroll', json('POST', { operationId: 'enroll-student-b-002' }, cookieB));
    expect(withdrawnRetry.status).toBe(409);

    const lesson = await request(port, `/api/courses/${COURSE_ID}/lessons/${LESSON_ID}`, { headers: { Cookie: cookieA, Origin: ORIGIN } });
    expect(lesson.status).toBe(200);
    const lessonDto = JSON.parse(lesson.body).data as { lesson: { id: string }; blocks: { id: string; position: number; type: string }[] };
    expect(lessonDto.lesson.id).toBe(LESSON_ID);
    expect(lessonDto.blocks.length).toBeGreaterThan(0);
    expect(lessonDto.blocks.map((block) => block.position)).toEqual([...lessonDto.blocks.map((block) => block.position)].sort((a, b) => a - b));
    expect(lesson.body).not.toMatch(/videoId|youtube|is_correct|match_key|payload_json|answer_key/i);

    const initialProgress = await request(port, `/api/courses/${COURSE_ID}/progress`, { headers: { Cookie: cookieA, Origin: ORIGIN } });
    expect(initialProgress.status).toBe(200);
    expect(JSON.parse(initialProgress.body).data.items).toEqual([]);

    const progressPath = `/api/courses/${COURSE_ID}/lessons/${LESSON_ID}/progress`;
    const save = (operationId: string, completedPercent: number, expectedRevision: number) => request(port, progressPath, json('PUT', {
      operationId, completedPercent, completed: false, expectedRevision,
    }, cookieA));
    const wrongCoursePath = await request(port, `/api/courses/course-beun-web-101/lessons/${LESSON_ID}/progress`, json('PUT', {
      operationId: 'wrong-course-write-001', completedPercent: 20, completed: false, expectedRevision: 0,
    }, cookieA));
    expect(wrongCoursePath.status).toBe(404);
    const saved = await save('lesson-progress-001', 50, 0);
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.body).data.revision).toBe(1);
    expect(JSON.parse((await save('lesson-progress-001', 50, 0)).body).data.revision).toBe(1);
    expect((await save('lesson-progress-001', 60, 0)).status).toBe(409);
    expect(JSON.parse((await save('lesson-progress-002', 70, 1)).body).data.revision).toBe(2);

    await server.closeAsync();
    server = await startLocalAuthorityServer({ databasePath, port: 0, allowedOrigins: [ORIGIN] });
    runningServers.push(server);
    port = (server.address() as AddressInfo).port;
    try {
      const restored = await request(port, '/api/auth/session', { headers: { Cookie: cookieA, Origin: ORIGIN } });
      expect(restored.status).toBe(200);
      expect(JSON.parse(restored.body).data.profile.displayName).toBe('Student A');
      expect(restored.body).not.toMatch(/sessionToken|rawToken/i);
      expect(restored.body).not.toContain(cookieSecretA);
      const progress = await request(port, `/api/courses/${COURSE_ID}/progress`, { headers: { Cookie: cookieA, Origin: ORIGIN } });
      expect(JSON.parse(progress.body).data.items[0]).toMatchObject({ lessonId: LESSON_ID, completedPercent: 70, revision: 2 });
      const studentBStillDenied = await request(port, `/api/courses/${COURSE_ID}/progress`, { headers: { Cookie: cookieB, Origin: ORIGIN } });
      expect(studentBStillDenied.status).toBe(403);
      const logout = await request(port, '/api/auth/logout', { method: 'POST', headers: { ...CSRF_HEADERS, Cookie: cookieA } });
      expect(logout.status).toBe(204);
      expect(logout.headers['set-cookie']?.[0]).toMatch(/Max-Age=0/i);
      expect(JSON.parse((await request(port, '/api/auth/session', { headers: { Cookie: cookieA, Origin: ORIGIN } })).body).data).toBeNull();
      expect((await request(port, `/api/courses/${COURSE_ID}/progress`, { headers: { Cookie: cookieA, Origin: ORIGIN } })).status).toBe(401);
      const loggedIn = await request(port, '/api/auth/login', json('POST', {
        email: 'student-a@example.test', password: 'long-test-password-a',
      }));
      expect(loggedIn.status).toBe(200);
      expect(JSON.parse(loggedIn.body).data.profile.displayName).toBe('Student A');
      expect(loggedIn.body).not.toMatch(/sessionToken|rawToken/i);
      expect(cookieFrom(loggedIn)).not.toBe(cookieA);

      const publicCatalog = await request(port, '/api/public/catalog', { headers: { Origin: ORIGIN } });
      expect(publicCatalog.status).toBe(200);
      expect(JSON.parse(publicCatalog.body).data).toHaveLength(5);
      const publicDetail = await request(port, '/api/public/courses/python-temelleri', { headers: { Origin: ORIGIN } });
      const publicCourse = JSON.parse(publicDetail.body).data;
      expect(publicCourse.id).toBe(COURSE_ID);
      expect(publicCourse.slug).toBe('python-temelleri');
      expect(Object.keys(publicCourse).sort()).toEqual(['category', 'coverKey', 'description', 'difficulty', 'estimatedMinutes', 'id', 'language', 'modules', 'slug', 'subtitle', 'title'].sort());
      expect(Object.keys(publicCourse.category).sort()).toEqual(['name', 'slug']);
      expect(publicCourse.modules[0]).toMatchObject({ id: 'mod-beun-python-1', courseId: COURSE_ID, position: 1 });
      expect(Object.keys(publicCourse.modules[0]).sort()).toEqual(['courseId', 'description', 'id', 'lessons', 'position', 'title'].sort());
      expect(publicCourse.modules[0].lessons[0]).toMatchObject({ id: LESSON_ID, moduleId: 'mod-beun-python-1', position: 1 });
      expect(Object.keys(publicCourse.modules[0].lessons[0]).sort()).toEqual(['id', 'moduleId', 'position', 'title']);
    } finally {
      await server.closeAsync();
    }
  }, 30000);

  it('enforces JSON bounds, exact Origin, and Fetch Metadata on mutations', async () => {
    const server = await startLocalAuthorityServer({ databasePath, port: 0, allowedOrigins: [ORIGIN] });
    runningServers.push(server);
    const port = (server.address() as AddressInfo).port;
    try {
      expect((await request(port, '/api/auth/register', { method: 'POST', headers: { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: '{invalid' })).status).toBe(400);
      expect((await request(port, '/api/auth/register', json('POST', { email: 'x@example.test', password: 'password-long', displayName: 'X', acceptTerms: true }, undefined, { Origin: 'https://attacker.example' }))).status).toBe(403);
      expect((await request(port, '/api/auth/register', { ...json('POST', { email: 'x@example.test', password: 'password-long', displayName: 'X', acceptTerms: true }), headers: { Origin: ORIGIN, 'Content-Type': 'application/json' } })).status).toBe(403);
      expect((await request(port, '/api/auth/register', { method: 'POST', headers: { ...CSRF_HEADERS }, body: '{"email":"a"}' })).status).toBe(415);
      const oversized = await request(port, '/api/auth/register', { ...json('POST', {}), body: JSON.stringify({ payload: 'x'.repeat(17_000) }) });
      expect(oversized.status).toBe(413);
      expect((await request(port, '/api/public/catalog', { headers: { Host: 'attacker.example', Origin: ORIGIN } })).status).toBe(400);
      expect((await request(port, '/api/public/catalog')).status).toBe(403);
      expect((await request(port, '/api/not-allowed', { headers: { Origin: ORIGIN } })).status).toBe(404);
      expect((await request(port, '/api/public/catalog', { method: 'POST', headers: CSRF_HEADERS })).status).toBe(405);
    } finally {
      await server.closeAsync();
    }
  });

  it('never exposes content when preview is disabled or a course is unpublished', async () => {
    const server = await startLocalAuthorityServer({ databasePath, port: 0, allowedOrigins: [ORIGIN] });
    runningServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const authorityFile = await NodeSqliteDriver.open(databasePath);
    try {
      await authorityFile.run('UPDATE local_lessons SET preview = 0 WHERE module_id IN (SELECT id FROM local_modules WHERE course_id = ?)', [COURSE_ID]);
      const disabled = await request(port, '/api/public/courses/python-temelleri/preview', { headers: { Origin: ORIGIN } });
      expect(JSON.parse(disabled.body).data).toMatchObject({ available: false, lesson: null, blocks: [] });
      await authorityFile.run('UPDATE local_courses SET published = 0 WHERE id = ?', [COURSE_ID]);
      expect((await request(port, '/api/public/courses/python-temelleri/preview', { headers: { Origin: ORIGIN } })).status).toBe(404);
    } finally {
      await authorityFile.close();
    }
  });
});
