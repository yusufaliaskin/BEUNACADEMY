import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  handleAdminStudioAction,
  setAuthorityIdFactory,
  listLocalNotifications,
  markAllLocalNotificationsRead,
  markLocalNotificationRead,
} from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { LocalAuthService } from '@/storage/authority/localAuthService';
import { NodePasswordCrypto } from '@/storage/authority/passwordCrypto.node';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

const COURSE_ID = 'course-beun-python-101';

describe('local notification inbox', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let auth: LocalAuthService;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-notifications-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    let counter = 0;
    setAuthorityIdFactory(() => `notify-test-${++counter}`);
    auth = new LocalAuthService({ authority, crypto: new NodePasswordCrypto() });
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function register(email: string) {
    return auth.register({ email, password: 'password123', displayName: 'Öğrenci', acceptTerms: true });
  }

  it('creates one real course-published notification per enrolled learner and isolates inboxes', async () => {
    const learnerA = await register('learner-a@example.test');
    const learnerB = await register('learner-b@example.test');
    await authority.enrollInCourse(learnerA.profile.id, COURSE_ID, 'enroll-a');
    await authority.enrollInCourse(learnerB.profile.id, COURSE_ID, 'enroll-b');

    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: COURSE_ID, published: false });
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: COURSE_ID, published: true });

    const inboxA = await listLocalNotifications(authority, auth, learnerA.sessionToken);
    expect(inboxA.items).toHaveLength(1);
    expect(inboxA.items[0]).toMatchObject({
      profileId: learnerA.profile.id,
      kind: 'course_published',
      screenRoute: `/course/${COURSE_ID}`,
      read: false,
      readAt: null,
    });
    expect(inboxA.items[0]!.title).toContain('yeniden yayında');

    // Re-publishing an already-public course is not a new content event.
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: COURSE_ID, published: true });
    const afterReplay = await listLocalNotifications(authority, auth, learnerA.sessionToken);
    expect(afterReplay.items).toHaveLength(1);

    const inboxB = await listLocalNotifications(authority, auth, learnerB.sessionToken);
    expect(inboxB.items).toHaveLength(1);
    expect(inboxB.items[0]!.profileId).toBe(learnerB.profile.id);

    const third = await register('outsider@example.test');
    const outsiderInbox = await listLocalNotifications(authority, auth, third.sessionToken);
    expect(outsiderInbox.items).toHaveLength(0);
  });

  it('marks single and all notifications read for the session profile only', async () => {
    const learner = await register('reader@example.test');
    const other = await register('other@example.test');
    await authority.enrollInCourse(learner.profile.id, COURSE_ID, 'enroll-reader');
    await authority.transaction((tx) => tx.run(
      `INSERT INTO local_notifications (id, profile_id, kind, title, body, screen_route, read_at, created_at)
       VALUES (?, ?, 'system', ?, NULL, '/notifications', NULL, ?)`,
      ['note-1', learner.profile.id, 'İlk bildirim', '2026-01-01T00:00:00.000Z'],
    ));
    await authority.transaction((tx) => tx.run(
      `INSERT INTO local_notifications (id, profile_id, kind, title, body, screen_route, read_at, created_at)
       VALUES (?, ?, 'system', ?, NULL, NULL, NULL, ?)`,
      ['note-2', learner.profile.id, 'İkinci bildirim', '2026-01-02T00:00:00.000Z'],
    ));

    await markLocalNotificationRead(authority, auth, learner.sessionToken, 'note-1');
    const afterOne = await listLocalNotifications(authority, auth, learner.sessionToken);
    expect(afterOne.items.find((item) => item.id === 'note-1')?.read).toBe(true);
    expect(afterOne.items.find((item) => item.id === 'note-2')?.read).toBe(false);

    // A different profile cannot mark the learner's notification or read its state.
    await expect(markLocalNotificationRead(authority, auth, other.sessionToken, 'note-1')).rejects.toMatchObject({ status: 404 });
    expect((await listLocalNotifications(authority, auth, other.sessionToken)).items).toHaveLength(0);

    const all = await markAllLocalNotificationsRead(authority, auth, learner.sessionToken);
    expect(all.updated).toBe(1);
    const afterAll = await listLocalNotifications(authority, auth, learner.sessionToken);
    expect(afterAll.items.every((item) => item.read)).toBe(true);
  });

  it('requires an authenticated session for every inbox operation', async () => {
    await expect(listLocalNotifications(authority, auth, null)).rejects.toMatchObject({ status: 401 });
    await expect(markLocalNotificationRead(authority, auth, null, 'note-1')).rejects.toMatchObject({ status: 401 });
    await expect(markAllLocalNotificationsRead(authority, auth, null)).rejects.toMatchObject({ status: 401 });
  });
});
