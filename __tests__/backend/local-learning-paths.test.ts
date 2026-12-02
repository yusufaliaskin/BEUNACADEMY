import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  enrollLearningPath,
  learningPathDetail,
  listLearningPaths,
  myLearningPaths,
} from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('local learning paths', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-paths-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('seeds only real published courses into two discoverable paths', async () => {
    const listed = await listLearningPaths(authority) as {
      items: {
        id: string; slug: string; courseCount: number; estimatedMinutes: number; published?: boolean;
      }[];
    };
    expect(listed.items).toHaveLength(2);
    const software = listed.items.find((item) => item.slug === 'yazilim-temelleri');
    const data = listed.items.find((item) => item.slug === 'veri-ve-guvenlik');
    expect(software).toMatchObject({ courseCount: 2 });
    expect(data).toMatchObject({ courseCount: 3 });
    expect(software!.estimatedMinutes).toBeGreaterThan(0);
    expect(data!.estimatedMinutes).toBeGreaterThan(0);

    const softwareDetail = await learningPathDetail(authority, auth, null, 'yazilim-temelleri') as {
      purpose: string; audience: string; prerequisites: string[]; skills: string[]; nextSteps: string;
    };
    expect(softwareDetail.purpose.length).toBeGreaterThan(10);
    expect(softwareDetail.audience.length).toBeGreaterThan(10);
    expect(softwareDetail.prerequisites).toContain('Temel bilgisayar kullanımı');
    expect(softwareDetail.skills.length).toBeGreaterThanOrEqual(3);
    expect(softwareDetail.nextSteps.length).toBeGreaterThan(10);

    const guest = await learningPathDetail(authority, auth, null, 'yazilim-temelleri') as {
      enrolled: boolean; enrollmentStatus: string | null; courses: { slug: string; totalLessons: number }[];
    };
    expect(guest.enrolled).toBe(false);
    expect(guest.enrollmentStatus).toBeNull();
    expect(guest.courses.map((course) => course.slug)).toEqual(['python-temelleri', 'web-gelistirme']);
    expect(guest.courses.every((course) => course.totalLessons > 0)).toBe(true);
  });

  it('joins idempotently and derives path completion from real course progress', async () => {
    const grant = await auth.register({
      email: 'path@example.test', password: 'password123', displayName: 'Yolcu', acceptTerms: true,
    });
    const pathId = 'path-yazilim-temelleri';

    const first = await enrollLearningPath(authority, auth, grant.sessionToken, pathId) as { created: boolean };
    const second = await enrollLearningPath(authority, auth, grant.sessionToken, pathId) as { created: boolean };
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);

    const joined = await learningPathDetail(authority, auth, grant.sessionToken, 'yazilim-temelleri') as {
      enrolled: boolean; enrollmentStatus: string | null; percent: number;
      courses: { id: string; completed: boolean }[];
    };
    expect(joined.enrolled).toBe(true);
    expect(joined.enrollmentStatus).toBe('active');
    expect(joined.percent).toBe(0);

    // Complete every lesson of both path courses through the real progress write path.
    const courseIds = joined.courses.map((course) => course.id);
    await authority.transaction((tx) => tx.run(
      `UPDATE local_lessons SET completion_rule = 'view'
       WHERE module_id IN (SELECT id FROM local_modules WHERE course_id IN (?, ?))`,
      [courseIds[0]!, courseIds[1]!],
    ));
    const lessonRows = await authority.read((db) => db.all<{ id: string; course_id: string }>(
      `SELECT l.id, m.course_id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id
       WHERE m.course_id IN (?, ?) ORDER BY m.position, l.position`, [courseIds[0]!, courseIds[1]!],
    ));
    for (const courseId of courseIds) {
      await authority.enrollInCourse(grant.profile.id, courseId, `path-enroll-${courseId}`);
    }
    for (const [index, lesson] of lessonRows.entries()) {
      await authority.saveLessonProgress(grant.profile.id, lesson.id, `path-progress-${index}`, 100, true);
    }

    const completed = await learningPathDetail(authority, auth, grant.sessionToken, 'yazilim-temelleri') as {
      enrollmentStatus: string | null; percent: number; completedCourses: number;
      courses: { completed: boolean; percent: number }[];
    };
    expect(completed.courses.every((course) => course.completed)).toBe(true);
    expect(completed.completedCourses).toBe(2);
    expect(completed.percent).toBe(100);
    expect(completed.enrollmentStatus).toBe('completed');

    const mine = await myLearningPaths(authority, auth, grant.sessionToken) as {
      items: { slug: string; enrollmentStatus: string; percent: number }[];
    };
    expect(mine.items).toEqual([
      expect.objectContaining({ slug: 'yazilim-temelleri', enrollmentStatus: 'completed', percent: 100 }),
    ]);
  });
});
