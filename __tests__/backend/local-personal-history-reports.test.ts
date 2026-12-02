import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createContentReport,
  handleAdminStudioAction,
  myQuizHistory,
  setAuthorityIdFactory,
} from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('quiz history and content reports', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;
  let token: string;
  let profileId: string;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-history-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    let counter = 0;
    setAuthorityIdFactory(() => `history-test-${++counter}`);
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
    const grant = await auth.register({
      email: 'history@example.test', password: 'password123', displayName: 'Geçmiş', acceptTerms: true,
    });
    token = grant.sessionToken;
    profileId = grant.profile.id;
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('lists stored attempts with quiz/course context and parsed outcome', async () => {
    await authority.transaction((tx) => tx.run(
      `INSERT INTO local_quiz_attempts
         (profile_id, operation_id, quiz_id, quiz_version, answers_json, result_json, submitted_at)
       VALUES (?, ?, 'quiz-beun-python-m1', 1, '{}', ?, ?)`,
      [
        profileId,
        'attempt-history-1',
        JSON.stringify({ earnedPoints: 8, totalPoints: 10, percent: 80, passed: true, review: [] }),
        '2026-11-30T10:00:00.000Z',
      ],
    ));

    const history = await myQuizHistory(authority, auth, token) as {
      items: {
        attemptId: string; quizId: string; courseId: string; quizTitle: string;
        courseTitle: string; percent: number; passed: boolean; submittedAt: string;
      }[];
    };
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      attemptId: 'attempt-history-1',
      quizId: 'quiz-beun-python-m1',
      courseId: 'course-beun-python-101',
      percent: 80,
      passed: true,
      submittedAt: '2026-11-30T10:00:00.000Z',
    });
    expect(history.items[0]!.courseTitle.length).toBeGreaterThan(0);
    expect(history.items[0]!.quizTitle.length).toBeGreaterThan(0);

    // Another account sees none of it.
    const other = await auth.register({
      email: 'other@example.test', password: 'password123', displayName: 'Diğer', acceptTerms: true,
    });
    const otherHistory = await myQuizHistory(authority, auth, other.sessionToken) as { items: unknown[] };
    expect(otherHistory.items).toEqual([]);
  });

  it('stores learner content reports and lets an admin triage them with audit', async () => {
    await expect(createContentReport(authority, auth, token, {
      category: 'unknown_category', message: 'Yanlış bilgi var',
    })).rejects.toMatchObject({ status: 400 });

    const created = await createContentReport(authority, auth, token, {
      category: 'wrong_info',
      message: 'Bu derste anlatılan döngü örneği hatalı görünüyor.',
      courseId: 'course-beun-python-101',
      lessonId: 'lesson-beun-python-m1-l1',
    }) as { id: string; status: string };
    expect(created.status).toBe('open');

    const listed = await handleAdminStudioAction(authority, { action: 'listContentReports' }, 'admin-1') as {
      items: { id: string; category: string; status: string; lessonId: string | null; reporterName: string | null }[];
    };
    expect(listed.items).toEqual([
      expect.objectContaining({
        id: created.id,
        category: 'wrong_info',
        status: 'open',
        lessonId: 'lesson-beun-python-m1-l1',
        reporterName: 'Geçmiş',
      }),
    ]);

    await handleAdminStudioAction(authority, {
      action: 'updateContentReport', reportId: created.id, status: 'resolved', resolutionNote: 'Ders metni düzeltildi.',
    }, 'admin-1');
    const resolved = await handleAdminStudioAction(authority, { action: 'listContentReports', status: 'resolved' }) as {
      items: { id: string; status: string }[];
    };
    expect(resolved.items).toEqual([expect.objectContaining({ id: created.id, status: 'resolved' })]);

    const audit = await handleAdminStudioAction(authority, { action: 'listAudit' }) as { items: { action: string }[] };
    expect(audit.items.some((entry) => entry.action === 'content_report.update')).toBe(true);
  });
});
