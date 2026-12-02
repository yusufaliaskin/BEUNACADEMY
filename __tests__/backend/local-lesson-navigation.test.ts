import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  courseProgress,
  handleAdminStudioAction,
  protectedLesson,
  setAuthorityIdFactory,
} from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('local lesson navigation contract', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let token: string;
  let courseId: string;
  let orderedLessonIds: string[];

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-lesson-nav-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    const grant = await auth.register({
      email: 'navigator@example.test',
      password: 'password123',
      displayName: 'Gezgin',
      acceptTerms: true,
    });
    token = grant.sessionToken;
    courseId = 'course-beun-python-101';
    await authority.enrollInCourse(grant.profile.id, courseId, 'enroll-navigator');
    const rows = await authority.read((db) => db.all<{ id: string }>(
      `SELECT l.id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
       WHERE m.course_id = ? ORDER BY m.position, l.position`, [courseId],
    ));
    orderedLessonIds = rows.map((row) => row.id);
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('returns previous/next lessons in curriculum order and nulls at both ends', async () => {
    expect(orderedLessonIds.length).toBeGreaterThan(2);

    const middle = await protectedLesson(authority, auth, token, courseId, orderedLessonIds[1]!);
    expect(middle.previousLesson?.id).toBe(orderedLessonIds[0]);
    expect(middle.nextLesson?.id).toBe(orderedLessonIds[2]);

    const first = await protectedLesson(authority, auth, token, courseId, orderedLessonIds[0]!);
    expect(first.previousLesson).toBeNull();
    expect(first.nextLesson?.id).toBe(orderedLessonIds[1]);

    const last = await protectedLesson(authority, auth, token, courseId, orderedLessonIds.at(-1)!);
    expect(last.nextLesson).toBeNull();
    expect(last.previousLesson?.id).toBe(orderedLessonIds.at(-2));
  });

  it('does not expose private quiz answers in the lesson payload', async () => {
    const lesson = await protectedLesson(authority, auth, token, courseId, orderedLessonIds[0]!);
    const serialized = JSON.stringify(lesson);
    expect(serialized).not.toContain('is_correct');
    expect(serialized).not.toContain('isCorrect');
    expect(serialized).not.toContain('match_key');
    expect(lesson).not.toHaveProperty('answers');
  });

  it('completes the enrollment after the final published lesson and keeps read access', async () => {
    let counter = 0;
    setAuthorityIdFactory(() => `nav-test-${++counter}`);
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Tamamlanan Kurs', slug: 'tamamlanan-kurs',
    }) as { id: string };
    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId: course.id, name: 'Modül' }) as { id: string };
    await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Ders 1' });
    await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Ders 2' });
    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId: course.id,
      description: 'Tamamlanma testi için yeterli uzunlukta kurs açıklaması metni yazıldı.',
    });
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: course.id, published: true });

    const learner = await auth.register({
      email: 'finisher@example.test',
      password: 'password123',
      displayName: 'Bitiren',
      acceptTerms: true,
    });
    await authority.enrollInCourse(learner.profile.id, course.id, 'enroll-finisher');
    const lessonIds = (await authority.read((db) => db.all<{ id: string }>(
      `SELECT l.id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
       WHERE m.course_id = ? ORDER BY l.position`, [course.id],
    ))).map((row) => row.id);
    expect(lessonIds).toHaveLength(2);

    const enrollmentStatus = () => authority.read((db) => db.get<{ status: string; completed_at: string | null }>(
      'SELECT status, completed_at FROM local_enrollments WHERE profile_id = ? AND course_id = ?',
      [learner.profile.id, course.id],
    ));

    await authority.saveLessonProgress(learner.profile.id, lessonIds[0]!, 'finish-lesson-1', 100, true);
    expect(await enrollmentStatus()).toMatchObject({ status: 'active' });

    await authority.saveLessonProgress(learner.profile.id, lessonIds[1]!, 'finish-lesson-2', 100, true);
    const completed = await enrollmentStatus();
    expect(completed?.status).toBe('completed');
    expect(completed?.completed_at).toBeTruthy();

    const signedIn = await auth.signInWithPassword({ email: 'finisher@example.test', password: 'password123' });
    const progress = await courseProgress(authority, auth, signedIn.sessionToken, course.id);
    expect(progress.items).toHaveLength(2);
    const lessonRead = await protectedLesson(authority, auth, signedIn.sessionToken, course.id, lessonIds[0]!);
    expect(lessonRead.lesson.id).toBe(lessonIds[0]);
  });
});
