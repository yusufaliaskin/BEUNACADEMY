import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalCourseBookmarksRepository } from '@/storage/authority/courseBookmarksRepository';
import { LocalLessonNotesRepository } from '@/storage/authority/lessonNotesRepository';
import { LocalNotificationsRepository } from '@/storage/authority/notificationsRepository';
import { LocalProfilePreferencesRepository } from '@/storage/authority/profilePreferencesRepository';
import { openLocalAuthority, type LocalAuthorityDatabase } from '@/storage/authority/database';
import { AUTHORITY_MIGRATIONS, migrateAuthority } from '@/storage/authority/migrations';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

const COURSE_ID = 'course-beun-python-101';
const COURSE_TITLE = 'Python Programlamaya Giriş';
const LESSON_ID = 'lesson-beun-python-m1-l1';

describe('local authority learner personal data', () => {
  let directory: string;
  let file: string;
  const authorities: LocalAuthorityDatabase[] = [];

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-personal-'));
    file = path.join(directory, 'beun_academy_local.db');
    authorities.length = 0;
  });

  afterEach(async () => {
    await Promise.all(authorities.map((authority) => authority.close().catch(() => undefined)));
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function openAuthority(): Promise<LocalAuthorityDatabase> {
    const authority = await openLocalAuthority(file, { openDriver: NodeSqliteDriver.open });
    authorities.push(authority);
    return authority;
  }

  async function createStudent(authority: LocalAuthorityDatabase, id: string): Promise<void> {
    await authority.transaction(async (tx) => {
      await tx.run('INSERT INTO local_accounts (id, normalized_email, created_at) VALUES (?, ?, ?)',
        [id, `${id}@example.test`, '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_profiles (id, display_name, created_at) VALUES (?, ?, ?)',
        [id, 'Student', '2026-01-01T00:00:00.000Z']);
      await tx.run('INSERT INTO local_roles (profile_id, role) VALUES (?, ?)', [id, 'student']);
    });
  }

  it('applies the additive v4 migration idempotently and exposes the new tables', async () => {
    const driver = await NodeSqliteDriver.open(file);
    await migrateAuthority(driver);
    await migrateAuthority(driver);
    const snapshot = await Promise.all([
      driver.all<{ version: number }>('SELECT version FROM local_schema_migrations ORDER BY version'),
      driver.all<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN
         ('local_lesson_notes', 'local_course_bookmarks', 'local_notifications', 'local_profile_preferences')
         ORDER BY name`,
      ),
      driver.get<{ integrity_check: string }>('PRAGMA integrity_check'),
    ]);
    await driver.close();
    expect(snapshot[0].map((row) => row.version)).toEqual(AUTHORITY_MIGRATIONS.map((migration) => migration.version));
    expect(AUTHORITY_MIGRATIONS.at(-1)?.version).toBe(13);
    expect(snapshot[1].map((row) => row.name)).toEqual([
      'local_course_bookmarks',
      'local_lesson_notes',
      'local_notifications',
      'local_profile_preferences',
    ]);
    expect(snapshot[2]?.integrity_check).toBe('ok');
  });

  it('upserts a single note per profile+lesson and isolates profiles', async () => {
    const authority = await openAuthority();
    await createStudent(authority, 'student-a');
    await createStudent(authority, 'student-b');
    const notes = new LocalLessonNotesRepository(authority);

    const first = await notes.upsert({ profileId: 'student-a', lessonId: LESSON_ID, body: 'ilk not' });
    expect(first).toMatchObject({
      profileId: 'student-a', lessonId: LESSON_ID, courseId: COURSE_ID, body: 'ilk not',
    });
    const second = await notes.upsert({ profileId: 'student-a', lessonId: LESSON_ID, body: 'güncel not' });
    expect(second.id).toBe(first.id);
    expect(second.body).toBe('güncel not');
    expect(second.createdAt).toBe(first.createdAt);
    expect(Date.parse(second.updatedAt)).toBeGreaterThanOrEqual(Date.parse(first.updatedAt));
    const count = await authority.read((db) => db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM local_lesson_notes WHERE profile_id = ?', ['student-a'],
    ));
    expect(count?.count).toBe(1);

    expect(await notes.get('student-a', LESSON_ID)).toEqual(second);
    expect(await notes.listByLesson('student-a', LESSON_ID)).toEqual([second]);
    expect(await notes.listByCourse('student-a', COURSE_ID)).toEqual([second]);

    // Another profile sees nothing and cannot delete the owner's note.
    expect(await notes.get('student-b', LESSON_ID)).toBeNull();
    expect(await notes.listByCourse('student-b', COURSE_ID)).toEqual([]);
    expect(await notes.delete('student-b', LESSON_ID)).toBe(false);
    expect(await notes.get('student-a', LESSON_ID)).toEqual(second);

    // The same lesson may hold a separate note per profile.
    const other = await notes.upsert({ profileId: 'student-b', lessonId: LESSON_ID, body: 'b notu' });
    expect(other.id).not.toBe(first.id);
    expect((await notes.get('student-a', LESSON_ID))?.body).toBe('güncel not');

    await expect(notes.upsert({ profileId: 'student-a', lessonId: LESSON_ID, body: '   ' })).rejects.toThrow();
    await expect(notes.upsert({ profileId: 'student-a', lessonId: 'lesson-missing', body: 'x' })).rejects.toThrow('bulunamadı');
    await expect(notes.upsert({ profileId: 'profile-missing', lessonId: LESSON_ID, body: 'x' })).rejects.toThrow('bulunamadı');

    expect(await notes.delete('student-a', LESSON_ID)).toBe(true);
    expect(await notes.get('student-a', LESSON_ID)).toBeNull();
    expect((await notes.get('student-b', LESSON_ID))?.body).toBe('b notu');
    await authority.close();
  });

  it('toggles course bookmarks idempotently with a unique profile+course row', async () => {
    const authority = await openAuthority();
    await createStudent(authority, 'student-a');
    await createStudent(authority, 'student-b');
    const bookmarks = new LocalCourseBookmarksRepository(authority);

    expect(await bookmarks.isBookmarked('student-a', COURSE_ID)).toBe(false);
    await expect(bookmarks.toggle('student-a', COURSE_ID)).resolves.toEqual({ bookmarked: true, changed: true });
    expect(await bookmarks.isBookmarked('student-a', COURSE_ID)).toBe(true);
    await expect(authority.transaction((tx) => tx.run(
      `INSERT INTO local_course_bookmarks (id, profile_id, course_id, created_at) VALUES (?, ?, ?, ?)`,
      ['duplicate-id', 'student-a', COURSE_ID, '2026-01-01T00:00:00.000Z'],
    ))).rejects.toThrow();
    await expect(bookmarks.toggle('student-a', COURSE_ID)).resolves.toEqual({ bookmarked: false, changed: true });
    const empty = await authority.read((db) => db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM local_course_bookmarks WHERE profile_id = ?', ['student-a'],
    ));
    expect(empty?.count).toBe(0);

    await expect(bookmarks.setBookmarked('student-a', COURSE_ID, true)).resolves.toEqual({ bookmarked: true, changed: true });
    await expect(bookmarks.setBookmarked('student-a', COURSE_ID, true)).resolves.toEqual({ bookmarked: true, changed: false });
    const listed = await bookmarks.list('student-a');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: COURSE_ID,
      title: COURSE_TITLE,
      categoryName: 'Python Programlama',
      categorySlug: 'python-programlama',
    });
    expect(Date.parse(listed[0]!.bookmarkedAt)).not.toBeNaN();

    expect(await bookmarks.isBookmarked('student-b', COURSE_ID)).toBe(false);
    expect(await bookmarks.list('student-b')).toEqual([]);
    await expect(bookmarks.setBookmarked('student-a', COURSE_ID, false)).resolves.toEqual({ bookmarked: false, changed: true });
    await expect(bookmarks.setBookmarked('student-a', COURSE_ID, false)).resolves.toEqual({ bookmarked: false, changed: false });
    await expect(bookmarks.toggle('student-a', 'course-missing')).rejects.toThrow('bulunamadı');
    await authority.close();
  });

  it('lists notifications newest first, tracks unread counts, and isolates profiles', async () => {
    const authority = await openAuthority();
    await createStudent(authority, 'student-a');
    await createStudent(authority, 'student-b');
    const notifications = new LocalNotificationsRepository(authority);

    const first = await notifications.create({
      id: 'notif-1', profileId: 'student-a', kind: 'achievement',
      title: 'Tebrikler', body: 'İlk ders tamamlandı', screenRoute: '/notifications',
    });
    await notifications.create({
      id: 'notif-2', profileId: 'student-a', kind: 'course_update', title: 'Yeni içerik',
    });
    expect(first.readAt).toBeNull();
    const listed = await notifications.list('student-a');
    expect(listed.map((item) => item.id)).toEqual(['notif-2', 'notif-1']);
    expect(listed.find((item) => item.id === 'notif-1')?.body).toBe('İlk ders tamamlandı');
    expect(await notifications.unreadCount('student-a')).toBe(2);

    expect(await notifications.markRead('student-b', 'notif-1')).toBe(false);
    expect(await notifications.unreadCount('student-a')).toBe(2);
    expect(await notifications.markRead('student-a', 'notif-1')).toBe(true);
    const readOnce = (await notifications.list('student-a')).find((item) => item.id === 'notif-1');
    expect(Date.parse(readOnce?.readAt ?? '')).not.toBeNaN();
    expect(await notifications.markRead('student-a', 'notif-1')).toBe(true);
    const readTwice = (await notifications.list('student-a')).find((item) => item.id === 'notif-1');
    expect(readTwice?.readAt).toBe(readOnce?.readAt);
    expect(await notifications.unreadCount('student-a')).toBe(1);
    expect(await notifications.markAllRead('student-a')).toBe(1);
    expect(await notifications.unreadCount('student-a')).toBe(0);
    expect(await notifications.markAllRead('student-a')).toBe(0);

    expect(await notifications.list('student-b')).toEqual([]);
    expect(await notifications.unreadCount('student-b')).toBe(0);
    expect((await notifications.list('student-a', { limit: 1 })).map((item) => item.id)).toEqual(['notif-2']);
    await expect(notifications.list('student-a', { limit: 0 })).rejects.toThrow();
    await expect(notifications.create({
      id: 'notif-3', profileId: 'student-a', kind: 'x', title: 'x', screenRoute: 'javascript:alert(1)',
    })).rejects.toThrow();
    await expect(notifications.create({
      id: 'notif-4', profileId: 'profile-missing', kind: 'x', title: 'x',
    })).rejects.toThrow('bulunamadı');
    await authority.close();
  });

  it('materializes preference defaults once and applies validated partial updates per profile', async () => {
    const authority = await openAuthority();
    await createStudent(authority, 'student-a');
    await createStudent(authority, 'student-b');
    const preferences = new LocalProfilePreferencesRepository(authority);

    const defaults = await preferences.get('student-a');
    expect(defaults).toMatchObject({
      profileId: 'student-a',
      language: 'tr',
      themePreference: 'system',
      timezone: 'Europe/Istanbul',
      dailyGoalMinutes: 15,
      notificationsEnabled: true,
      remindersEnabled: false,
      reminderTime: null,
      notifyCourseUpdates: true,
      notifyAchievements: true,
      notifyMissions: true,
      notifyWeeklySummary: true,
      videoAutoplay: false,
      wifiOnlyDownloads: false,
      reduceMotion: false,
      fontScale: 1,
      highContrast: false,
    });
    const again = await preferences.get('student-a');
    expect(again.createdAt).toBe(defaults.createdAt);
    const rows = await authority.read((db) => db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM local_profile_preferences WHERE profile_id = ?', ['student-a'],
    ));
    expect(rows?.count).toBe(1);

    const updated = await preferences.update('student-a', {
      videoAutoplay: true,
      wifiOnlyDownloads: true,
      notifyAchievements: false,
      dailyGoalMinutes: 30,
      themePreference: 'dark',
      language: 'en',
    });
    expect(updated).toMatchObject({
      videoAutoplay: true,
      wifiOnlyDownloads: true,
      notifyAchievements: false,
      dailyGoalMinutes: 30,
      themePreference: 'dark',
      language: 'en',
      notifyCourseUpdates: true,
    });
    expect(updated.createdAt).toBe(defaults.createdAt);
    const reminders = await preferences.update('student-a', { remindersEnabled: true, reminderTime: '09:30' });
    expect(reminders.reminderTime).toBe('09:30');
    expect((await preferences.update('student-a', { reminderTime: null })).reminderTime).toBeNull();

    const otherDefaults = await preferences.get('student-b');
    expect(otherDefaults.videoAutoplay).toBe(false);
    expect(otherDefaults.language).toBe('tr');

    await expect(preferences.update('student-a', { fontScale: 3 })).rejects.toThrow();
    await expect(preferences.update('student-a', { dailyGoalMinutes: 2 })).rejects.toThrow();
    await expect(preferences.update('student-a', { notifyCourseUpdates: 'yes' as unknown as boolean })).rejects.toThrow();
    await expect(preferences.update('student-a', { unknownField: true } as never)).rejects.toThrow();
    await expect(preferences.update('profile-missing', { videoAutoplay: true })).rejects.toThrow('bulunamadı');
    await authority.close();
  });
});