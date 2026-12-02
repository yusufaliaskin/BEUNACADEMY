import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import {
  readLocalCourseFinal,
  submitLocalFinalAttempt,
} from '@/features/assessment/server/localFinalAuthority';
import { readLocalQuizDefinition, submitLocalQuizAttempt } from '@/features/assessment/server/localQuizAuthority';
import {
  courseCompletionSummary,
  courseDetail,
  coursePreview,
  courseProgress,
  handleAdminStudioAction,
  listCourses,
  setAuthorityIdFactory,
} from '@/features/local-authority/authorityCore';
import type { QuizAnswerPayload } from '@/contracts/models';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

/**
 * Real admin → publish → learner → revision flow on real SQLite. No UI-state or toast
 * is accepted as evidence; every step verifies rows and returned DTOs.
 */
describe('admin publish flow end-to-end', () => {
  let directory: string;
  let dbPath: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let counter = 0;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-e2e-'));
    dbPath = path.join(directory, 'beun_academy_local.db');
    authority = await openLocalAuthority(dbPath, { openDriver: NodeSqliteDriver.open });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    counter = 0;
    setAuthorityIdFactory(() => `e2e-${++counter}`);
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('persists an authored course across restart, publishes it, and preserves learner progress on revision', async () => {
    const admin = await auth.register({
      email: 'author@example.test', password: 'password123', displayName: 'Yazar', acceptTerms: true,
    });
    const category = await handleAdminStudioAction(authority, {
      action: 'createCategory', name: 'E2E Kategori', slug: 'e2e-kategori',
    }, admin.profile.id) as { id: string };
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'E2E Yazılım Kursu', slug: 'e2e-yazilim-kursu', categoryId: category.id,
    }, admin.profile.id) as { id: string };
    const courseId = course.id;
    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId,
      description: 'Uçtan uca yayın akışı testi için gerçek ve yeterli uzunlukta kurs açıklaması.',
    });

    const module = await handleAdminStudioAction(authority, {
      action: 'addModule', courseId, name: 'Temel Modül',
    }) as { id: string };
    const lesson1 = await handleAdminStudioAction(authority, {
      action: 'addLesson', moduleId: module.id, title: 'Giriş Dersi',
    }) as { id: string };
    const lesson2 = await handleAdminStudioAction(authority, {
      action: 'addLesson', moduleId: module.id, title: 'Sınav Dersi',
    }) as { id: string };

    await handleAdminStudioAction(authority, {
      action: 'updateLesson', lessonId: lesson1.id, title: 'Giriş Dersi',
      body: 'Bu ders, uçtan uca akışta öğrencinin tamamlayacağı gerçek yazılı ders içeriğidir.',
    });
    await handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks', lessonId: lesson1.id,
      blocks: [
        { type: 'heading', payload: { level: 1, text: 'Giriş Dersi' } },
        { type: 'paragraph', payload: { text: 'Blok tabanlı gerçek ders içeriği öğrenciye gösterilir.' } },
        { type: 'term', payload: { term: 'Değişken', definition: 'Değer tutan adlandırılmış bellek alanı.' } },
        { type: 'knowledge_check', payload: { question: 'Değişken ne tutar?', options: [{ label: 'Değer', correct: true }, { label: 'Dosya', correct: false }], explanation: 'Değişken bir değer tutar.' } },
      ],
    }, admin.profile.id);
    await handleAdminStudioAction(authority, { action: 'addYoutube', lessonId: lesson1.id, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    await handleAdminStudioAction(authority, {
      action: 'addMaterial', lessonId: lesson1.id, title: 'Resmî Dokümantasyon', url: 'https://docs.python.org/3/tutorial/',
    });
    await handleAdminStudioAction(authority, { action: 'setLessonPreview', lessonId: lesson1.id, preview: true });

    await handleAdminStudioAction(authority, {
      action: 'updateLesson', lessonId: lesson2.id, title: 'Sınav Dersi',
      body: 'Bu derste modül sonu sınavı çözülür ve ders sınav geçilince tamamlanır.',
    });
    const quiz = await handleAdminStudioAction(authority, {
      action: 'addQuiz', lessonId: lesson2.id, title: 'Modül Sınavı', prompt: 'Python bir dosyayı nasıl çalıştırır?',
      options: ['Yorumlayıcı ile', 'Tarayıcı ile', 'Veritabanı ile'], correctIndex: 0, passPercent: 70,
    }) as { quizId: string };

    const savedFinal = await handleAdminStudioAction(authority, {
      action: 'saveFinal', courseId, title: 'E2E Final', passPercent: 70,
      questions: [{ type: 'boolean', prompt: 'Girinti Python sözdiziminin parçasıdır.', options: ['Doğru', 'Yanlış'], correctIndexes: [0] }],
    }, admin.profile.id) as { finalId: string };
    await handleAdminStudioAction(authority, { action: 'setFinalPublished', finalId: savedFinal.finalId, published: true }, admin.profile.id);
    await handleAdminStudioAction(authority, { action: 'updateCoursePolicy', courseId, requiresFinal: true, minQuizPercent: 70 });

    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId, published: true }, admin.profile.id);
    const preview = await coursePreview(authority, 'e2e-yazilim-kursu');
    expect(preview?.available).toBe(true);
    expect(preview?.blocks.length).toBeGreaterThan(0);

    // Restart: close and reopen the same SQLite file; seed runs again.
    await authority.close();
    authority = await openLocalAuthority(dbPath, { openDriver: NodeSqliteDriver.open });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });

    const adminView = await handleAdminStudioAction(authority, { action: 'getCourse', courseId }) as {
      course: { title: string; published: boolean; contentVersion: number };
      modules: { lessons: { id: string; preview: boolean; quiz: { id: string } | null; materials: unknown[] }[] }[];
    };
    expect(adminView.course).toMatchObject({ published: true });
    expect(adminView.modules).toHaveLength(1);
    const lessons = adminView.modules[0]!.lessons;
    expect(lessons).toHaveLength(2);
    expect(lessons[0]!.preview).toBe(true);
    expect(lessons[0]!.materials).toHaveLength(1);
    expect(lessons[1]!.quiz?.id).toBe(quiz.quizId);
    const editor = await handleAdminStudioAction(authority, { action: 'getLessonEditor', lessonId: lesson1.id }) as {
      blocks: { type: string }[];
    };
    expect(editor.blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'term', 'knowledge_check', 'youtube', 'resource']);

    const student = await auth.register({
      email: 'student@example.test', password: 'password123', displayName: 'Öğrenci', acceptTerms: true,
    });
    const catalog = await listCourses(authority);
    expect(catalog.some((entry) => entry.slug === 'e2e-yazilim-kursu')).toBe(true);
    const detail = await courseDetail(authority, 'e2e-yazilim-kursu');
    expect(detail?.modules).toHaveLength(1);
    expect(detail?.modules[0]!.lessons).toHaveLength(2);

    await authority.enrollInCourse(student.profile.id, courseId, 'e2e-enroll');
    await authority.saveLessonProgress(student.profile.id, lesson1.id, 'e2e-progress-l1', 100, true);

    const quizDetail = await authority.read((db) => readLocalQuizDefinition(db, quiz.quizId));
    expect(quizDetail).not.toBeNull();
    const question = quizDetail!.detail.questions[0]!;
    if (question.type !== 'single') throw new Error('unexpected question type');
    const quizAnswers: Record<string, QuizAnswerPayload> = {
      [question.id]: { type: 'single', selectedOptionId: question.options[0]!.id },
    };
    const quizHash = computeQuizRequestHash({ quizId: quiz.quizId, quizVersion: quizDetail!.detail.quiz.version, answers: quizAnswers });
    const quizReceipt = await authority.transaction((tx) => submitLocalQuizAttempt({
      authority, tx, profileId: student.profile.id, quizId: quiz.quizId,
      clientAttemptId: 'e2e-quiz-attempt-1', quizVersion: quizDetail!.detail.quiz.version,
      requestHash: quizHash, answers: quizAnswers,
    }));
    expect(quizReceipt).toMatchObject({ passed: true, lessonCompleted: true });

    const beforeFinal = await courseCompletionSummary(authority, auth, student.sessionToken, courseId);
    expect(beforeFinal.completed).toBe(false);
    expect(beforeFinal.requirements.find((requirement) => requirement.key === 'final')).toMatchObject({ done: false });

    const finalDetail = await authority.read((db) => readLocalCourseFinal(db, courseId));
    const finalQuestion = finalDetail!.questions[0]!;
    if (finalQuestion.type !== 'boolean') throw new Error('unexpected final type');
    const finalAnswers: Record<string, QuizAnswerPayload> = {
      [finalQuestion.id]: { type: 'boolean', selectedOptionId: finalQuestion.options[0]!.id },
    };
    const finalHash = computeQuizRequestHash({ quizId: finalDetail!.final.id, quizVersion: finalDetail!.final.version, answers: finalAnswers });
    const finalReceipt = await authority.transaction((tx) => submitLocalFinalAttempt({
      authority, tx, profileId: student.profile.id, finalId: finalDetail!.final.id,
      clientAttemptId: 'e2e-final-attempt-1', finalVersion: finalDetail!.final.version, requestHash: finalHash, answers: finalAnswers,
    }));
    expect(finalReceipt.passed).toBe(true);

    const afterFinal = await courseCompletionSummary(authority, auth, student.sessionToken, courseId);
    expect(afterFinal.completed).toBe(true);
    expect(afterFinal.requirements.every((requirement) => requirement.done)).toBe(true);

    // Admin revision: retitle and publish again; learner progress must survive.
    await handleAdminStudioAction(authority, { action: 'updateCourse', courseId, title: 'E2E Yazılım Kursu (v2)' }, admin.profile.id);
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId, published: true }, admin.profile.id);
    const versions = await handleAdminStudioAction(authority, { action: 'listVersions', courseId }) as { items: { version: number }[] };
    expect(versions.items.length).toBeGreaterThanOrEqual(2);

    const progress = await courseProgress(authority, auth, student.sessionToken, courseId);
    expect(progress.items.filter((item) => item.completed)).toHaveLength(2);
    const studentDetail = await courseDetail(authority, 'e2e-yazilim-kursu');
    expect(studentDetail?.title).toBe('E2E Yazılım Kursu (v2)');
    const enrollment = await authority.read((db) => db.get<{ status: string }>(
      'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [student.profile.id, courseId],
    ));
    expect(enrollment?.status).toBe('completed');
  });
});
