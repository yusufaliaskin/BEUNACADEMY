import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { QuizAnswerPayload } from '@/contracts/models';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';
import { startLocalAuthorityServer, type LocalAuthorityServer } from '../../scripts/local-authority-server';

const PYTHON_COURSE = 'course-beun-python-101';
const PYTHON_QUIZ = 'quiz-beun-python-m1';
const PYTHON_QUIZ_LESSON = 'lesson-beun-python-m1-l2';

type QuizQuestionType = 'single' | 'multiple' | 'boolean' | 'fill' | 'ordering' | 'matching' | 'image';
interface KeyQuestion extends Record<string, unknown> {
  id: string;
  quiz_id: string;
  type: QuizQuestionType;
  payload_json: string;
}
interface KeyOption extends Record<string, unknown> {
  id: string;
  question_id: string;
  label: string;
  is_correct: number;
  match_key: string | null;
  position: number;
}

interface ProxyOptions {
  readonly authorityPort: number;
  readonly webOrigin: string;
  readonly timeoutMs?: number;
}

type ProxyMiddleware = (request: http.IncomingMessage, response: http.ServerResponse, next: () => void) => void;

// The implementation intentionally remains dependency-free CommonJS for Metro's Node config loader.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createLocalAuthorityProxyMiddleware } = require('../../scripts/local-authority-metro-proxy.cjs') as {
  createLocalAuthorityProxyMiddleware(options: ProxyOptions): ProxyMiddleware;
};

interface HttpResult {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: string;
}

async function reserveLoopbackPort(): Promise<number> {
  const reservation = http.createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once('error', reject);
    reservation.listen(0, '127.0.0.1', resolve);
  });
  const address = reservation.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a loopback test port');
  await new Promise<void>((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

function request(
  port: number,
  requestPath: string,
  options: { readonly method?: string; readonly headers?: http.OutgoingHttpHeaders; readonly body?: string } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const client = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method ?? 'GET',
      headers: options.headers,
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    client.once('error', reject);
    if (options.body) client.write(options.body);
    client.end();
  });
}

/** White-box test helper: reads the seeded private keys to build one fully correct submission. */
async function correctQuizAnswers(databasePath: string, quizId: string): Promise<Record<string, QuizAnswerPayload>> {
  const db = await NodeSqliteDriver.open(databasePath);
  try {
    const questions = await db.all<KeyQuestion>(
      'SELECT id, quiz_id, type, payload_json FROM local_questions WHERE quiz_id = ? ORDER BY position',
      [quizId],
    );
    if (questions.length === 0) throw new Error(`No seeded questions for ${quizId}`);
    const answers: Record<string, QuizAnswerPayload> = {};
    for (const question of questions) {
      const options = [...await db.all<KeyOption>(
        'SELECT id, question_id, label, is_correct, match_key, position FROM local_private_answers WHERE question_id = ? ORDER BY position',
        [question.id],
      )];
      switch (question.type) {
        case 'single':
        case 'boolean': {
          const correct = options.find((option) => option.is_correct === 1);
          if (!correct) throw new Error(`Missing correct option for ${question.id}`);
          answers[question.id] = { type: question.type, selectedOptionId: correct.id };
          break;
        }
        case 'multiple':
          answers[question.id] = {
            type: 'multiple',
            selectedOptionIds: options.filter((option) => option.is_correct === 1).map((option) => option.id),
          };
          break;
        case 'fill': {
          const accepted = options.find((option) => option.is_correct === 1);
          if (!accepted) throw new Error(`Missing accepted answer for ${question.id}`);
          answers[question.id] = { type: 'fill', text: accepted.label };
          break;
        }
        case 'ordering':
          answers[question.id] = {
            type: 'ordering',
            orderedOptionIds: [...options]
              .sort((a, b) => Number(a.match_key) - Number(b.match_key))
              .map((option) => option.id),
          };
          break;
        case 'matching':
          answers[question.id] = {
            type: 'matching',
            pairs: Object.fromEntries(options.map((option) => [option.id, option.match_key ?? ''])),
          };
          break;
        case 'image': {
          const correct = options.find((option) => option.is_correct === 1);
          if (!correct?.match_key) throw new Error(`Missing image answer for ${question.id}`);
          answers[question.id] = { type: 'image', selection: { kind: 'region', regionId: correct.match_key } };
          break;
        }
      }
    }
    return answers;
  } finally {
    await db.close();
  }
}

describe('Metro same-origin local-authority proxy', () => {
  let tempDirectory: string;
  let databasePath: string;
  let authorityServer: LocalAuthorityServer;
  let proxyServer: http.Server;
  let authorityPort: number;
  let proxyPort: number;
  let webOrigin: string;

  beforeEach(async () => {
    tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-local-authority-proxy-'));
    databasePath = path.join(tempDirectory, 'isolated-authority.db');
    authorityPort = await reserveLoopbackPort();
    proxyPort = await reserveLoopbackPort();
    webOrigin = `http://localhost:${proxyPort}`;
    authorityServer = await startLocalAuthorityServer({
      databasePath,
      port: authorityPort,
      allowedOrigins: [webOrigin],
    });
    const proxyMiddleware = createLocalAuthorityProxyMiddleware({ authorityPort, webOrigin });
    proxyServer = http.createServer((request, response) => {
      proxyMiddleware(request, response, () => {
        response.writeHead(404, { 'Content-Type': 'text/plain' });
        response.end('Metro passthrough');
      });
    });
    await new Promise<void>((resolve, reject) => {
      proxyServer.once('error', reject);
      proxyServer.listen(proxyPort, '127.0.0.1', resolve);
    });
  });

  afterEach(async () => {
    if (proxyServer?.listening) {
      await new Promise<void>((resolve, reject) => proxyServer.close((error) => error ? reject(error) : resolve()));
    }
    if (authorityServer) await authorityServer.closeAsync();
    if (tempDirectory) fs.rmSync(tempDirectory, { recursive: true, force: true });
  });

  it('proxies only catalog reads to the real isolated SQLite authority with fixed upstream Host and Origin', async () => {
    const catalogResponse = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'same-origin' },
    });
    expect(catalogResponse.status).toBe(200);
    expect(catalogResponse.headers['cache-control']).toBe('no-store');
    const catalog = JSON.parse(catalogResponse.body) as { data: { slug: string }[] };
    expect(catalog.data).toHaveLength(5);

    const detailResponse = await request(proxyPort, `/api/public/courses/${catalog.data[0]!.slug}`, {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
    });
    expect(detailResponse.status).toBe(200);
    expect((JSON.parse(detailResponse.body) as { data: { slug: string } }).data.slug).toBe(catalog.data[0]!.slug);
    const preview = await request(proxyPort, `/api/public/courses/${catalog.data[0]!.slug}/preview`, {
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'same-origin' },
    });
    expect(preview.status).toBe(200);
  });

  it('round-trips the HttpOnly session cookie through register, session, enrollment, lesson progress, and logout', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { ...browserHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `proxy-${Date.now()}@example.test`, password: 'Proxy Test Password!87',
        displayName: 'Proxy Student', acceptTerms: true,
      }),
    });
    expect(registration.status).toBe(201);
    const setCookie = registration.headers['set-cookie']?.[0];
    expect(setCookie).toMatch(/^beun_local_session=[A-Za-z0-9_-]+;/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).not.toContain('; Secure');
    expect(registration.body).not.toContain('sessionToken');
    const sessionCookie = setCookie?.split(';')[0];
    expect(sessionCookie).toBeDefined();

    const session = await request(proxyPort, '/api/auth/session', {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body).data.profile.displayName).toBe('Proxy Student');

    const courseId = 'course-beun-python-101';
    const enrollment = await request(proxyPort, `/api/courses/${courseId}/enroll`, {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ operationId: 'proxy-enrollment-1' }),
    });
    expect(enrollment.status).toBe(200);
    expect(JSON.parse(enrollment.body).data).toMatchObject({ courseId, status: 'active', created: true });
    const enrollments = await request(proxyPort, '/api/me/enrollments', { headers: { ...browserHeaders, cookie: sessionCookie! } });
    expect(enrollments.status).toBe(200);
    expect(JSON.parse(enrollments.body).data.items).toEqual([expect.objectContaining({ course: expect.objectContaining({ id: courseId }) })]);

    const lessonId = 'lesson-beun-python-m1-l1';
    const lesson = await request(proxyPort, `/api/courses/${courseId}/lessons/${lessonId}`, {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(lesson.status).toBe(200);
    expect(JSON.parse(lesson.body).data.lesson.id).toBe(lessonId);

    const progressWrite = await request(proxyPort, `/api/courses/${courseId}/lessons/${lessonId}/progress`, {
      method: 'PUT',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ operationId: 'proxy-progress-1', completedPercent: 40, completed: false, expectedRevision: 0 }),
    });
    expect(progressWrite.status).toBe(200);
    expect(JSON.parse(progressWrite.body).data).toMatchObject({ courseId, lessonId, revision: 1 });

    const progress = await request(proxyPort, `/api/courses/${courseId}/progress`, {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(progress.status).toBe(200);
    expect(JSON.parse(progress.body).data.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ lessonId, completedPercent: 40, revision: 1 }),
    ]));

    const logout = await request(proxyPort, '/api/auth/logout', {
      method: 'POST', headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(logout.status).toBe(204);
    expect(logout.headers['set-cookie']?.[0]).toContain('Max-Age=0');
    const anonymousSession = await request(proxyPort, '/api/auth/session', { headers: browserHeaders });
    expect(anonymousSession.status).toBe(200);
    expect(JSON.parse(anonymousSession.body).data).toBeNull();
  });

  it('proxies password change, notifications, and the single-use recovery code flow', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const writeHeaders = { ...browserHeaders, 'content-type': 'application/json' };
    const email = `proxy-recovery-${Date.now()}@example.test`;
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({ email, password: 'Recovery Proxy!9', displayName: 'Recovery Proxy', acceptTerms: true }),
    });
    expect(registration.status).toBe(201);
    const sessionCookie = registration.headers['set-cookie']?.[0]?.split(';')[0];
    expect(sessionCookie).toBeDefined();

    const notifications = await request(proxyPort, '/api/me/notifications', {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(notifications.status).toBe(200);

    const passwordChange = await request(proxyPort, '/api/me/password', {
      method: 'POST',
      headers: { ...writeHeaders, cookie: sessionCookie! },
      body: JSON.stringify({ currentPassword: 'Recovery Proxy!9', newPassword: 'Recovery Proxy!10' }),
    });
    expect(passwordChange.status).toBe(204);

    process.env.BEUN_LOCAL_AUTH_RECOVERY_ECHO = '1';
    try {
      const start = await request(proxyPort, '/api/auth/recovery/request', {
        method: 'POST', headers: writeHeaders, body: JSON.stringify({ email }),
      });
      expect(start.status).toBe(200);
      const started = JSON.parse(start.body) as { data: { delivery: string; code?: string } };
      expect(started.data.delivery).toBe('development');
      expect(started.data.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

      const complete = await request(proxyPort, '/api/auth/recovery/complete', {
        method: 'POST',
        headers: writeHeaders,
        body: JSON.stringify({ email, code: started.data.code, newPassword: 'Recovered Proxy!11' }),
      });
      expect(complete.status).toBe(204);

      const replay = await request(proxyPort, '/api/auth/recovery/complete', {
        method: 'POST',
        headers: writeHeaders,
        body: JSON.stringify({ email, code: started.data.code, newPassword: 'Replayed Proxy!12' }),
      });
      expect(replay.status).toBe(400);

      const login = await request(proxyPort, '/api/auth/login', {
        method: 'POST', headers: writeHeaders,
        body: JSON.stringify({ email, password: 'Recovered Proxy!11' }),
      });
      expect(login.status).toBe(200);
    } finally {
      delete process.env.BEUN_LOCAL_AUTH_RECOVERY_ECHO;
    }
  });

  it('proxies learning path discovery, join and my-paths', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const writeHeaders = { ...browserHeaders, 'content-type': 'application/json' };
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        email: `path-proxy-${Date.now()}@example.test`, password: 'Path Proxy!9',
        displayName: 'Path Proxy', acceptTerms: true,
      }),
    });
    expect(registration.status).toBe(201);
    const sessionCookie = registration.headers['set-cookie']?.[0]?.split(';')[0];

    const listed = await request(proxyPort, '/api/public/learning-paths', { headers: browserHeaders });
    expect(listed.status).toBe(200);
    const paths = JSON.parse(listed.body).data.items as { id: string; slug: string; courseCount: number }[];
    expect(paths).toHaveLength(2);
    expect(paths[0]).toMatchObject({ courseCount: expect.any(Number) });

    const detail = await request(proxyPort, `/api/public/learning-paths/${paths[0]!.slug}`, {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(detail.status).toBe(200);
    expect(JSON.parse(detail.body).data).toMatchObject({ enrolled: false, enrollmentStatus: null });

    const enroll = await request(proxyPort, `/api/learning-paths/${paths[0]!.id}/enroll`, {
      method: 'POST', headers: { ...writeHeaders, cookie: sessionCookie! }, body: JSON.stringify({}),
    });
    expect(enroll.status).toBe(200);
    expect(JSON.parse(enroll.body).data).toMatchObject({ pathId: paths[0]!.id, created: true });

    const mine = await request(proxyPort, '/api/me/learning-paths', { headers: { ...browserHeaders, cookie: sessionCookie! } });
    expect(mine.status).toBe(200);
    expect(JSON.parse(mine.body).data.items).toEqual([expect.objectContaining({ slug: paths[0]!.slug })]);
  });

  it('proxies mini project discovery and checklist progress', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { ...browserHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `project-proxy-${Date.now()}@example.test`, password: 'Project Proxy!9',
        displayName: 'Project Proxy', acceptTerms: true,
      }),
    });
    expect(registration.status).toBe(201);
    const sessionCookie = registration.headers['set-cookie']?.[0]?.split(';')[0];

    const list = await request(proxyPort, '/api/public/courses/python-temelleri/projects', { headers: browserHeaders });
    expect(list.status).toBe(200);
    const projects = JSON.parse(list.body).data.items as { id: string; slug: string; checklist: string[] }[];
    expect(projects).toHaveLength(3);
    expect(projects[0]!.checklist.length).toBeGreaterThanOrEqual(4);

    const detail = await request(proxyPort, `/api/public/projects/${projects[0]!.slug}`, { headers: browserHeaders });
    expect(detail.status).toBe(200);
    expect(JSON.parse(detail.body).data.solutionCode.length).toBeGreaterThan(5);

    const progress = await request(proxyPort, `/api/projects/${projects[0]!.id}/progress`, {
      method: 'PUT',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ checkedIndexes: [0, 1], completed: false }),
    });
    expect(progress.status).toBe(200);
    expect(JSON.parse(progress.body).data).toMatchObject({ checkedIndexes: [0, 1], completed: false });

    const mine = await request(proxyPort, '/api/me/projects', { headers: { ...browserHeaders, cookie: sessionCookie! } });
    expect(mine.status).toBe(200);
    expect(JSON.parse(mine.body).data.items).toHaveLength(1);

    const guestWrite = await request(proxyPort, `/api/projects/${projects[0]!.id}/progress`, {
      method: 'PUT',
      headers: { ...browserHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ checkedIndexes: [0], completed: false }),
    });
    expect(guestWrite.status).toBe(401);
  });

  it('proxies quiz history and learner content reports', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { ...browserHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `history-proxy-${Date.now()}@example.test`, password: 'History Proxy!9',
        displayName: 'History Proxy', acceptTerms: true,
      }),
    });
    expect(registration.status).toBe(201);
    const sessionCookie = registration.headers['set-cookie']?.[0]?.split(';')[0];

    const history = await request(proxyPort, '/api/me/quiz-attempts', {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(history.status).toBe(200);
    expect(JSON.parse(history.body).data.items).toEqual([]);

    const report = await request(proxyPort, '/api/content-reports', {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ category: 'typo', message: 'Ders metninde bir yazım hatası var.' }),
    });
    expect(report.status).toBe(201);
    expect(JSON.parse(report.body).data).toMatchObject({ status: 'open' });
  });

  it('proxies the quiz read, submission, receipt, and the same-transaction lesson completion', async () => {
    const browserHeaders = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const registration = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { ...browserHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `proxy-quiz-${Date.now()}@example.test`, password: 'Proxy Quiz Password!87',
        displayName: 'Proxy Quiz Student', acceptTerms: true,
      }),
    });
    expect(registration.status).toBe(201);
    const sessionCookie = registration.headers['set-cookie']?.[0]?.split(';')[0];
    expect(sessionCookie).toBeDefined();

    const guestRead = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}`, {
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'same-origin' },
    });
    expect(guestRead.status).toBe(401);

    const enrollment = await request(proxyPort, `/api/courses/${PYTHON_COURSE}/enroll`, {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({ operationId: 'proxy-quiz-enroll-0001' }),
    });
    expect(enrollment.status).toBe(200);

    const definition = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}`, {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(definition.status).toBe(200);
    expect(definition.body).not.toMatch(/is_correct|isCorrect|match_key|matchKey|acceptedAnswers|payload_json/i);
    const detail = JSON.parse(definition.body).data as {
      quiz: { id: string; version: number; questionCount: number };
      questions: { id: string; type: string }[];
    };
    expect(detail.quiz).toMatchObject({ id: PYTHON_QUIZ, version: 1, questionCount: 4 });
    expect(detail.questions.length).toBeGreaterThan(0);

    const answers = await correctQuizAnswers(databasePath, PYTHON_QUIZ);
    const submission = {
      operationId: 'proxy-quiz-attempt-0001',
      quizVersion: 1,
      requestHash: computeQuizRequestHash({ quizId: PYTHON_QUIZ, quizVersion: 1, answers }),
      answers,
    };
    const graded = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}/attempts`, {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify(submission),
    });
    expect(graded.status).toBe(200);
    const receipt = JSON.parse(graded.body).data.receipt as {
      clientAttemptId: string; percent: number; passed: boolean; lessonCompleted: boolean; xpAwarded: number;
    };
    expect(receipt).toMatchObject({
      clientAttemptId: 'proxy-quiz-attempt-0001', percent: 100, passed: true, lessonCompleted: true, xpAwarded: 25,
    });

    const replay = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}/attempts`, {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify(submission),
    });
    expect(replay.status).toBe(200);
    expect(JSON.parse(replay.body).data.receipt.percent).toBe(100);

    const storedReceipt = await request(proxyPort, '/api/quiz-attempts/proxy-quiz-attempt-0001', {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(storedReceipt.status).toBe(200);
    expect(JSON.parse(storedReceipt.body).data).toMatchObject({
      clientAttemptId: 'proxy-quiz-attempt-0001', percent: 100, passed: true, lessonCompleted: true,
    });

    // Wrong-answer practice: isolated attempt, no completion/XP, hidden from graded history.
    const practiceQuestionId = detail.questions[0]!.id;
    const practiceAnswers = { [practiceQuestionId]: answers[practiceQuestionId]! };
    const practice = await request(proxyPort, '/api/quizzes/' + PYTHON_QUIZ + '/practice-attempts', {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({
        operationId: 'proxy-quiz-practice-0001',
        quizVersion: 1,
        requestHash: computeQuizRequestHash({ quizId: PYTHON_QUIZ, quizVersion: 1, answers: practiceAnswers }),
        answers: practiceAnswers,
        questionIds: [practiceQuestionId],
      }),
    });
    expect(practice.status).toBe(200);
    const practiceReceipt = JSON.parse(practice.body).data.receipt as {
      percent: number; lessonCompleted: boolean; xpAwarded: number; outcomes: { questionId: string }[];
    };
    expect(practiceReceipt).toMatchObject({ percent: 100, lessonCompleted: false, xpAwarded: 0 });
    expect(practiceReceipt.outcomes).toHaveLength(1);
    expect(practiceReceipt.outcomes[0]!.questionId).toBe(practiceQuestionId);

    const history = await request(proxyPort, '/api/me/quiz-attempts', {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(history.status).toBe(200);
    const historyItems = JSON.parse(history.body).data.items as { attemptId: string }[];
    expect(historyItems.map((item) => item.attemptId)).toEqual(['proxy-quiz-attempt-0001']);

    const stalePractice = await request(proxyPort, '/api/quizzes/' + PYTHON_QUIZ + '/practice-attempts', {
      method: 'POST',
      headers: { ...browserHeaders, cookie: sessionCookie!, 'content-type': 'application/json' },
      body: JSON.stringify({
        operationId: 'proxy-quiz-practice-0002',
        quizVersion: 1,
        requestHash: computeQuizRequestHash({ quizId: PYTHON_QUIZ, quizVersion: 1, answers: practiceAnswers }),
        answers: practiceAnswers,
        questionIds: ['question-missing-from-current-revision'],
      }),
    });
    expect(stalePractice.status).toBe(409);

    const progress = await request(proxyPort, `/api/courses/${PYTHON_COURSE}/progress`, {
      headers: { ...browserHeaders, cookie: sessionCookie! },
    });
    expect(progress.status).toBe(200);
    expect(JSON.parse(progress.body).data.items).toContainEqual(
      expect.objectContaining({ lessonId: PYTHON_QUIZ_LESSON, completed: true, completedPercent: 100 }),
    );
  }, 30000);

  it('rejects non-local Host, foreign/missing Origin metadata, methods, query strings, and bodies', async () => {
    const foreignHost = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `attacker.test:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
    });
    expect(foreignHost.status).toBe(400);
    expect(JSON.parse(foreignHost.body).error.code).toBe('INVALID_HOST');

    const foreignOrigin = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `localhost:${proxyPort}`, origin: 'https://attacker.test', 'sec-fetch-site': 'cross-site' },
    });
    expect(foreignOrigin.status).toBe(403);

    const missingCrossSiteOrigin = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'cross-site' },
    });
    expect(missingCrossSiteOrigin.status).toBe(403);

    const post = await request(proxyPort, '/api/public/catalog', {
      method: 'POST', headers: { host: `localhost:${proxyPort}`, origin: webOrigin },
    });
    expect(post.status).toBe(405);

    const unsafeWrite = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'blocked@example.test', password: 'Password!123', displayName: 'Blocked', acceptTerms: true }),
    });
    expect(unsafeWrite.status).toBe(403);

    const crossSiteWrite = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'blocked@example.test', password: 'Password!123', displayName: 'Blocked', acceptTerms: true }),
    });
    expect(crossSiteWrite.status).toBe(403);

    const missingFetchMetadata = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'blocked@example.test', password: 'Password!123', displayName: 'Blocked', acceptTerms: true }),
    });
    expect(missingFetchMetadata.status).toBe(403);

    const wrongMethod = await request(proxyPort, '/api/auth/register', {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
    });
    expect(wrongMethod.status).toBe(405);

    const unknownApi = await request(proxyPort, '/api/admin/export', {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
    });
    expect(unknownApi.status).toBe(404);

    const encodedId = await request(proxyPort, '/api/courses/course%2Fother/progress', {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
    });
    expect(encodedId.status).toBe(404);

    const head = await request(proxyPort, '/api/public/catalog', {
      method: 'HEAD', headers: { host: `localhost:${proxyPort}`, origin: webOrigin },
    });
    expect(head.status).toBe(405);

    const query = await request(proxyPort, '/api/public/catalog?sql=select', {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin },
    });
    expect(query.status).toBe(400);

    const body = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'content-length': '1' }, body: 'x',
    });
    expect(body.status).toBe(400);

    const oversizedBody = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'large@example.test', password: 'x'.repeat(17 * 1024) }),
    });
    expect(oversizedBody.status).toBe(413);

    const wrongContentType = await request(proxyPort, '/api/auth/register', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' },
      body: '{}',
    });
    expect(wrongContentType.status).toBe(415);

    const logoutWithBody = await request(proxyPort, '/api/auth/logout', {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' },
      body: '{}',
    });
    expect(logoutWithBody.status).toBe(400);

    const sameOriginGet = { host: `localhost:${proxyPort}`, origin: webOrigin, 'sec-fetch-site': 'same-origin' };
    const quizList = await request(proxyPort, '/api/quizzes', { headers: sameOriginGet });
    expect(quizList.status).toBe(404);

    const quizNested = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}/attempts/extra`, { headers: sameOriginGet });
    expect(quizNested.status).toBe(404);

    const encodedQuizId = await request(proxyPort, '/api/quizzes/quiz%2Fbeun', { headers: sameOriginGet });
    expect(encodedQuizId.status).toBe(404);

    const traversalAttemptId = await request(proxyPort, '/api/quiz-attempts/..%2F..%2Fauth', { headers: sameOriginGet });
    expect(traversalAttemptId.status).toBe(404);

    const shortAttemptId = await request(proxyPort, '/api/quiz-attempts/short', { headers: sameOriginGet });
    expect(shortAttemptId.status).toBe(404);

    const quizReadWithQuery = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}?sql=select`, { headers: sameOriginGet });
    expect(quizReadWithQuery.status).toBe(400);

    const getQuizAttempts = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}/attempts`, { headers: sameOriginGet });
    expect(getQuizAttempts.status).toBe(405);
    expect(getQuizAttempts.headers.allow).toBe('POST');

    const postQuizRead = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}`, { method: 'POST', headers: sameOriginGet });
    expect(postQuizRead.status).toBe(405);
    expect(postQuizRead.headers.allow).toBe('GET');

    const postReceipt = await request(proxyPort, '/api/quiz-attempts/proxy-quiz-attempt-0001', {
      method: 'POST', headers: sameOriginGet,
    });
    expect(postReceipt.status).toBe(405);

    const quizWriteWithoutFetchMetadata = await request(proxyPort, `/api/quizzes/${PYTHON_QUIZ}/attempts`, {
      method: 'POST',
      headers: { host: `localhost:${proxyPort}`, origin: webOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ operationId: 'proxy-quiz-attempt-0001' }),
    });
    expect(quizWriteWithoutFetchMetadata.status).toBe(403);
  });

  it('passes unrelated Metro paths through and reports a safe 503 when the loopback authority is down', async () => {
    const passthrough = await request(proxyPort, '/index.bundle?platform=web');
    expect(passthrough.status).toBe(404);
    expect(passthrough.body).toBe('Metro passthrough');

    await authorityServer.closeAsync();
    const unavailable = await request(proxyPort, '/api/public/catalog', {
      headers: { host: `localhost:${proxyPort}`, 'sec-fetch-site': 'same-origin' },
    });
    expect(unavailable.status).toBe(503);
    expect(JSON.parse(unavailable.body).error.code).toBe('LOCAL_AUTHORITY_UNAVAILABLE');
    expect(unavailable.body).not.toContain('127.0.0.1');
  });

  it('returns a bounded safe 503 when the fixed upstream accepts but does not respond', async () => {
    const slowAuthority = http.createServer(() => undefined);
    const slowAuthorityPort = await reserveLoopbackPort();
    const slowProxyPort = await reserveLoopbackPort();
    const slowWebOrigin = `http://localhost:${slowProxyPort}`;
    const slowProxyMiddleware = createLocalAuthorityProxyMiddleware({
      authorityPort: slowAuthorityPort, webOrigin: slowWebOrigin, timeoutMs: 50,
    });
    const slowProxy = http.createServer((incomingRequest, response) => {
      slowProxyMiddleware(incomingRequest, response, () => response.writeHead(404).end());
    });

    try {
      await new Promise<void>((resolve, reject) => {
        slowAuthority.once('error', reject);
        slowAuthority.listen(slowAuthorityPort, '127.0.0.1', resolve);
      });
      await new Promise<void>((resolve, reject) => {
        slowProxy.once('error', reject);
        slowProxy.listen(slowProxyPort, '127.0.0.1', resolve);
      });
      const response = await request(slowProxyPort, '/api/auth/session', {
        headers: { host: `localhost:${slowProxyPort}`, origin: slowWebOrigin, 'sec-fetch-site': 'same-origin' },
      });
      expect(response.status).toBe(503);
      expect(JSON.parse(response.body).error.code).toBe('LOCAL_AUTHORITY_UNAVAILABLE');
      expect(response.body).not.toContain(String(slowAuthorityPort));
    } finally {
      if (slowProxy.listening) await new Promise<void>((resolve, reject) => slowProxy.close((error) => error ? reject(error) : resolve()));
      if (slowAuthority.listening) await new Promise<void>((resolve, reject) => slowAuthority.close((error) => error ? reject(error) : resolve()));
    }
  });
});
