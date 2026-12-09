const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const sharedFiles = fs.readdirSync(sharedDir).filter((name) => /^\d{12}_.*\.sql$/.test(name)).sort();
const oldFiles = fs.readdirSync(migrationDir).filter((name) => /^00(?:1[2-9]|2\d|3[0-5])_.*\.sql$/.test(name)).sort();
const newFiles = fs.readdirSync(migrationDir).filter((name) => /^00(?:3[7-9]|40)_.*\.sql$/.test(name)).sort();
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');
const admin = '00000000-0000-4000-8000-000000000001';
const instructor = '00000000-0000-4000-8000-000000000002';
const student = '00000000-0000-4000-8000-000000000003';
const other = '00000000-0000-4000-8000-000000000004';
const legacy = '00000000-0000-4000-8000-000000000005';
const invitee = '00000000-0000-4000-8000-000000000006';
const revokedInvitee = '00000000-0000-4000-8000-000000000007';
const mediaPath = 'courses/course/lesson/video.mp4';

async function one(tx, sql, args = []) {
  const result = await tx.query(sql, args);
  return result.rows[0];
}

async function rejectsByCode(action, code) {
  await assert.rejects(action, (error) => {
    assert.equal(error.code, code, 'Unexpected SQLSTATE for ' + error.message);
    return true;
  });
}

async function withRole(db, id, callback, role = 'authenticated') {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE ' + role);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true)", [id, role]);
    return callback(tx);
  });
}

async function apply(db, files, dir = migrationDir) {
  for (const file of files) {
    try {
      await db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (error) {
      throw new Error(file + ' [' + error.code + '] ' + error.message, { cause: error });
    }
  }
}

async function main() {
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(fixtureFile, 'utf8'));
    await apply(db, sharedFiles, sharedDir);
    const bootstrapSql = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
    for (const name of ['is_content_manager', 'is_course_published', 'guard_profile_role']) {
      const functionSql = bootstrapSql.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
      await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + functionSql + '$$;');
    }
    await db.exec(`
      CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles
        FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();
    `);
    await db.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
      INSERT INTO public.courses(id,slug,category_id,title,published)
      SELECT id,id,'existing','Existing course',true
      FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
    `);
    for (const [prefix, table] of [['0001', 'user_preferences'], ['0002', 'user_levels']]) {
      const file = fs.readdirSync(migrationDir).find((name) => name.startsWith(prefix + '_'));
      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      const declaration = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
      await db.exec(declaration + sql.split(declaration)[1].split(';')[0] + ';');
    }
    await apply(db, oldFiles);
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,encrypted_password) select id, email, now(), 'fixture' from unnest($1::uuid[], $2::text[]) as u(id,email)",
      [[admin, instructor, student, other, legacy], ['admin@example.test', 'instructor@example.test', 'student@example.test', 'other@example.test', 'legacy@example.test']],
    );
    await db.exec('ALTER TABLE public.profiles DISABLE TRIGGER USER');
    await db.query("update public.profiles set role = 'admin' where id = $1", [admin]);
    await db.query("update public.profiles set role = 'instructor' where id in ($1,$2)", [instructor, other]);
    await db.query("update public.profiles set role = 'moderator' where id = $1", [legacy]);
    await db.exec('ALTER TABLE public.profiles ENABLE TRIGGER USER');
    await db.exec(`
      insert into public.categories (id,slug,name) values ('category','category','Category');
      insert into public.courses (id,slug,category_id,title,description,owner_id)
        values ('course','course','category','Course','A course description suitable for publication.', '${instructor}');
      insert into public.course_modules(id,course_id,name) values ('module','course','Module');
      insert into public.lessons(id,module_id,title,type) values ('lesson','module','Lesson','reading');
      insert into public.lesson_blocks(id,lesson_id,type,position,payload_json)
        values ('reading','lesson','markdown',1,'{"text":"Approved teaching content"}');
      insert into public.enrollments(profile_id,course_id) values ('${student}','course');
      insert into public.quizzes(id,lesson_id,course_id,title) values ('quiz','lesson','course','Quiz');
    `);
    if (!process.argv.includes('--baseline')) await apply(db, newFiles);
    await withRole(db, legacy, async (tx) => {
      const result = await tx.query('select public.is_content_manager() as allowed');
      assert.equal(result.rows[0].allowed, false, 'legacy role must not grant instructor access');
    });
    const historical = await one(db, "select count(*)::int as visible from public.courses where id like 'course-beun-%' and published and review_status = 'published'");
    assert.equal(historical.visible, 3, 'Existing published courses survive the migration');
    console.log('PASS shared migration rehearsal and legacy role isolation');

    await rejectsByCode(() => withRole(db, student, (tx) =>
      tx.query("update public.profiles set role = 'admin' where id = $1", [student])), '42501');
    await rejectsByCode(() => withRole(db, student, (tx) =>
      tx.query('select public.admin_promote_instructor($1)', ['student@example.test'])), '42501');
    await rejectsByCode(() => withRole(db, instructor, (tx) =>
      tx.query('select public.admin_promote_instructor($1)', ['instructor@example.test'])), '42501');
    await withRole(db, student, async (tx) => {
      assert.equal((await tx.query('select id from public.profiles where id = $1', [other])).rows.length, 0);
    });
    await rejectsByCode(() => withRole(db, student, (tx) => tx.query('select * from public.answer_options')), '42501');
    await withRole(db, other, async (tx) => {
      assert.equal((await one(tx, "select public.can_edit_course('course') as can_edit")).can_edit, false);
    });
    await withRole(db, admin, (tx) => tx.query("select public.admin_set_account_status($1, 'suspended')", [student]));
    await withRole(db, student, async (tx) => {
      assert.equal((await one(tx, 'select public.has_active_account() as active')).active, false);
      assert.equal((await tx.query('select id from public.enrollments')).rows.length, 0);
    });
    await rejectsByCode(() => withRole(db, student, (tx) =>
      tx.query("select public.enroll_course_self('course-beun-linux-101')")), '42501');
    await withRole(db, admin, (tx) => tx.query("select public.admin_set_account_status($1, 'active')", [student]));
    await withRole(db, student, async (tx) => {
      assert.equal((await tx.query("select id from public.enrollments where course_id = 'course'")).rows.length, 1);
    });
    await withRole(db, admin, (tx) => tx.query("select public.admin_assign_course_instructor('course',$1)", [other]));
    await withRole(db, other, async (tx) => {
      assert.equal((await tx.query("select course_id from public.course_assignments where course_id = 'course'")).rows.length, 1);
      assert.equal((await one(tx, "update public.courses set subtitle = 'Assigned editor' where id = 'course' returning subtitle")).subtitle,
        'Assigned editor');
    });
    await withRole(db, admin, (tx) => tx.query('select public.admin_revoke_instructor($1)', [other]));
    await withRole(db, other, async (tx) => {
      assert.equal((await one(tx, "select public.can_edit_course('course') as can_edit")).can_edit, false);
      assert.equal((await tx.query("select course_id from public.course_assignments where course_id = 'course'")).rows.length, 0);
    });
    console.log('PASS scoped role, assignment, revocation and stale-session account checks');

    const create = (email) => withRole(db, admin, (tx) =>
      one(tx, "select (public.admin_create_instructor_invitation($1,'First','Last')).id", [email]));
    await rejectsByCode(() => create('bad-address'), '22023');
    await rejectsByCode(() => create('student@example.test'), '23505');
    const invitation = await create(' INVITEE@example.test ');
    await rejectsByCode(() => create('invitee@example.test'), '23505');
    const claims = await withRole(db, admin, (tx) =>
      one(tx, 'select public.admin_begin_instructor_invitation_delivery($1) as claim', [invitation.id]));
    assert.equal(claims.claim.email, 'invitee@example.test');
    const duplicateDelivery = await withRole(db, admin, (tx) =>
      one(tx, 'select public.admin_begin_instructor_invitation_delivery($1) as claim', [invitation.id]));
    assert.equal(duplicateDelivery.claim.error, 'invite_rate_limited');
    await db.query('insert into auth.users(id,email,invited_at) values ($1,$2,now())', [invitee, claims.claim.email]);
    assert.equal((await one(db, 'select profile_id from public.user_settings where profile_id = $1', [invitee])).profile_id, invitee);
    await withRole(db, '', async (tx) => {
      const linked = await one(tx, 'select public.finish_instructor_invitation_delivery($1,$2,$3,$4) as ok',
        [invitation.id, claims.claim.deliveryId, invitee, admin]);
      assert.equal(linked.ok, true);
    }, 'service_role');
    await withRole(db, invitee, async (tx) => {
      const accept = await one(tx, 'select public.accept_instructor_invitation() as accepted');
      assert.equal(accept.accepted, false, 'unverified identity must still be a user');
    });
    await db.query("update auth.users set email_confirmed_at = now(), encrypted_password = 'fixture' where id = $1", [invitee]);
    for (const id of [invitee, invitee]) {
      await withRole(db, id, async (tx) => {
        const accept = await one(tx, 'select public.accept_instructor_invitation() as accepted');
        assert.equal(accept.accepted, true);
      });
    }
    assert.equal((await one(db, 'select status from public.instructor_invitations where id = $1', [invitation.id])).status, 'accepted');
    const cancelled = await create('cancelled@example.test');
    await db.query("insert into auth.users(id,email,invited_at,email_confirmed_at,encrypted_password) values ($1,'cancelled@example.test',now(),now(),'fixture')", [revokedInvitee]);
    await db.query('update public.instructor_invitations set auth_user_id = $1 where id = $2', [revokedInvitee, cancelled.id]);
    await withRole(db, admin, (tx) => tx.query('select public.admin_cancel_instructor_invitation($1)', [cancelled.id]));
    await withRole(db, revokedInvitee, async (tx) => {
      assert.equal((await one(tx, 'select public.accept_instructor_invitation() as accepted')).accepted, false);
    });
    const expired = await create('expired@example.test');
    await db.query("update public.instructor_invitations set expires_at = now() - interval '1 day' where id = $1", [expired.id]);
    await withRole(db, admin, async (tx) => {
      const { claim } = await one(tx, 'select public.admin_begin_instructor_invitation_delivery($1) as claim', [expired.id]);
      assert.equal(claim.error, 'invitation_expired');
    });
    console.log('PASS invitation validation, duplicate prevention, delivery, acceptance, cancellation and expiration');

    await withRole(db, instructor, async (tx) => {
      await tx.query("insert into storage.objects(bucket_id,name) values ('course-media',$1)", [mediaPath]);
      await tx.query("insert into public.lesson_blocks(id,lesson_id,type,position,payload_json) values ('video','lesson','youtube',2,jsonb_build_object('url','storage://course-media/' || $1::text))", [mediaPath]);
    });
    await withRole(db, student, async (tx) => {
      assert.equal((await tx.query("select id from storage.objects where bucket_id = 'course-media'")).rows.length, 0);
    });
    const saveBlocks = (id, blocks, version, title = null) => withRole(db, id, (tx) =>
      one(tx, "select public.api_save_lesson_blocks('lesson',$1::jsonb,$2,$3) as saved", [JSON.stringify(blocks), version, title]));
    const { blocks_version: version } = await one(db, "select blocks_version from public.lessons where id = 'lesson'");
    const videoBlock = { id: 'video', type: 'youtube', payload: { url: 'storage://course-media/' + mediaPath } };
    const readingBlock = { id: 'reading', type: 'markdown', payload: { text: 'Approved teaching content' } };
    await rejectsByCode(() => saveBlocks(other, [videoBlock], version), '42501');
    const brokenBlock = { type: 'youtube', payload: { url: 'storage://course-media/courses/course/lesson/missing.mp4' } };
    await rejectsByCode(() => saveBlocks(instructor, [brokenBlock], version, 'Title should roll back'), '22023');
    assert.equal((await one(db, "select title from public.lessons where id = 'lesson'")).title, 'Lesson');
    assert.deepEqual((await db.query("select id from public.lesson_blocks where lesson_id = 'lesson' order by position")).rows,
      [{ id: 'reading' }, { id: 'video' }], 'Failed edit preserves prior media and reading blocks');
    assert.equal((await saveBlocks(instructor, [videoBlock, readingBlock], version, 'Updated lesson')).saved, 2);
    assert.equal((await one(db, "select title from public.lessons where id = 'lesson'")).title, 'Updated lesson');
    assert.deepEqual((await db.query("select id from public.lesson_blocks where lesson_id = 'lesson' order by position")).rows,
      [{ id: 'video' }, { id: 'reading' }], 'Reordering preserves stable IDs');
    await rejectsByCode(() => saveBlocks(instructor, [videoBlock], version), '40001');
    const savedLesson = await one(db, "select blocks_version from public.lessons where id = 'lesson'");
    assert.equal(savedLesson.blocks_version, version + 1);
    await withRole(db, instructor, (tx) => tx.query(
      "insert into public.lesson_blocks(id,lesson_id,type,position,payload_json) values ('resource','lesson','resource',3,'{}')",
    ));
    await rejectsByCode(() => saveBlocks(instructor, [videoBlock, readingBlock], savedLesson.blocks_version), '40001');
    await withRole(db, instructor, (tx) => tx.query("delete from public.lesson_blocks where id = 'resource'"));
    console.log('PASS atomic lesson blocks, rollback and stale-edit protection');
    await withRole(db, instructor, async (tx) => {
      const questions = [{ type: 'single', prompt: 'Question', options: [{ label: 'Answer', isCorrect: true }] }];
      await tx.query("select public.api_save_quiz_questions('quiz',$1::jsonb)", [JSON.stringify(questions)]);
      const edit = await one(tx, "select public.api_studio_quiz_detail('quiz') as detail");
      assert.equal(edit.detail.id, 'quiz');
      assert.equal(edit.detail.questions[0].options[0].isCorrect, true);
    });
    await rejectsByCode(() => withRole(db, student, (tx) =>
      tx.query("select public.api_studio_quiz_detail('quiz')")), '42501');
    await rejectsByCode(() => withRole(db, other, (tx) =>
      tx.query("select public.api_studio_quiz_detail('quiz')")), '42501');
    await withRole(db, instructor, (tx) => tx.query("select public.instructor_submit_review('course')"));
    await rejectsByCode(() => withRole(db, instructor, (tx) =>
      tx.query("update public.lessons set title = 'Different' where id = 'lesson'")), '55000');
    await rejectsByCode(() => withRole(db, admin, (tx) =>
      tx.query("select public.admin_review_course('course','approve',null,0)")), '40001');
    await rejectsByCode(() => withRole(db, admin, (tx) =>
      tx.query("select public.admin_review_course('course','publish',null,1)")), '22023');
    await withRole(db, admin, (tx) => tx.query("select public.admin_review_course('course','request_changes','Check readability',1)"));
    await withRole(db, instructor, (tx) => tx.query("update public.lessons set title = 'Reviewed lesson' where id = 'lesson'"));
    await withRole(db, instructor, (tx) => tx.query("select public.instructor_submit_review('course')"));
    await rejectsByCode(() => withRole(db, admin, (tx) =>
      tx.query("select public.admin_review_course('course','approve',null,1)")), '40001');
    await withRole(db, admin, (tx) => tx.query("select public.admin_review_course('course','approve',null,2)"));
    await withRole(db, admin, async (tx) => {
      assert.equal((await one(tx, "select public.api_publish_course('course') as publication")).publication.revision, 2);
    });
    const published = await one(db, `
      select r.revision, r.snapshot_json #>> '{lessons,0,title}' as title
      from public.course_revisions r join public.publication_receipts p
        on p.course_id = r.course_id and p.revision = r.revision
      where r.course_id = 'course' and r.status = 'published'
    `);
    assert.deepEqual(published, { revision: 2, title: 'Reviewed lesson' });
    await rejectsByCode(() => withRole(db, admin, (tx) =>
      tx.query("update public.lessons set title = 'Unapproved replacement' where id = 'lesson'")), '55000');
    await rejectsByCode(() => withRole(db, admin, (tx) =>
      tx.query("delete from public.courses where id = 'course'")), '55000');
    console.log('PASS revision state machine, stale approval, shared publication and historical protection');

    await withRole(db, student, async (tx) => {
      assert.equal((await tx.query("select id from storage.objects where name = $1", [mediaPath])).rows.length, 1);
    });
    await withRole(db, other, async (tx) => {
      assert.equal((await tx.query("select id from storage.objects where name = $1", [mediaPath])).rows.length, 0);
    });
    await withRole(db, instructor, async (tx) => {
      assert.equal((await tx.query("delete from storage.objects where name = $1 returning id", [mediaPath])).rows.length, 0);
    });
    await rejectsByCode(() => db.query('delete from storage.objects where name = $1', [mediaPath]), '55000');
    console.log('PASS private media authorization and in-use object protection');
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});

