import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AddressInfo } from 'node:net';
import { request as httpRequest } from 'node:http';
import type { QuizAnswerPayload } from '@/contracts/models';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';
import { LocalAssessmentHttpRepository } from '@/features/assessment/data/localAssessmentHttpRepository';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { LocalCatalogHttpRepository } from '@/features/courses/data/localCatalogHttpRepository';
import { LocalCurriculumService } from '@/features/learning/data/localCurriculumService';
import { LocalLearningHttpRepository } from '@/features/learning/data/localLearningHttpRepository';
import { startLocalAuthorityServer, type LocalAuthorityServer } from '../../scripts/local-authority-server';

const ORIGIN = 'http://localhost:8081';
const PYTHON_COURSE = 'course-beun-python-101';
const WEB_COURSE = 'course-beun-web-101';
const READING_LESSON = 'lesson-beun-python-m1-l1';
const PYTHON_QUIZ_LESSON = 'lesson-beun-python-m1-l2';
const PY_M1 = 'quiz-beun-python-m1';
const PY_M3 = 'quiz-beun-python-m3';
const WEB_M1 = 'quiz-beun-web-m1';
const CSRF_HEADERS = { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' };

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

type QuizQuestionType = 'single' | 'multiple' | 'boolean' | 'fill' | 'ordering' | 'matching' | 'image';
type KeyQuestion = { id: string; quiz_id: string; type: QuizQuestionType; points: number; payload_json: string };
type KeyOption = { id: string; question_id: string; label: string; is_correct: number; match_key: string | null; position: number };
type QuizKeys = { questions: KeyQuestion[]; options: KeyOption[] };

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

function json(method: string, value: unknown, cookie?: string) {
  return { method, headers: { ...CSRF_HEADERS, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(value) };
}

function cookieFrom(response: { headers: import('node:http').IncomingHttpHeaders }): string {
  const setCookie = response.headers['set-cookie']?.[0];
  if (!setCookie) throw new Error('Expected a session cookie');
  return setCookie.split(';', 1)[0]!;
}

async function register(port: number, email: string, displayName: string): Promise<{ cookie: string; profileId: string }> {
  const response = await request(port, '/api/auth/register', json('POST', {
    email, password: `long-test-password-${email}`, displayName, acceptTerms: true,
  }));
  expect(response.status).toBe(201);
  const data = JSON.parse(response.body).data as { profile: { id: string } };
  expect(typeof data.profile.id).toBe('string');
  return { cookie: cookieFrom(response), profileId: data.profile.id };
}

async function enroll(port: number, cookie: string, courseId: string, operationId: string): Promise<void> {
  const response = await request(port, `/api/courses/${courseId}/enroll`, json('POST', { operationId }, cookie));
  expect(response.status).toBe(200);
}

async function loadQuizKeys(databasePath: string): Promise<QuizKeys> {
  const db = await NodeSqliteDriver.open(databasePath);
  try {
    const questions = await db.all<KeyQuestion>(
      'SELECT id, quiz_id, type, points, payload_json FROM local_questions ORDER BY quiz_id, position',
    );
    const options = await db.all<KeyOption>(
      'SELECT id, question_id, label, is_correct, match_key, position FROM local_private_answers ORDER BY question_id, position',
    );
    return { questions: [...questions], options: [...options] };
  } finally {
    await db.close();
  }
}

function questionsOf(keys: QuizKeys, quizId: string): KeyQuestion[] {
  return keys.questions.filter((question) => question.quiz_id === quizId);
}

function optionsOf(keys: QuizKeys, questionId: string): KeyOption[] {
  return keys.options.filter((option) => option.question_id === questionId);
}

function correctAnswers(keys: QuizKeys, quizId: string): Record<string, QuizAnswerPayload> {
  const answers: Record<string, QuizAnswerPayload> = {};
  for (const question of questionsOf(keys, quizId)) {
    const options = optionsOf(keys, question.id);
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
}

function hashFor(quizId: string, quizVersion: number, answers: Readonly<Record<string, QuizAnswerPayload>>): string {
  return computeQuizRequestHash({ quizId, quizVersion, answers });
}

function submit(port: number, quizId: string, cookie: string | undefined, operationId: string,
  answers: Readonly<Record<string, QuizAnswerPayload>>, quizVersion = 1, requestHash?: string) {
  return request(port, `/api/quizzes/${quizId}/attempts`, json('POST', {
    operationId,
    quizVersion,
    requestHash: requestHash ?? hashFor(quizId, quizVersion, answers),
    answers,
  }, cookie));
}

async function attemptCount(databasePath: string): Promise<number> {
  const db = await NodeSqliteDriver.open(databasePath);
  try {
    const row = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quiz_attempts');
    return row?.count ?? 0;
  } finally {
    await db.close();
  }
}

async function progressFor(databasePath: string): Promise<{ completed: number; completed_percent: number } | null> {
  const db = await NodeSqliteDriver.open(databasePath);
  try {
    return await db.get<{ completed: number; completed_percent: number }>(
      'SELECT completed, completed_percent FROM local_lesson_progress WHERE lesson_id = ?',
      [PYTHON_QUIZ_LESSON],
    );
  } finally {
    await db.close();
  }
}

function authedFetcher(cookie: string): FetchLike {
  return async (input, init = {}) => {
    const url = new URL(String(input));
    const headers: Record<string, string> = { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' };
    if (cookie) headers.Cookie = cookie;
    const provided = init.headers as Record<string, string> | undefined;
    if (provided) for (const [key, value] of Object.entries(provided)) headers[key] = value;
    const result = await request(Number(url.port), url.pathname, {
      method: init.method ?? 'GET',
      headers,
      body: typeof init.body === 'string' ? init.body : undefined,
    });
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () => result.body,
      json: async () => JSON.parse(result.body),
      headers: new Headers(result.headers as Record<string, string>),
    } as unknown as Response;
  };
}

describe('local quiz authority (7 types, idempotency, authorization)', () => {
  let directory: string;
  let databasePath: string;
  let server: LocalAuthorityServer;
  let port: number;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'beun-quiz-loopback-'));
    databasePath = join(directory, 'authority.db');
    server = await startLocalAuthorityServer({ databasePath, port: 0, allowedOrigins: [ORIGIN] });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await server.closeAsync();
    await rm(directory, { recursive: true, force: true });
  });

  it('serves the public quiz definition without answer keys and rejects unauthorized reads', async () => {
    const studentA = await register(port, 'quiz-a@example.test', 'Quiz A');
    const studentB = await register(port, 'quiz-b@example.test', 'Quiz B');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'quiz-enroll-a-0001');

    const guest = await request(port, `/api/quizzes/${PY_M1}`, { headers: { Origin: ORIGIN } });
    expect(guest.status).toBe(401);
    const stranger = await request(port, `/api/quizzes/${PY_M1}`, { headers: { Origin: ORIGIN, Cookie: studentB.cookie } });
    expect(stranger.status).toBe(403);
    const missing = await request(port, '/api/quizzes/quiz-missing-0001', { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(missing.status).toBe(404);

    const definition = await request(port, `/api/quizzes/${PY_M1}`, { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(definition.status).toBe(200);
    expect(definition.body).not.toMatch(/is_correct|isCorrect|match_key|matchKey|correctExplanation|distractor|acceptedAnswers|payload_json/i);
    expect(definition.body).not.toContain('ao-beun-python-m1-q4-1');
    const detail = JSON.parse(definition.body).data;
    expect(detail.quiz).toMatchObject({ id: PY_M1, courseId: PYTHON_COURSE, version: 1, passPercent: 70, questionCount: 4, lessonId: PYTHON_QUIZ_LESSON });
    expect(detail.questions.map((question: { type: string }) => question.type)).toEqual(['single', 'boolean', 'ordering', 'image']);
    const image = detail.questions[3];
    expect(image.regions).toHaveLength(3);
    expect(image).not.toHaveProperty('options');

    const definitionM3 = await request(port, `/api/quizzes/${PY_M3}`, { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    const detailM3 = JSON.parse(definitionM3.body).data;
    const fill = detailM3.questions.find((question: { type: string }) => question.type === 'fill');
    expect(fill).not.toHaveProperty('options');
    expect(Object.keys(fill).sort()).toEqual([
      'caseSensitive', 'id', 'maxLength', 'normalizationPolicyVersion', 'placeholder', 'points', 'position', 'prompt', 'quizId', 'quizVersion', 'type',
    ].sort());
    expect(detailM3.questions.find((question: { type: string }) => question.type === 'matching').targetLabels).toHaveLength(3);
  }, 30000);

  it('grades every question type, persists one attempt per operation, and marks the quiz lesson complete', async () => {
    const studentA = await register(port, 'quiz-grade@example.test', 'Quiz Grade');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'quiz-grade-enroll-0001');
    const keys = await loadQuizKeys(databasePath);

    const answersM1 = correctAnswers(keys, PY_M1);
    const first = await submit(port, PY_M1, studentA.cookie, 'attempt-python-m1-0001', answersM1);
    expect(first.status).toBe(200);
    const firstReceipt = JSON.parse(first.body).data.receipt;
    expect(firstReceipt).toMatchObject({
      clientAttemptId: 'attempt-python-m1-0001', accountId: studentA.profileId, quizId: PY_M1,
      quizVersion: 1, score: 50, maxScore: 50, percent: 100, passPercent: 70, passed: true,
      xpAwarded: 25, lessonCompleted: true,
    });
    expect(firstReceipt.outcomes).toHaveLength(4);
    expect(firstReceipt.outcomes.every((outcome: { correct: boolean; pointsAwarded: number }) => outcome.correct)).toBe(true);
    expect(typeof firstReceipt.outcomes[0].explanation).toBe('string');

    const replay = await submit(port, PY_M1, studentA.cookie, 'attempt-python-m1-0001', answersM1);
    expect(replay.status).toBe(200);
    const replayReceipt = JSON.parse(replay.body).data.receipt;
    expect(replayReceipt.attemptId).toBe(firstReceipt.attemptId);
    expect(replayReceipt.verifiedAt).toBe(firstReceipt.verifiedAt);
    expect(await attemptCount(databasePath)).toBe(1);

    const alteredAnswers = {
      ...answersM1,
      [Object.keys(answersM1)[0]!]: { type: 'single', selectedOptionId: 'ao-beun-python-m1-q1-2' },
    } as Record<string, QuizAnswerPayload>;
    const sameOperationNewPayload = await submit(port, PY_M1, studentA.cookie, 'attempt-python-m1-0001', alteredAnswers);
    expect(sameOperationNewPayload.status).toBe(409);
    expect(JSON.parse(sameOperationNewPayload.body).error.code).toBe('CONFLICT');
    expect(await attemptCount(databasePath)).toBe(1);

    expect(await progressFor(databasePath)).toMatchObject({ completed: 1, completed_percent: 100 });
    const courseProgress = await request(port, `/api/courses/${PYTHON_COURSE}/progress`, { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(JSON.parse(courseProgress.body).data.items).toContainEqual(
      expect.objectContaining({ lessonId: PYTHON_QUIZ_LESSON, completed: true, completedPercent: 100 }),
    );

    const answersM3 = correctAnswers(keys, PY_M3);
    const third = await submit(port, PY_M3, studentA.cookie, 'attempt-python-m3-0001', answersM3);
    expect(third.status).toBe(200);
    expect(JSON.parse(third.body).data.receipt).toMatchObject({ percent: 100, passed: true, xpAwarded: 35, score: 50 });

    const fillQuestion = questionsOf(keys, PY_M3).find((question) => question.type === 'fill');
    expect(fillQuestion).toBeDefined();
    const partialAnswers: Record<string, QuizAnswerPayload> = {
      ...answersM3,
      [fillQuestion!.id]: { type: 'fill', text: 'yanlis-yanit' },
    };
    const partial = await submit(port, PY_M3, studentA.cookie, 'attempt-python-m3-0002', partialAnswers);
    expect(partial.status).toBe(200);
    expect(JSON.parse(partial.body).data.receipt).toMatchObject({ percent: 80, passed: true, score: 40 });

    const receipt = await request(port, '/api/quiz-attempts/attempt-python-m1-0001', { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(receipt.status).toBe(200);
    expect(JSON.parse(receipt.body).data).toMatchObject({
      attemptId: firstReceipt.attemptId, clientAttemptId: 'attempt-python-m1-0001', percent: 100, passed: true,
    });
    expect(await attemptCount(databasePath)).toBe(3);
  }, 30000);

  it('enforces hash, version, answer validation, enrollment and CSRF on submission', async () => {
    const studentA = await register(port, 'quiz-guard-a@example.test', 'Guard A');
    const studentB = await register(port, 'quiz-guard-b@example.test', 'Guard B');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'quiz-guard-enroll-0001');
    const keys = await loadQuizKeys(databasePath);
    const answersM1 = correctAnswers(keys, PY_M1);

    expect((await request(port, `/api/quizzes/${PY_M1}/attempts`, json('POST', {
      operationId: 'attempt-guest-0001', quizVersion: 1, requestHash: hashFor(PY_M1, 1, answersM1), answers: answersM1,
    }))).status).toBe(401);

    const noCsrf = await request(port, `/api/quizzes/${PY_M1}/attempts`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: studentA.cookie },
      body: JSON.stringify({ operationId: 'attempt-csrf-0001', quizVersion: 1, requestHash: hashFor(PY_M1, 1, answersM1), answers: answersM1 }),
    });
    expect(noCsrf.status).toBe(403);

    expect((await submit(port, PY_M1, studentB.cookie, 'attempt-stranger-0001', answersM1)).status).toBe(403);

    const badHash = await submit(port, PY_M1, studentA.cookie, 'attempt-badhash-0001', answersM1, 1, 'a'.repeat(64));
    expect(badHash.status).toBe(400);
    expect(JSON.parse(badHash.body).error.code).toBe('VALIDATION');

    const badVersion = await submit(port, PY_M1, studentA.cookie, 'attempt-badversion-0001', answersM1, 2);
    expect(badVersion.status).toBe(409);

    const invalidAnswers = {
      ...answersM1,
      [Object.keys(answersM1)[0]!]: { type: 'single', selectedOptionId: 'option-does-not-exist' },
    } as Record<string, QuizAnswerPayload>;
    const invalid = await submit(port, PY_M1, studentA.cookie, 'attempt-invalid-0001', invalidAnswers);
    expect(invalid.status).toBe(400);

    const missingAnswer = { ...answersM1 } as Record<string, QuizAnswerPayload>;
    delete missingAnswer[Object.keys(missingAnswer)[0]!];
    expect((await submit(port, PY_M1, studentA.cookie, 'attempt-missing-0001', missingAnswer)).status).toBe(400);

    expect((await submit(port, PY_M1, studentA.cookie, 'attempt-shape-0001', { ...answersM1, extra: { type: 'single', selectedOptionId: 'x' } })).status).toBe(400);
    expect(await attemptCount(databasePath)).toBe(0);
  }, 30000);

  it('fails below the pass threshold without completing the lesson', async () => {
    const studentA = await register(port, 'quiz-fail@example.test', 'Quiz Fail');
    await enroll(port, studentA.cookie, WEB_COURSE, 'quiz-fail-enroll-0001');
    const keys = await loadQuizKeys(databasePath);
    const answers: Record<string, QuizAnswerPayload> = {};
    for (const question of questionsOf(keys, WEB_M1)) {
      const options = optionsOf(keys, question.id);
      if (question.type === 'single' || question.type === 'boolean') {
        const wrong = options.find((option) => option.is_correct === 0);
        if (!wrong) throw new Error('Expected a wrong option');
        answers[question.id] = { type: question.type, selectedOptionId: wrong.id };
      } else if (question.type === 'matching') {
        const targets = options.map((option) => option.match_key ?? '');
        const rotated = [...targets.slice(1), targets[0]!];
        answers[question.id] = {
          type: 'matching',
          pairs: Object.fromEntries(options.map((option, index) => [option.id, rotated[index]!])),
        };
      } else {
        answers[question.id] = { type: 'fill', text: 'yanlis-cvp' };
      }
    }
    const failed = await submit(port, WEB_M1, studentA.cookie, 'attempt-web-fail-0001', answers);
    expect(failed.status).toBe(200);
    expect(JSON.parse(failed.body).data.receipt).toMatchObject({ percent: 0, passed: false, xpAwarded: 0, lessonCompleted: false });
    const db = await NodeSqliteDriver.open(databasePath);
    try {
      const row = await db.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM local_lesson_progress WHERE lesson_id = ?', ['lesson-beun-web-m1-l2'],
      );
      expect(row?.count).toBe(0);
    } finally {
      await db.close();
    }
  }, 30000);

  it('serves the curriculum only to enrolled learners through the local ports', async () => {
    const studentA = await register(port, 'curriculum-a@example.test', 'Curriculum A');
    const studentB = await register(port, 'curriculum-b@example.test', 'Curriculum B');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'curriculum-enroll-0001');
    const save = await request(port, `/api/courses/${PYTHON_COURSE}/lessons/${READING_LESSON}/progress`, json('PUT', {
      operationId: 'curriculum-lesson-save-0001', completedPercent: 100, completed: true, expectedRevision: 0,
    }, studentA.cookie));
    expect(save.status).toBe(200);

    const learningA = new LocalLearningHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher(studentA.cookie) });
    const catalogA = new LocalCatalogHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher(studentA.cookie) });
    const serviceA = new LocalCurriculumService({ learning: learningA, catalog: catalogA });

    const curriculum = await serviceA.getCurriculum(PYTHON_COURSE);
    expect(curriculum.ok).toBe(true);
    if (!curriculum.ok) return;
    expect(curriculum.data.course).toMatchObject({ id: PYTHON_COURSE, slug: 'python-temelleri' });
    expect(curriculum.data.enrollment.status).toBe('active');
    expect(curriculum.data.modules).toHaveLength(3);
    expect(curriculum.data.modules.every((module) => module.lessons.length === 2)).toBe(true);
    expect(curriculum.data.completedLessonIds).toEqual([READING_LESSON]);
    expect(curriculum.data.modules[0]!.lessons[0]).toMatchObject({
      id: READING_LESSON, completed: true, completedPercent: 100, revision: 1,
    });
    expect(curriculum.data.modules[0]!.lessons[1]).toMatchObject({ completed: false, completedPercent: 0 });
    expect(curriculum.data.progress).toMatchObject({ percent: 17, completedLessons: 1, totalLessons: 6 });

    const learningB = new LocalLearningHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher(studentB.cookie) });
    const catalogB = new LocalCatalogHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher(studentB.cookie) });
    const stranger = await new LocalCurriculumService({ learning: learningB, catalog: catalogB }).getCurriculum(PYTHON_COURSE);
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.error.code).toBe('FORBIDDEN');

    const guest = await new LocalCurriculumService({
      learning: new LocalLearningHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher('') }),
      catalog: catalogA,
    }).getCurriculum(PYTHON_COURSE);
    expect(guest.ok).toBe(false);
    if (!guest.ok) expect(guest.error.code).toBe('AUTH_REQUIRED');
  }, 30000);

  it('exposes quiz metadata on the written lesson DTO without private keys', async () => {
    const studentA = await register(port, 'lesson-quiz-dto@example.test', 'Lesson Quiz DTO');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'lesson-quiz-dto-enroll-0001');

    const reading = await request(port, `/api/courses/${PYTHON_COURSE}/lessons/${READING_LESSON}`, { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(reading.status).toBe(200);
    const readingData = JSON.parse(reading.body).data;
    expect(readingData.quiz).toBeNull();

    const quizLesson = await request(port, `/api/courses/${PYTHON_COURSE}/lessons/${PYTHON_QUIZ_LESSON}`, { headers: { Origin: ORIGIN, Cookie: studentA.cookie } });
    expect(quizLesson.status).toBe(200);
    const quizData = JSON.parse(quizLesson.body).data;
    expect(quizData.quiz).toMatchObject({ id: PY_M1, passPercent: 70 });
    expect(typeof quizData.quiz.title).toBe('string');
    expect(quizData.quiz.title.length).toBeGreaterThan(0);
    expect(Object.keys(quizData.quiz).sort()).toEqual(['id', 'passPercent', 'title']);
    // In-lesson knowledge_check/predict "explanation" is public teaching feedback; private quiz keys must stay hidden.
    expect(quizLesson.body).not.toMatch(/is_correct|isCorrect|match_key|matchKey|payload_json|acceptedAnswers|correctOption|correctExplanation|distractorRationales/i);

    const learning = new LocalLearningHttpRepository({ baseUrl: `http://127.0.0.1:${port}`, fetcher: authedFetcher(studentA.cookie) });
    const quizDto = await learning.getLesson({ courseId: PYTHON_COURSE, lessonId: PYTHON_QUIZ_LESSON });
    expect(quizDto.ok).toBe(true);
    if (quizDto.ok) expect(quizDto.data.quiz).toMatchObject({ id: PY_M1, passPercent: 70 });
    const readingDto = await learning.getLesson({ courseId: PYTHON_COURSE, lessonId: READING_LESSON });
    expect(readingDto.ok).toBe(true);
    if (readingDto.ok) expect(readingDto.data.quiz).toBeNull();
  }, 30000);

  it('keeps manual completion rejected for quiz-pass lessons while a passed quiz completes them', async () => {
    const studentA = await register(port, 'quiz-lesson-complete@example.test', 'Quiz Lesson Complete');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'quiz-lesson-complete-enroll-0001');

    const manual = await request(port, `/api/courses/${PYTHON_COURSE}/lessons/${PYTHON_QUIZ_LESSON}/progress`, json('PUT', {
      operationId: 'quiz-lesson-manual-0001', completedPercent: 100, completed: true, expectedRevision: 0,
    }, studentA.cookie));
    expect(manual.status).toBe(400);
    expect(JSON.parse(manual.body).error.code).toBe('VALIDATION');
    expect(await progressFor(databasePath)).toBeNull();

    const keys = await loadQuizKeys(databasePath);
    const passed = await submit(port, PY_M1, studentA.cookie, 'quiz-lesson-pass-0001', correctAnswers(keys, PY_M1));
    expect(passed.status).toBe(200);
    expect(JSON.parse(passed.body).data.receipt).toMatchObject({ passed: true, lessonCompleted: true });
    expect(await progressFor(databasePath)).toMatchObject({ completed: 1, completed_percent: 100 });
  }, 30000);

  it('exposes the quiz lifecycle through the AssessmentRepository contract', async () => {
    const studentA = await register(port, 'quiz-repo@example.test', 'Quiz Repo');
    await enroll(port, studentA.cookie, PYTHON_COURSE, 'quiz-repo-enroll-0001');
    const keys = await loadQuizKeys(databasePath);
    const scope = new AccountScopeManager();
    scope.transitionAccount(studentA.profileId);
    const repo = new LocalAssessmentHttpRepository({
      baseUrl: `http://127.0.0.1:${port}`,
      fetcher: authedFetcher(studentA.cookie),
      accountScope: scope,
    });

    const quiz = await repo.getQuiz(PY_M1);
    expect(quiz.ok).toBe(true);
    if (!quiz.ok) return;
    expect(quiz.data.questions).toHaveLength(4);

    const answers = correctAnswers(keys, PY_M1);
    const submission = {
      accountId: studentA.profileId,
      quizId: PY_M1,
      quizVersion: 1,
      clientAttemptId: 'repo-client-attempt-0001',
      requestHash: hashFor(PY_M1, 1, answers),
      answers,
    };
    const outcome = await repo.submitQuiz(submission);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok || outcome.data.status !== 'VERIFIED') return;
    expect(outcome.data.receipt).toMatchObject({ quizId: PY_M1, percent: 100, passed: true });
    const verifiedReceipt = outcome.data.receipt;

    const replay = await repo.submitQuiz(submission);
    expect(replay.ok).toBe(true);
    if (replay.ok && replay.data.status === 'VERIFIED') {
      expect(replay.data.receipt.attemptId).toBe(verifiedReceipt.attemptId);
    }

    const receipt = await repo.readReceipt('repo-client-attempt-0001');
    expect(receipt.ok).toBe(true);
    if (receipt.ok) expect(receipt.data).toMatchObject({ clientAttemptId: 'repo-client-attempt-0001', percent: 100 });

    const draft = {
      accountId: studentA.profileId,
      quizId: PY_M1,
      quizVersion: 1,
      clientAttemptId: 'repo-draft-attempt-0001',
      state: 'DRAFT' as const,
      answers: {},
      updatedAt: new Date().toISOString(),
    };
    expect((await repo.saveDraft(draft)).ok).toBe(true);
    const loaded = await repo.loadDraft(PY_M1, 1);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.data?.clientAttemptId).toBe('repo-draft-attempt-0001');
  }, 30000);
});