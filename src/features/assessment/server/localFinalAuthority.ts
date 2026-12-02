import { AppError } from '../../../contracts/errors';
import type {
  FinalAssessmentDetailDto,
  FinalAssessmentSummaryDto,
  FinalAttemptReceiptDto,
  FinalAttemptSummaryDto,
  QuestionGradingOutcome,
  QuizAnswerPayload,
  QuizDetailDto,
} from '../../../contracts/models';
import { syncCourseCompletion } from '../../../storage/authority/database';
import type { LocalAuthorityDatabase, LocalQuizResult } from '../../../storage/authority/database';
import type { SqliteExecutor } from '../../../storage/sqlite/driver';
import {
  canonicalizeAnswersMap,
  computeQuizRequestHash,
  toCanonicalJson,
} from '../domain/canonicalHash';
import { validateQuizSubmissionAnswers } from '../domain/questionValidator';
import {
  gradeAttempt,
  parsePayload,
  publicQuestion,
  type PrivateOptionRow,
  type QuestionRow,
  type QuizBundle,
} from './localQuizAuthority';

interface FinalRow extends Record<string, unknown> {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  final_version: number;
  pass_percent: number;
  time_limit_seconds: number | null;
  published: number;
}

interface FinalQuestionRow extends Record<string, unknown> {
  id: string;
  final_id: string;
  type: QuestionRow['type'];
  prompt: string;
  payload_json: string;
  points: number;
  position: number;
}

interface FinalPrivateOptionRow extends Record<string, unknown> {
  id: string;
  question_id: string;
  label: string;
  is_correct: number;
  match_key: string | null;
  position: number;
}

interface FinalBundle {
  readonly final: FinalRow;
  readonly bundle: QuizBundle;
  readonly summary: FinalAssessmentSummaryDto;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finalError(
  code: 'VALIDATION' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND',
  messageKey: string,
  safeMessage: string,
  causeCode: string,
): AppError {
  return new AppError({ code, messageKey, safeMessage, retryable: false, causeCode });
}

function buildSummary(final: FinalRow, questionCount: number): FinalAssessmentSummaryDto {
  return {
    id: final.id,
    courseId: final.course_id,
    title: final.title,
    description: final.description,
    version: final.final_version,
    questionCount,
    timeLimitSeconds: final.time_limit_seconds,
    passPercent: final.pass_percent,
  };
}

async function loadFinalBundle(tx: SqliteExecutor, finalId: string): Promise<FinalBundle | null> {
  const final = await tx.get<FinalRow>(
    `SELECT f.id, f.course_id, f.title, f.description, f.final_version, f.pass_percent, f.time_limit_seconds, f.published
     FROM local_course_finals f JOIN local_courses c ON c.id = f.course_id
     WHERE f.id = ? AND f.published = 1 AND c.published = 1`,
    [finalId],
  );
  if (!final) return null;
  return bundleFromRow(tx, final);
}

async function bundleFromRow(tx: SqliteExecutor, final: FinalRow): Promise<FinalBundle> {
  const questions = await tx.all<FinalQuestionRow>(
    `SELECT id, final_id, type, prompt, payload_json, points, position
     FROM local_final_questions WHERE final_id = ? ORDER BY position`,
    [final.id],
  );
  const options = await tx.all<FinalPrivateOptionRow>(
    `SELECT a.id, a.question_id, a.label, a.is_correct, a.match_key, a.position
     FROM local_private_final_answers a JOIN local_final_questions q ON q.id = a.question_id
     WHERE q.final_id = ? ORDER BY a.question_id, a.position`,
    [final.id],
  );
  const details = await tx.all<{ question_id: string; explanation: string } & Record<string, unknown>>(
    `SELECT d.question_id, d.explanation
     FROM local_private_final_details d JOIN local_final_questions q ON q.id = d.question_id
     WHERE q.final_id = ?`,
    [final.id],
  );
  const optionsByQuestion = new Map<string, PrivateOptionRow[]>();
  for (const option of options) {
    const list = optionsByQuestion.get(option.question_id) ?? [];
    list.push(option as PrivateOptionRow);
    optionsByQuestion.set(option.question_id, list);
  }
  const questionRows: QuestionRow[] = questions.map((row) => ({
    id: row.id,
    quiz_id: final.id,
    type: row.type,
    prompt: row.prompt,
    payload_json: row.payload_json,
    points: row.points,
    position: row.position,
  }));
  return {
    final,
    summary: buildSummary(final, questions.length),
    bundle: {
      quiz: {
        id: final.id,
        lesson_id: '',
        course_id: final.course_id,
        title: final.title,
        description: final.description,
        quiz_version: final.final_version,
        pass_percent: final.pass_percent,
        xp_reward: 0,
        position: 1,
        time_limit_seconds: final.time_limit_seconds,
      },
      questions: questionRows,
      optionsByQuestion,
      explanations: new Map(details.map((row) => [row.question_id, row.explanation])),
    },
  };
}

function buildDetail(loaded: FinalBundle): FinalAssessmentDetailDto {
  const questions = loaded.bundle.questions.map((row) =>
    publicQuestion(row, loaded.summary.version, loaded.bundle.optionsByQuestion.get(row.id) ?? [], parsePayload(row.payload_json)),
  );
  return { final: loaded.summary, questions };
}

/** Published course final for an enrolled learner; null when the course has no published final. */
export async function readLocalCourseFinal(tx: SqliteExecutor, courseId: string): Promise<FinalAssessmentDetailDto | null> {
  const final = await tx.get<FinalRow>(
    `SELECT f.id, f.course_id, f.title, f.description, f.final_version, f.pass_percent, f.time_limit_seconds, f.published
     FROM local_course_finals f JOIN local_courses c ON c.id = f.course_id
     WHERE f.course_id = ? AND f.published = 1 AND c.published = 1`,
    [courseId],
  );
  if (!final) return null;
  return buildDetail(await bundleFromRow(tx, final));
}

export async function readLocalFinalDefinition(tx: SqliteExecutor, finalId: string): Promise<FinalAssessmentDetailDto | null> {
  const loaded = await loadFinalBundle(tx, finalId);
  return loaded ? buildDetail(loaded) : null;
}

function parseStoredOutcomes(review: readonly unknown[]): readonly QuestionGradingOutcome[] {
  return review.flatMap((raw) => {
    if (!isRecord(raw)) return [];
    if (typeof raw.questionId !== 'string' || typeof raw.correct !== 'boolean' ||
        typeof raw.pointsAwarded !== 'number' || typeof raw.maxPoints !== 'number') return [];
    return [{
      questionId: raw.questionId,
      correct: raw.correct,
      pointsAwarded: raw.pointsAwarded,
      maxPoints: raw.maxPoints,
      explanation: typeof raw.explanation === 'string' ? raw.explanation : null,
    }];
  });
}

interface StoredAttemptRow extends Record<string, unknown> {
  id: string;
  final_id: string;
  final_version: number;
  answers_json: string;
  result_json: string;
  submitted_at: string;
}

function receiptFromRow(row: StoredAttemptRow, profileId: string, passPercent: number, requestHash: string, clientAttemptId: string): FinalAttemptReceiptDto {
  let result: unknown;
  try {
    result = JSON.parse(row.result_json);
  } catch {
    throw new Error('Stored final attempt is not valid JSON.');
  }
  if (!isRecord(result) || typeof result.earnedPoints !== 'number' || typeof result.totalPoints !== 'number' ||
      typeof result.percent !== 'number' || typeof result.passed !== 'boolean' || !Array.isArray(result.review)) {
    throw new Error('Stored final result has an invalid shape.');
  }
  return {
    attemptId: row.id,
    clientAttemptId,
    finalId: row.final_id,
    finalVersion: row.final_version,
    accountId: profileId,
    requestHash,
    score: result.earnedPoints,
    maxScore: result.totalPoints,
    percent: result.percent,
    passPercent,
    passed: result.passed,
    verifiedAt: row.submitted_at,
    outcomes: parseStoredOutcomes(result.review),
  };
}

/** Graded course final; practice and module-quiz attempts never satisfy it. Idempotent per operation id. */
export async function submitLocalFinalAttempt(input: {
  readonly authority: LocalAuthorityDatabase;
  readonly tx: SqliteExecutor;
  readonly profileId: string;
  readonly finalId: string;
  readonly clientAttemptId: string;
  readonly finalVersion: number;
  readonly requestHash: string;
  readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
}): Promise<FinalAttemptReceiptDto> {
  const loaded = await loadFinalBundle(input.tx, input.finalId);
  if (!loaded) throw finalError('NOT_FOUND', 'final.notFound', 'Final değerlendirmesi bulunamadı.', 'final_not_found');
  if (loaded.summary.version !== input.finalVersion) {
    throw finalError('CONFLICT', 'final.versionMismatch', 'Final sürümü değişti. Sayfayı yenileyip yeniden başlayın.', 'final_version_mismatch');
  }
  const enrollment = await input.tx.get(
    "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')",
    [input.profileId, loaded.final.course_id],
  );
  if (!enrollment) {
    throw finalError('FORBIDDEN', 'final.enrollmentRequired', 'Finale katılmak için kurs kaydı gerekli.', 'enrollment_required');
  }

  const detail: QuizDetailDto = {
    quiz: {
      id: loaded.final.id,
      lessonId: null,
      courseId: loaded.final.course_id,
      title: loaded.final.title,
      description: loaded.final.description,
      version: loaded.final.final_version,
      questionCount: loaded.summary.questionCount,
      timeLimitSeconds: loaded.final.time_limit_seconds,
      passPercent: loaded.final.pass_percent,
      xpReward: 0,
      position: 1,
    },
    questions: buildDetail(loaded).questions,
  };
  const validated = validateQuizSubmissionAnswers(detail, input.answers);
  if (!validated.ok) throw validated.error;
  const canonicalAnswers = canonicalizeAnswersMap(validated.data);
  const expectedHash = computeQuizRequestHash({
    quizId: input.finalId,
    quizVersion: input.finalVersion,
    answers: canonicalAnswers,
  });
  if (expectedHash !== input.requestHash) {
    throw finalError('VALIDATION', 'final.hashMismatch', 'Final gönderim özeti doğrulanamadı.', 'payload_mismatch');
  }

  const replay = await input.tx.get<StoredAttemptRow>(
    `SELECT id, final_id, final_version, answers_json, result_json, submitted_at
     FROM local_final_attempts WHERE profile_id = ? AND operation_id = ?`,
    [input.profileId, input.clientAttemptId],
  );
  if (replay) {
    if (replay.final_id !== input.finalId || replay.final_version !== input.finalVersion) {
      throw finalError('CONFLICT', 'final.attemptConflict', 'Bu deneme farklı bir final sürümüyle kayıtlı.', 'attempt_identity_mismatch');
    }
    return receiptFromRow(replay, input.profileId, loaded.final.pass_percent, expectedHash, input.clientAttemptId);
  }

  const grading = gradeAttempt(loaded.bundle, canonicalAnswers);
  const result: LocalQuizResult = {
    earnedPoints: grading.earnedPoints,
    totalPoints: grading.totalPoints,
    percent: grading.percent,
    passed: grading.passed,
    review: grading.outcomes,
  };
  const attemptId = `final-attempt-${input.clientAttemptId}`;
  const submittedAt = new Date().toISOString();
  await input.tx.run(
    `INSERT INTO local_final_attempts
       (id, profile_id, final_id, final_version, operation_id, answers_json, result_json, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [attemptId, input.profileId, input.finalId, input.finalVersion, input.clientAttemptId, toCanonicalJson(canonicalAnswers), JSON.stringify(result), submittedAt],
  );
  if (result.passed) {
    await syncCourseCompletion(input.tx, input.profileId, loaded.final.course_id, submittedAt);
  }
  return {
    attemptId,
    clientAttemptId: input.clientAttemptId,
    finalId: input.finalId,
    finalVersion: input.finalVersion,
    accountId: input.profileId,
    requestHash: expectedHash,
    score: result.earnedPoints,
    maxScore: result.totalPoints,
    percent: result.percent,
    passPercent: loaded.final.pass_percent,
    passed: result.passed,
    verifiedAt: submittedAt,
    outcomes: parseStoredOutcomes(result.review),
  };
}

/** Reads the session owner's own final attempt by client attempt id; other profiles never resolve. */
export async function readLocalFinalAttemptReceipt(
  tx: SqliteExecutor,
  profileId: string,
  clientAttemptId: string,
): Promise<FinalAttemptReceiptDto | null> {
  const row = await tx.get<StoredAttemptRow & { pass_percent: number; answers_json: string }>(
    `SELECT a.id, a.final_id, a.final_version, a.answers_json, a.result_json, a.submitted_at, f.pass_percent
     FROM local_final_attempts a JOIN local_course_finals f ON f.id = a.final_id
     WHERE a.profile_id = ? AND a.operation_id = ?`,
    [profileId, clientAttemptId],
  );
  if (!row) return null;
  let answers: Record<string, QuizAnswerPayload>;
  try {
    answers = JSON.parse(row.answers_json) as Record<string, QuizAnswerPayload>;
  } catch {
    throw new Error('Stored final attempt answers are not valid JSON.');
  }
  const requestHash = computeQuizRequestHash({ quizId: row.final_id, quizVersion: row.final_version, answers });
  return receiptFromRow(row, profileId, row.pass_percent, requestHash, clientAttemptId);
}

/** Attempt history for the learner, newest first. Includes failed attempts so retakes stay honest. */
export async function listLocalFinalAttempts(
  tx: SqliteExecutor,
  profileId: string,
  limit = 50,
): Promise<readonly FinalAttemptSummaryDto[]> {
  const rows = await tx.all<{
    id: string; final_id: string; course_id: string; title: string; percent: number; passed: number; submitted_at: string;
  } & Record<string, unknown>>(
    `SELECT a.id, a.final_id, f.course_id, f.title,
            CAST(json_extract(a.result_json, '$.percent') AS INTEGER) AS percent,
            CAST(json_extract(a.result_json, '$.passed') AS INTEGER) AS passed,
            a.submitted_at
     FROM local_final_attempts a JOIN local_course_finals f ON f.id = a.final_id
     WHERE a.profile_id = ?
     ORDER BY a.submitted_at DESC
     LIMIT ?`,
    [profileId, Math.min(Math.max(1, Math.trunc(limit)), 200)],
  );
  return rows.map((row) => ({
    attemptId: row.id,
    finalId: row.final_id,
    courseId: row.course_id,
    title: row.title,
    percent: row.percent,
    passed: row.passed === 1,
    submittedAt: row.submitted_at,
  }));
}
