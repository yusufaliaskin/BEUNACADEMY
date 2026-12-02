import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import {
  listLocalFinalAttempts,
  readLocalCourseFinal,
  readLocalFinalAttemptReceipt,
  submitLocalFinalAttempt,
} from '@/features/assessment/server/localFinalAuthority';
import type { FinalAttemptReceiptDto, QuizAnswerPayload } from '@/contracts/models';
import { handleAdminStudioAction, courseCompletionSummary, setAuthorityIdFactory } from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

const QUESTIONS = [
  {
    type: 'single',
    prompt: 'Python kaynak kodu önce neye çevrilir?',
    options: ['Bytecode', 'Makine kodu'],
    correctIndexes: [0],
    explanation: 'CPython önce bytecode üretir.',
    points: 2,
  },
  {
    type: 'boolean',
    prompt: 'Python girintisi sözdiziminin parçasıdır.',
    options: ['Doğru', 'Yanlış'],
    correctIndexes: [0],
    explanation: 'Girinti blokları tanımlar.',
    points: 1,
  },
];

describe('course final assessment authority', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let counter = 0;
  let courseId: string;
  let lessonId: string;
  let finalId: string;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-final-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    counter = 0;
    setAuthorityIdFactory(() => `final-test-${++counter}`);

    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Final Kursu', slug: 'final-kursu',
    }, 'admin-1') as { id: string };
    courseId = course.id;
    const module = await handleAdminStudioAction(authority, {
      action: 'addModule', courseId, name: 'Modül 1',
    }) as { id: string };
    const lesson = await handleAdminStudioAction(authority, {
      action: 'addLesson', moduleId: module.id, title: 'Ders 1',
    }) as { id: string };
    lessonId = lesson.id;
    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId,
      description: 'Final değerlendirmesi testi için yeterli uzunlukta kurs açıklaması yazıldı.',
    });
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId, published: true });

    const saved = await handleAdminStudioAction(authority, {
      action: 'saveFinal', courseId, title: 'Kurs Final Sınavı', passPercent: 70, questions: QUESTIONS,
    }, 'admin-1') as { finalId: string };
    finalId = saved.finalId;
    await handleAdminStudioAction(authority, { action: 'setFinalPublished', finalId, published: true }, 'admin-1');
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const registerLearner = async (email: string) => {
    const grant = await auth.register({
      email, password: 'password123', displayName: 'Öğrenci', acceptTerms: true,
    });
    await authority.enrollInCourse(grant.profile.id, courseId, `enroll-${email}`);
    return grant;
  };

  const answersFor = (
    detail: NonNullable<Awaited<ReturnType<typeof readLocalCourseFinal>>>,
    correct: boolean,
  ): Record<string, QuizAnswerPayload> => {
    const answers: Record<string, QuizAnswerPayload> = {};
    for (const question of detail.questions) {
      if (question.type === 'single' || question.type === 'boolean') {
        answers[question.id] = {
          type: question.type,
          selectedOptionId: question.options[correct ? 0 : question.options.length - 1]!.id,
        };
      }
    }
    return answers;
  };

  it('exposes the final without answer keys and keeps requiresFinal gate honest', async () => {
    const grant = await registerLearner('final-reader@example.test');
    const final = await authority.read((db) => readLocalCourseFinal(db, courseId));
    expect(final).not.toBeNull();
    expect(final!.final).toMatchObject({ courseId, passPercent: 70, questionCount: 2 });
    const serialized = JSON.stringify(final);
    expect(serialized).not.toMatch(/isCorrect|is_correct|correctIndexes|explanation/);

    // A course without a published final cannot require one.
    const other = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Boş Kurs', slug: 'bos-kurs-final',
    }, 'admin-1') as { id: string };
    await expect(handleAdminStudioAction(authority, {
      action: 'updateCoursePolicy', courseId: other.id, requiresFinal: true,
    })).rejects.toMatchObject({ status: 409 });

    await expect(handleAdminStudioAction(authority, {
      action: 'updateCoursePolicy', courseId, requiresFinal: true, minQuizPercent: 70,
    })).resolves.toMatchObject({ courseId, requiresFinal: true });

    await authority.saveLessonProgress(grant.profile.id, lessonId, 'finish-only-lesson', 100, true);
    const active = await authority.read((db) => db.get<{ status: string }>(
      'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [grant.profile.id, courseId],
    ));
    expect(active?.status).toBe('active');
  });

  it('grades attempts, completes the course only after passing, and never leaks another learner receipt', async () => {
    const learner = await registerLearner('final-taker@example.test');
    await handleAdminStudioAction(authority, {
      action: 'updateCoursePolicy', courseId, requiresFinal: true, minQuizPercent: 70,
    });
    await authority.saveLessonProgress(learner.profile.id, lessonId, 'finish-lesson-final', 100, true);
    const detail = await authority.read((db) => readLocalCourseFinal(db, courseId));
    expect(detail).not.toBeNull();

    const wrongAnswers = answersFor(detail!, false);
    const wrongHash = computeQuizRequestHash({ quizId: finalId, quizVersion: 1, answers: wrongAnswers });
    const failed = await authority.transaction((tx) => submitLocalFinalAttempt({
      authority, tx, profileId: learner.profile.id, finalId,
      clientAttemptId: 'final-op-wrong-0001', finalVersion: 1, requestHash: wrongHash, answers: wrongAnswers,
    }));
    expect(failed.passed).toBe(false);
    expect(failed.percent).toBe(0);
    const stillActive = await authority.read((db) => db.get<{ status: string }>(
      'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [learner.profile.id, courseId],
    ));
    expect(stillActive?.status).toBe('active');

    const correctAnswers = answersFor(detail!, true);
    const correctHash = computeQuizRequestHash({ quizId: finalId, quizVersion: 1, answers: correctAnswers });
    const passed = await authority.transaction((tx) => submitLocalFinalAttempt({
      authority, tx, profileId: learner.profile.id, finalId,
      clientAttemptId: 'final-op-right-0001', finalVersion: 1, requestHash: correctHash, answers: correctAnswers,
    }));
    expect(passed).toMatchObject({ finalId, finalVersion: 1, percent: 100, passed: true, passPercent: 70 });
    expect(passed.outcomes).toHaveLength(2);
    expect(passed.outcomes.every((outcome) => outcome.explanation)).toBe(true);

    const completed = await authority.read((db) => db.get<{ status: string; completed_at: string | null }>(
      'SELECT status, completed_at FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [learner.profile.id, courseId],
    ));
    expect(completed?.status).toBe('completed');
    expect(completed?.completed_at).toBeTruthy();

    // Idempotent replay returns the same stored attempt.
    const replay = await authority.transaction((tx) => submitLocalFinalAttempt({
      authority, tx, profileId: learner.profile.id, finalId,
      clientAttemptId: 'final-op-right-0001', finalVersion: 1, requestHash: correctHash, answers: correctAnswers,
    })) as FinalAttemptReceiptDto;
    expect(replay.attemptId).toBe(passed.attemptId);

    const history = await authority.read((db) => listLocalFinalAttempts(db, learner.profile.id));
    expect(history.map((item) => item.passed)).toEqual([true, false]);

    const ownReceipt = await authority.read((db) => readLocalFinalAttemptReceipt(db, learner.profile.id, 'final-op-right-0001'));
    expect(ownReceipt?.passed).toBe(true);

    const other = await registerLearner('final-other@example.test');
    const otherReceipt = await authority.read((db) => readLocalFinalAttemptReceipt(db, other.profile.id, 'final-op-right-0001'));
    expect(otherReceipt).toBeNull();
  });

  it('round-trips admin edits and rejects an empty final publish', async () => {
    const editor = await handleAdminStudioAction(authority, { action: 'getFinalEditor', finalId }) as {
      final: { published: boolean; passPercent: number };
      questions: { type: string; explanation: string; options: { isCorrect: boolean }[] }[];
    };
    expect(editor.final).toMatchObject({ published: true, passPercent: 70 });
    expect(editor.questions).toHaveLength(2);
    expect(editor.questions[0]!.explanation.length).toBeGreaterThan(0);
    expect(editor.questions[0]!.options.some((option) => option.isCorrect)).toBe(true);

    const saved = await handleAdminStudioAction(authority, {
      action: 'saveFinal', courseId, title: 'Güncel Final', passPercent: 80, questions: QUESTIONS,
    }, 'admin-1') as { finalId: string };
    expect(saved.finalId).toBe(finalId);
    const updated = await handleAdminStudioAction(authority, { action: 'getFinalEditor', finalId }) as {
      final: { version: number; passPercent: number };
    };
    expect(updated.final.passPercent).toBe(80);
    expect(updated.final.version).toBe(2);

    const emptyCourse = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Boş Final Kursu', slug: 'bos-final-kursu',
    }, 'admin-1') as { id: string };
    const emptyFinal = await handleAdminStudioAction(authority, {
      action: 'saveFinal', courseId: emptyCourse.id, title: 'Boş Final', passPercent: 70,
      questions: [{ type: 'boolean', prompt: 'Boş mu?', options: ['Evet', 'Hayır'], correctIndexes: [0] }],
    }, 'admin-1') as { finalId: string };
    await authority.transaction(async (tx) => {
      await tx.run('DELETE FROM local_final_questions WHERE final_id = ?', [emptyFinal.finalId]);
    });
    await expect(handleAdminStudioAction(authority, {
      action: 'setFinalPublished', finalId: emptyFinal.finalId, published: true,
    })).rejects.toMatchObject({ status: 409 });
  });
});

describe('course completion summary with final requirement', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let counter = 0;
  let courseId: string;
  let lessonId: string;
  let finalId: string;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-completion-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), { openDriver: NodeSqliteDriver.open });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    counter = 0;
    setAuthorityIdFactory(() => `completion-test-${++counter}`);
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Tamamlanma Kursu', slug: 'tamamlanma-final-kursu',
    }, 'admin-1') as { id: string };
    courseId = course.id;
    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId, name: 'Modül' }) as { id: string };
    lessonId = ((await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Ders' })) as { id: string }).id;
    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId, description: 'Tamamlanma özeti testi için yeterli uzunlukta kurs açıklaması.',
    });
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId, published: true });
    finalId = ((await handleAdminStudioAction(authority, {
      action: 'saveFinal', courseId, title: 'Final', passPercent: 70, questions: QUESTIONS,
    }, 'admin-1')) as { finalId: string }).finalId;
    await handleAdminStudioAction(authority, { action: 'setFinalPublished', finalId, published: true }, 'admin-1');
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('lists remaining requirements honestly and completes only after the final passes', async () => {
    const grant = await auth.register({ email: 'completion@example.test', password: 'password123', displayName: 'Öğrenci', acceptTerms: true });
    await authority.enrollInCourse(grant.profile.id, courseId, 'enroll-completion');
    await handleAdminStudioAction(authority, { action: 'updateCoursePolicy', courseId, requiresFinal: true, minQuizPercent: 70 });
    await authority.saveLessonProgress(grant.profile.id, lessonId, 'completion-lesson-1', 100, true);

    const before = await courseCompletionSummary(authority, auth, grant.sessionToken, courseId);
    expect(before.completed).toBe(false);
    expect(before.lessonsCompleted).toBe(1);
    expect(before.finalRequired).toBe(true);
    const finalRequirement = before.requirements.find((requirement) => requirement.key === 'final');
    expect(finalRequirement).toMatchObject({ done: false });
    expect(finalRequirement?.detail).toContain('deneme yok');

    const detail = await authority.read((db) => readLocalCourseFinal(db, courseId));
    const answers: Record<string, QuizAnswerPayload> = {};
    for (const question of detail!.questions) {
      if (question.type === 'single' || question.type === 'boolean') {
        answers[question.id] = { type: question.type, selectedOptionId: question.options[0]!.id };
      }
    }
    const hash = computeQuizRequestHash({ quizId: finalId, quizVersion: 1, answers });
    await authority.transaction((tx) => submitLocalFinalAttempt({
      authority, tx, profileId: grant.profile.id, finalId,
      clientAttemptId: 'completion-final-pass', finalVersion: 1, requestHash: hash, answers,
    }));

    const after = await courseCompletionSummary(authority, auth, grant.sessionToken, courseId);
    expect(after.completed).toBe(true);
    expect(after.percent).toBe(100);
    expect(after.final).toMatchObject({ passed: true, percent: 100 });
    expect(after.requirements.every((requirement) => requirement.done)).toBe(true);
    expect(after.nextCourse).not.toBeNull();
    expect(after.nextCourse!.id).not.toBe(courseId);
  });
});
