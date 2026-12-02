import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  handleAdminStudioAction,
  listCourseProjects,
  myProjects,
  projectDetail,
  saveProjectProgress,
  setAuthorityIdFactory,
} from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('mini project system', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let token: string;
  let currentProfileId: string;
  const profileIdOf = () => currentProfileId;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-projects-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    let counter = 0;
    setAuthorityIdFactory(() => `project-test-${++counter}`);
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    const grant = await auth.register({
      email: 'project@example.test', password: 'password123', displayName: 'Projeci', acceptTerms: true,
    });
    token = grant.sessionToken;
    currentProfileId = grant.profile.id;
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('seeds three real published projects per course with full guidance', async () => {
    for (const [slug, expected] of [
      ['python-temelleri', 3], ['web-gelistirme', 3], ['sql-veritabani', 3], ['siber-guvenlik', 3], ['yapay-zeka-temelleri', 3],
    ] as const) {
      const listed = await listCourseProjects(authority, auth, token, slug) as {
        items: { slug: string; title: string; checklist: string[]; progress: { completed: boolean } }[];
      };
      expect(listed.items).toHaveLength(expected);
      for (const item of listed.items) {
        expect(item.title.length).toBeGreaterThan(3);
        expect(item.checklist.length).toBeGreaterThanOrEqual(4);
        expect(item.progress.completed).toBe(false);
      }
    }

    const detail = await projectDetail(authority, auth, token, 'python-hesap-makinesi') as {
      goals: string[]; requirements: string[]; steps: { title: string; description: string }[];
      starterCode: string; hints: string[]; expectedOutput: string; solutionCode: string; checklist: string[];
    };
    expect(detail.goals.length).toBeGreaterThanOrEqual(3);
    expect(detail.requirements.length).toBeGreaterThanOrEqual(3);
    expect(detail.steps).toHaveLength(4);
    expect(detail.starterCode.length).toBeGreaterThan(10);
    expect(detail.hints.length).toBeGreaterThanOrEqual(3);
    expect(detail.expectedOutput.length).toBeGreaterThanOrEqual(3);
    expect(detail.solutionCode.length).toBeGreaterThan(10);
    expect(detail.checklist).toHaveLength(4);
  });

  it('persists user-declared checklist progress and enforces checklist completion rules', async () => {
    const detail = await projectDetail(authority, auth, token, 'python-hesap-makinesi') as {
      id: string; checklist: string[];
    };
    const first = await saveProjectProgress(authority, auth, token, detail.id, {
      checkedIndexes: [0, 1], completed: false,
    }) as { checkedIndexes: number[]; completed: boolean };
    expect(first).toMatchObject({ checkedIndexes: [0, 1], completed: false });

    await expect(saveProjectProgress(authority, auth, token, detail.id, {
      checkedIndexes: [0, 1], completed: true,
    })).rejects.toMatchObject({ status: 400 });

    const allIndexes = detail.checklist.map((_, index) => index);
    const completed = await saveProjectProgress(authority, auth, token, detail.id, {
      checkedIndexes: allIndexes, completed: true,
    }) as { completed: boolean };
    expect(completed.completed).toBe(true);

    const refreshed = await projectDetail(authority, auth, token, 'python-hesap-makinesi') as {
      progress: { checkedIndexes: number[]; completed: boolean };
    };
    expect(refreshed.progress).toMatchObject({ checkedIndexes: allIndexes, completed: true });

    const mine = await myProjects(authority, auth, token) as { items: { slug: string; progress: { completed: boolean } }[] };
    expect(mine.items).toEqual([expect.objectContaining({ slug: 'python-hesap-makinesi', progress: expect.objectContaining({ completed: true }) })]);

    const other = await auth.register({
      email: 'other-project@example.test', password: 'password123', displayName: 'Diğer', acceptTerms: true,
    });
    const otherDetail = await projectDetail(authority, auth, other.sessionToken, 'python-hesap-makinesi') as {
      progress: { checkedIndexes: number[]; completed: boolean };
    };
    expect(otherDetail.progress).toMatchObject({ checkedIndexes: [], completed: false });
  });

  it('holds course completion until required mini projects are finished', async () => {
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Politika Kursu', slug: 'politika-kursu',
    }) as { id: string };
    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId: course.id, name: 'M' }) as { id: string };
    await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Ders' });
    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId: course.id,
      description: 'Politika testi için yeterince uzun bir kurs açıklaması metni.',
    });
    await handleAdminStudioAction(authority, {
      action: 'updateCoursePolicy', courseId: course.id, requiresProjects: true, minQuizPercent: 70,
    });
    await handleAdminStudioAction(authority, {
      action: 'saveMiniProject', courseId: course.id, title: 'Zorunlu Proje', slug: 'zorunlu-proje',
      checklist: ['A', 'B'], published: true,
    });
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: course.id, published: true });

    const lesson = await authority.read((db) => db.get<{ id: string }>(
      'SELECT id FROM local_lessons WHERE module_id = ?', [module.id],
    ));
    await authority.enrollInCourse(profileIdOf(), course.id, 'policy-enroll');
    await authority.saveLessonProgress(profileIdOf(), lesson!.id, 'policy-progress', 100, true);
    const statusAfterLesson = await authority.read((db) => db.get<{ status: string }>(
      'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [profileIdOf(), course.id],
    ));
    expect(statusAfterLesson?.status).toBe('active');

    const detail = await projectDetail(authority, auth, token, 'zorunlu-proje') as { id: string; checklist: string[] };
    await saveProjectProgress(authority, auth, token, detail.id, {
      checkedIndexes: detail.checklist.map((_, index) => index), completed: true,
    });
    const statusAfterProject = await authority.read((db) => db.get<{ status: string }>(
      'SELECT status FROM local_enrollments WHERE profile_id = ? AND course_id = ?', [profileIdOf(), course.id],
    ));
    expect(statusAfterProject?.status).toBe('completed');
  });

  it('lets admins create, list and publish projects through the studio API', async () => {
    const courses = await handleAdminStudioAction(authority, { action: 'listCourses' }) as { items: { id: string }[] };
    const courseId = courses.items[0]!.id;
    const created = await handleAdminStudioAction(authority, {
      action: 'saveMiniProject',
      courseId,
      title: 'Yönetici Projesi',
      slug: 'yonetici-projesi',
      description: 'Açıklama',
      level: 'beginner',
      estimatedMinutes: 45,
      goals: ['Hedef'],
      requirements: ['Gereksinim'],
      steps: [{ title: 'Adım', description: 'Açıklama' }],
      starterCode: 'print(1)',
      starterLanguage: 'python',
      hints: ['İpucu'],
      expectedOutput: '1',
      solutionCode: 'print(1)',
      solutionLanguage: 'python',
      checklist: ['Madde 1', 'Madde 2'],
      published: true,
    }) as { id: string; published: boolean };
    expect(created.published).toBe(true);

    const adminList = await handleAdminStudioAction(authority, { action: 'listProjectsAdmin' }) as {
      items: { slug: string; courseTitle: string; published: boolean }[];
    };
    expect(adminList.items.find((item) => item.slug === 'yonetici-projesi')).toMatchObject({
      published: true,
      courseTitle: expect.any(String),
    });

    await expect(handleAdminStudioAction(authority, {
      action: 'saveMiniProject', courseId, title: 'Kopya', slug: 'yonetici-projesi', checklist: ['x'], published: false,
    })).rejects.toMatchObject({ status: 409 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveMiniProject', courseId, title: 'Süresiz', slug: 'suresiz', checklist: [], published: false,
    })).rejects.toMatchObject({ status: 400 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveMiniProject', courseId, title: 'Kötü Süre', slug: 'kotu-sure', estimatedMinutes: 3, checklist: ['x'], published: false,
    })).rejects.toMatchObject({ status: 400 });
  });
});
