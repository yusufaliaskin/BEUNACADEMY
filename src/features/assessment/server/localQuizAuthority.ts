import { AppError } from '../../../contracts/errors';
import type {
  ImageRegionPrompt,
  PublicOptionDto,
  PublicQuestionDto,
  QuizAnswerPayload,
  QuizDetailDto,
  QuizSummaryDto,
  QuestionGradingOutcome,
  VerifiedQuizReceipt,
} from '../../../contracts/models';
import { syncCourseCompletion } from '../../../storage/authority/database';
import type { LocalAuthorityDatabase, LocalQuizResult } from '../../../storage/authority/database';
import type { SqliteExecutor } from '../../../storage/sqlite/driver';
import { sanitizeMediaUri } from '../../learning/domain/lessonContent';
import {
  canonicalizeAnswersMap,
  computeQuizRequestHash,
  normalizeTurkishAnswer,
  toCanonicalJson,
} from '../domain/canonicalHash';
import { validateQuizSubmissionAnswers } from '../domain/questionValidator';

export type LocalQuizQuestionType =
  | 'single'
  | 'multiple'
  | 'boolean'
  | 'fill'
  | 'ordering'
  | 'matching'
  | 'image';

interface QuizRow extends Record<string, unknown> {
  id: string;
  lesson_id: string;
  course_id: string;
  title: string;
  description: string | null;
  quiz_version: number;
  pass_percent: number;
  xp_reward: number;
  position: number;
  time_limit_seconds: number | null;
}

export interface QuestionRow extends Record<string, unknown> {
  id: string;
  quiz_id: string;
  type: LocalQuizQuestionType;
  prompt: string;
  payload_json: string;
  points: number;
  position: number;
}

export interface PrivateOptionRow extends Record<string, unknown> {
  id: string;
  question_id: string;
  label: string;
  is_correct: number;
  match_key: string | null;
  position: number;
}

export interface QuizBundle {
  readonly quiz: QuizRow;
  readonly questions: readonly QuestionRow[];
  readonly optionsByQuestion: ReadonlyMap<string, readonly PrivateOptionRow[]>;
  readonly explanations: ReadonlyMap<string, string>;
}

export interface GradingOutcome {
  readonly outcomes: readonly QuestionGradingOutcome[];
  readonly earnedPoints: number;
  readonly totalPoints: number;
  readonly percent: number;
  readonly passed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function quizError(code: 'VALIDATION' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND', messageKey: string, safeMessage: string, causeCode: string): AppError {
  return new AppError({ code, messageKey, safeMessage, retryable: false, causeCode });
}

export function parsePayload(payloadJson: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(payloadJson);
  } catch {
    throw new Error('Stored quiz payload is not valid JSON.');
  }
  if (!isRecord(value)) throw new Error('Stored quiz payload must be an object.');
  return value;
}

function stringArray(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function publicImageRegions(payload: Record<string, unknown>): readonly ImageRegionPrompt[] {
  if (!Array.isArray(payload.regions)) return [];
  const regions: ImageRegionPrompt[] = [];
  for (const raw of payload.regions) {
    if (!isRecord(raw)) continue;
    const { regionId, label, shape, xNorm, yNorm, widthNorm, heightNorm } = raw;
    if (typeof regionId !== 'string' || regionId.length === 0 || typeof label !== 'string' || label.length === 0) continue;
    if (shape !== 'rect' && shape !== 'circle') continue;
    if (!Number.isFinite(xNorm) || !Number.isFinite(yNorm) || !Number.isFinite(widthNorm) || !Number.isFinite(heightNorm)) continue;
    const width = widthNorm as number;
    const height = heightNorm as number;
    if (width <= 0 || height <= 0) continue;
    regions.push({
      regionId,
      label,
      shape,
      xNorm: xNorm as number,
      yNorm: yNorm as number,
      widthNorm: width,
      heightNorm: height,
    });
  }
  return regions;
}

function publicOption(row: PrivateOptionRow): PublicOptionDto {
  return { id: row.id, questionId: row.question_id, label: row.label, position: row.position };
}

export function publicQuestion(row: QuestionRow, quizVersion: number, options: readonly PrivateOptionRow[], payload: Record<string, unknown>): PublicQuestionDto {
  const base = {
    id: row.id,
    quizId: row.quiz_id,
    quizVersion,
    prompt: row.prompt,
    points: row.points,
    position: row.position,
  };
  const publicOptions = options.map(publicOption);

  switch (row.type) {
    case 'single':
      return { ...base, type: 'single', options: publicOptions };
    case 'boolean':
      return { ...base, type: 'boolean', options: publicOptions };
    case 'multiple': {
      const minRaw = typeof payload.minSelections === 'number' ? Math.trunc(payload.minSelections) : 1;
      const maxRaw = typeof payload.maxSelections === 'number' ? Math.trunc(payload.maxSelections) : Math.max(1, publicOptions.length);
      const minSelections = Math.max(1, minRaw);
      const maxSelections = Math.max(minSelections, maxRaw);
      return { ...base, type: 'multiple', options: publicOptions, minSelections, maxSelections };
    }
    case 'fill':
      return {
        ...base,
        type: 'fill',
        placeholder: typeof payload.placeholder === 'string' ? payload.placeholder : null,
        maxLength: typeof payload.maxLength === 'number' && Number.isInteger(payload.maxLength) && payload.maxLength > 0 ? payload.maxLength : 500,
        caseSensitive: payload.caseSensitive === true,
        normalizationPolicyVersion: 'tr-nfc-v1',
      };
    case 'ordering':
      return { ...base, type: 'ordering', items: publicOptions };
    case 'matching':
      return { ...base, type: 'matching', prompts: publicOptions, targetLabels: stringArray(payload.matchOptions) };
    case 'image':
      return {
        ...base,
        type: 'image',
        imageUrl: sanitizeMediaUri(typeof payload.imageUrl === 'string' ? payload.imageUrl : null) ?? '',
        imageAlt: typeof payload.imageAlt === 'string' ? payload.imageAlt : '',
        aspectRatio:
          typeof payload.aspectRatio === 'number' && Number.isFinite(payload.aspectRatio) && payload.aspectRatio > 0
            ? payload.aspectRatio
            : 16 / 9,
        selectionMode: payload.selectionMode === 'point' ? 'point' : 'region',
        regions: publicImageRegions(payload),
      };
    default:
      throw new Error('Stored quiz question type is not supported.');
  }
}

function quizSummary(bundle: QuizBundle): QuizSummaryDto {
  return {
    id: bundle.quiz.id,
    lessonId: bundle.quiz.lesson_id,
    courseId: bundle.quiz.course_id,
    title: bundle.quiz.title,
    description: bundle.quiz.description,
    version: bundle.quiz.quiz_version,
    questionCount: bundle.questions.length,
    timeLimitSeconds: bundle.quiz.time_limit_seconds,
    passPercent: bundle.quiz.pass_percent,
    xpReward: bundle.quiz.xp_reward,
    position: bundle.quiz.position,
  };
}

async function loadQuizBundle(tx: SqliteExecutor, quizId: string): Promise<QuizBundle | null> {
  const quiz = await tx.get<QuizRow>(
    `SELECT q.id, q.lesson_id, q.course_id, q.title, q.description, q.quiz_version, q.pass_percent,
            q.xp_reward, q.position, q.time_limit_seconds
     FROM local_quizzes q JOIN local_courses c ON c.id = q.course_id
     WHERE q.id = ? AND c.published = 1`,
    [quizId],
  );
  if (!quiz) return null;
  const questions = await tx.all<QuestionRow>(
    `SELECT id, quiz_id, type, prompt, payload_json, points, position
     FROM local_questions WHERE quiz_id = ? ORDER BY position`,
    [quizId],
  );
  const options = await tx.all<PrivateOptionRow>(
    `SELECT a.id, a.question_id, a.label, a.is_correct, a.match_key, a.position
     FROM local_private_answers a JOIN local_questions q ON q.id = a.question_id
     WHERE q.quiz_id = ? ORDER BY a.question_id, a.position`,
    [quizId],
  );
  const details = await tx.all<{ question_id: string; explanation: string } & Record<string, unknown>>(
    `SELECT d.question_id, d.explanation
     FROM local_private_question_details d JOIN local_questions q ON q.id = d.question_id
     WHERE q.quiz_id = ?`,
    [quizId],
  );
  const optionsByQuestion = new Map<string, PrivateOptionRow[]>();
  for (const option of options) {
    const list = optionsByQuestion.get(option.question_id) ?? [];
    list.push(option);
    optionsByQuestion.set(option.question_id, list);
  }
  return {
    quiz,
    questions,
    optionsByQuestion,
    explanations: new Map(details.map((row) => [row.question_id, row.explanation])),
  };
}

/** Builds the public quiz projection. Private keys, accepted fill answers and explanations are never included. */
function buildPublicQuiz(bundle: QuizBundle): QuizDetailDto {
  const questions = bundle.questions.map((row) =>
    publicQuestion(row, bundle.quiz.quiz_version, bundle.optionsByQuestion.get(row.id) ?? [], parsePayload(row.payload_json)),
  );
  return { quiz: quizSummary(bundle), questions };
}

/**
 * Public quiz definition for an enrolled learner. The caller resolves the session;
 * this function never returns private answers or explanations.
 */
export async function readLocalQuizDefinition(
  tx: SqliteExecutor,
  quizId: string,
): Promise<{ readonly courseId: string; readonly detail: QuizDetailDto } | null> {
  const bundle = await loadQuizBundle(tx, quizId);
  if (!bundle) return null;
  return { courseId: bundle.quiz.course_id, detail: buildPublicQuiz(bundle) };
}

function optionOrder(row: PrivateOptionRow): number {
  const numeric = row.match_key !== null && row.match_key.trim() !== '' ? Number(row.match_key) : Number.NaN;
  return Number.isFinite(numeric) ? numeric : row.position;
}

function isCorrectAnswer(
  question: QuestionRow,
  options: readonly PrivateOptionRow[],
  answer: QuizAnswerPayload,
  payload: Record<string, unknown>,
): boolean {
  switch (question.type) {
    case 'single':
    case 'boolean': {
      const selected = (answer as { readonly selectedOptionId?: unknown }).selectedOptionId;
      return options.some((option) => option.is_correct === 1 && option.id === selected);
    }
    case 'multiple': {
      const selected = (answer as { readonly selectedOptionIds?: readonly unknown[] }).selectedOptionIds;
      if (!Array.isArray(selected) || selected.length === 0) return false;
      const correctIds = new Set(options.filter((option) => option.is_correct === 1).map((option) => option.id));
      if (correctIds.size === 0 || selected.length !== correctIds.size) return false;
      const seen = new Set<string>();
      for (const id of selected) {
        if (typeof id !== 'string' || !correctIds.has(id) || seen.has(id)) return false;
        seen.add(id);
      }
      return true;
    }
    case 'fill': {
      const text = (answer as { readonly text?: unknown }).text;
      if (typeof text !== 'string') return false;
      const caseSensitive = payload.caseSensitive === true;
      const normalized = normalizeTurkishAnswer(text, caseSensitive);
      return options.some(
        (option) => option.is_correct === 1 && normalizeTurkishAnswer(option.label, caseSensitive) === normalized,
      );
    }
    case 'ordering': {
      const ordered = (answer as { readonly orderedOptionIds?: readonly unknown[] }).orderedOptionIds;
      if (!Array.isArray(ordered)) return false;
      const expected = [...options].sort((a, b) => optionOrder(a) - optionOrder(b));
      return expected.length > 0 && expected.length === ordered.length &&
        expected.every((option, index) => option.id === ordered[index]);
    }
    case 'matching': {
      const pairs = (answer as { readonly pairs?: Record<string, unknown> }).pairs;
      if (!pairs) return false;
      return options.length > 0 && options.every(
        (option) => option.match_key !== null && pairs[option.id] === option.match_key,
      );
    }
    case 'image': {
      const selection = (answer as {
        readonly selection?: { readonly kind?: unknown; readonly regionId?: unknown; readonly xNorm?: unknown; readonly yNorm?: unknown };
      }).selection;
      const correct = options.find((option) => option.is_correct === 1);
      if (!selection || !correct || correct.match_key === null) return false;
      if (selection.kind === 'region') return selection.regionId === correct.match_key;
      const region = publicImageRegions(payload).find((entry) => entry.regionId === correct.match_key);
      if (!region || typeof selection.xNorm !== 'number' || typeof selection.yNorm !== 'number') return false;
      return selection.xNorm >= region.xNorm && selection.xNorm <= region.xNorm + region.widthNorm &&
        selection.yNorm >= region.yNorm && selection.yNorm <= region.yNorm + region.heightNorm;
    }
    default:
      return false;
  }
}

export function gradeAttempt(bundle: QuizBundle, answers: Readonly<Record<string, QuizAnswerPayload>>): GradingOutcome {
  const outcomes: QuestionGradingOutcome[] = [];
  let earnedPoints = 0;
  let totalPoints = 0;
  for (const question of bundle.questions) {
    const answer = answers[question.id];
    if (!answer) throw quizError('VALIDATION', 'quiz.answerMissing', 'Her soru için bir yanıt gereklidir.', 'missing_question_answer');
    const correct = isCorrectAnswer(
      question,
      bundle.optionsByQuestion.get(question.id) ?? [],
      answer,
      parsePayload(question.payload_json),
    );
    const pointsAwarded = correct ? question.points : 0;
    earnedPoints += pointsAwarded;
    totalPoints += question.points;
    outcomes.push({
      questionId: question.id,
      correct,
      pointsAwarded,
      maxPoints: question.points,
      explanation: bundle.explanations.get(question.id) ?? null,
    });
  }
  const percent = totalPoints > 0 ? Math.round((earnedPoints * 100) / totalPoints) : 0;
  return { outcomes, earnedPoints, totalPoints, percent, passed: percent >= bundle.quiz.pass_percent };
}

async function markQuizLessonCompleted(tx: SqliteExecutor, profileId: string, quiz: QuizRow, submittedAt: string): Promise<void> {
  await tx.run(
    `INSERT INTO local_lesson_progress
       (profile_id, course_id, lesson_id, completed_percent, completed, revision, updated_at, started_at, completed_at)
     VALUES (?, ?, ?, 100, 1, 1, ?, ?, ?)
     ON CONFLICT (profile_id, lesson_id) DO UPDATE SET
       completed_percent = 100,
       completed = 1,
       revision = local_lesson_progress.revision + CASE WHEN local_lesson_progress.completed = 0 THEN 1 ELSE 0 END,
       updated_at = excluded.updated_at,
       completed_at = COALESCE(local_lesson_progress.completed_at, excluded.completed_at)`,
    [profileId, quiz.course_id, quiz.lesson_id, submittedAt, submittedAt, submittedAt],
  );
  await syncCourseCompletion(tx, profileId, quiz.course_id, submittedAt);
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

/**
 * Grades the submitted answers against the private keys in the same transaction and
 * persists exactly one attempt per client attempt ID (idempotent replay).
 */
export async function submitLocalQuizAttempt(input: {
  readonly authority: LocalAuthorityDatabase;
  readonly tx: SqliteExecutor;
  readonly profileId: string;
  readonly quizId: string;
  readonly clientAttemptId: string;
  readonly quizVersion: number;
  readonly requestHash: string;
  readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  readonly mode?: 'graded' | 'practice';
  /** Practice mode: grade only these question ids from the current quiz revision. */
  readonly questionIds?: readonly string[];
}): Promise<VerifiedQuizReceipt> {
  const bundle = await loadQuizBundle(input.tx, input.quizId);
  if (!bundle) throw quizError('NOT_FOUND', 'quiz.notFound', 'Sınav bulunamadı.', 'quiz_not_found');
  if (bundle.quiz.quiz_version !== input.quizVersion) {
    throw quizError('CONFLICT', 'quiz.versionMismatch', 'Sınav sürümü değişti. Sayfayı yenileyip yeniden başlayın.', 'quiz_version_mismatch');
  }
  const isPractice = input.mode === 'practice';
  const enrollment = await input.tx.get(
    isPractice
      ? "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status IN ('active', 'completed')"
      : "SELECT 1 AS enrolled FROM local_enrollments WHERE profile_id = ? AND course_id = ? AND status = 'active'",
    [input.profileId, bundle.quiz.course_id],
  );
  if (!enrollment) {
    throw quizError('FORBIDDEN', 'quiz.enrollmentRequired', isPractice
      ? 'Tekrar çalışmak için kurs kaydı gerekli.'
      : 'Sınavı göndermek için aktif kurs kaydı gerekli.', 'active_enrollment_required');
  }

  let gradingBundle = bundle;
  if (isPractice) {
    const requested = [...new Set(input.questionIds ?? [])];
    if (requested.length === 0) {
      throw quizError('VALIDATION', 'quiz.practiceEmpty', 'Tekrar çalışılacak soru bulunamadı.', 'practice_no_questions');
    }
    const idSet = new Set(requested);
    const selected = bundle.questions.filter((question) => idSet.has(question.id));
    if (selected.length !== idSet.size) {
      throw quizError('CONFLICT', 'quiz.practiceStale', 'Sınav içeriği güncellendi. Güncel değerlendirmeyi açın.', 'practice_stale_snapshot');
    }
    gradingBundle = { ...bundle, questions: selected };
  }

  const detail = buildPublicQuiz(gradingBundle);
  const validated = validateQuizSubmissionAnswers(detail, input.answers);
  if (!validated.ok) throw validated.error;

  const canonicalAnswers = canonicalizeAnswersMap(validated.data);
  const expectedHash = computeQuizRequestHash({
    quizId: input.quizId,
    quizVersion: input.quizVersion,
    answers: canonicalAnswers,
  });
  if (expectedHash !== input.requestHash) {
    throw quizError('VALIDATION', 'quiz.hashMismatch', 'Sınav gönderim özeti doğrulanamadı.', 'payload_mismatch');
  }

  const grading = gradeAttempt(gradingBundle, validated.data);
  const result: LocalQuizResult = {
    earnedPoints: grading.earnedPoints,
    totalPoints: grading.totalPoints,
    percent: grading.percent,
    passed: grading.passed,
    review: grading.outcomes,
  };
  const stored = await input.authority.submitQuizAttemptWithin(
    input.tx,
    input.profileId,
    input.quizId,
    input.quizVersion,
    input.clientAttemptId,
    toCanonicalJson(canonicalAnswers),
    result,
    isPractice ? 'practice' : 'graded',
  );
  if (!isPractice && stored.result.passed) await markQuizLessonCompleted(input.tx, input.profileId, bundle.quiz, stored.submittedAt);

  return {
    attemptId: stored.attemptId,
    clientAttemptId: input.clientAttemptId,
    accountId: input.profileId,
    quizId: stored.quizId,
    quizVersion: stored.quizVersion,
    requestHash: expectedHash,
    score: stored.result.earnedPoints,
    maxScore: stored.result.totalPoints,
    percent: stored.result.percent,
    passPercent: bundle.quiz.pass_percent,
    passed: stored.result.passed,
    xpAwarded: !isPractice && stored.result.passed ? bundle.quiz.xp_reward : 0,
    lessonCompleted: !isPractice && stored.result.passed,
    verifiedAt: stored.submittedAt,
    outcomes: parseStoredOutcomes(stored.result.review),
  };
}

/** Reads the receipt of the session owner's own attempt; other profiles never resolve. */
export async function readLocalQuizAttemptReceipt(
  tx: SqliteExecutor,
  profileId: string,
  clientAttemptId: string,
): Promise<VerifiedQuizReceipt | null> {
  const attempt = await tx.get<{
    quiz_id: string;
    quiz_version: number;
    answers_json: string;
    result_json: string;
    submitted_at: string;
  } & Record<string, unknown>>(
    `SELECT quiz_id, quiz_version, answers_json, result_json, submitted_at
     FROM local_quiz_attempts WHERE profile_id = ? AND operation_id = ?`,
    [profileId, clientAttemptId],
  );
  if (!attempt) return null;
  const quiz = await tx.get<{ pass_percent: number; xp_reward: number } & Record<string, unknown>>(
    'SELECT pass_percent, xp_reward FROM local_quizzes WHERE id = ?',
    [attempt.quiz_id],
  );
  if (!quiz) return null;

  let answers: unknown;
  let result: unknown;
  try {
    answers = JSON.parse(attempt.answers_json);
    result = JSON.parse(attempt.result_json);
  } catch {
    throw new Error('Stored quiz attempt is not valid JSON.');
  }
  if (!isRecord(answers) || !isRecord(result)) throw new Error('Stored quiz attempt has an invalid shape.');
  if (typeof result.earnedPoints !== 'number' || typeof result.totalPoints !== 'number' ||
      typeof result.percent !== 'number' || typeof result.passed !== 'boolean' || !Array.isArray(result.review)) {
    throw new Error('Stored quiz result has an invalid shape.');
  }
  const requestHash = computeQuizRequestHash({
    quizId: attempt.quiz_id,
    quizVersion: attempt.quiz_version,
    answers: answers as Record<string, QuizAnswerPayload>,
  });
  const passed = result.passed;
  return {
    attemptId: clientAttemptId,
    clientAttemptId,
    accountId: profileId,
    quizId: attempt.quiz_id,
    quizVersion: attempt.quiz_version,
    requestHash,
    score: result.earnedPoints,
    maxScore: result.totalPoints,
    percent: result.percent,
    passPercent: quiz.pass_percent,
    passed,
    xpAwarded: passed ? quiz.xp_reward : 0,
    lessonCompleted: passed,
    verifiedAt: attempt.submitted_at,
    outcomes: parseStoredOutcomes(result.review),
  };
}