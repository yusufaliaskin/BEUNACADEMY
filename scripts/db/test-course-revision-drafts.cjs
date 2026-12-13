const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const sharedFiles = fs.readdirSync(sharedDir).filter((name) => /^\d{12}_.*\.sql$/.test(name)).sort();
const appFiles = fs.readdirSync(migrationDir).filter((name) => /^(?:00(?:1[2-9]|2\d|3[0-5]|3[7-9]|4[0-9]|5[0-9]|6[0-9])|2026\d{10})_.*\.sql$/.test(name)).sort();
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');
const admin = '00000000-0000-4000-8000-000000000001';
const learner = '00000000-0000-4000-8000-000000000002';
const instructor = '00000000-0000-4000-8000-000000000003';
const revisionAuthors = [
  '00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000007',
  '00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000009',
];

async function apply(db, files, dir) {
  for (const file of files) {
    try { await db.exec(fs.readFileSync(path.join(dir,file),'utf8')); }
    catch (error) { throw new Error(file + ': ' + error.message,{cause:error}); }
  }
}

async function asAccount(db, accountId, callback) {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE authenticated');
    await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [accountId]);
    return callback(tx);
  });
}

const asAdmin = (db, callback) => asAccount(db, admin, callback);
const asInstructor = (db, callback) => asAccount(db, instructor, callback);

async function approvedRevision(db, editSnapshot, authorId) {
  let revision = await asAccount(db, authorId, async (tx) => (await tx.query(
    "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
  editSnapshot(revision.snapshot);
  revision = await asAccount(db, authorId, async (tx) => (await tx.query(
    'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
    ['revision-course',revision.revision,revision.updatedAt,JSON.stringify(revision.snapshot)])).rows[0].dto);
  let flow = await asAccount(db, authorId, async (tx) => (await tx.query(
    'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
    ['revision-course',revision.revision,revision.updatedAt])).rows[0].dto);
  flow = await asAdmin(db, async (tx) => (await tx.query(
    "select public.api_review_course_revision($1,$2,'approve',null,$3) as dto",
    ['revision-course',revision.revision,flow.updatedAt])).rows[0].dto);
  return { revision, flow };
}

async function assertRemovalRejected(db, editSnapshot, codeText, authorId) {
  const { revision, flow } = await approvedRevision(db, editSnapshot, authorId);
  await assert.rejects(asAdmin(db, (tx) => tx.query(
    'select public.api_publish_course_revision($1,$2,$3)',
    ['revision-course',revision.revision,flow.updatedAt])),
    (error) => error.code === '22023' && error.message.includes(codeText));
}

async function main() {
  const db = new PGlite();
  try {
    await db.exec(fs.readFileSync(fixtureFile, 'utf8'));
    await apply(db, sharedFiles.slice(0, 1), sharedDir);
    await db.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('existing','existing','Existing catalogue');
      INSERT INTO public.courses(id,slug,category_id,title,published)
        SELECT id,id,'existing','Existing course',true
        FROM unnest(ARRAY['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) AS courses(id);
    `);
    await apply(db, sharedFiles.slice(1), sharedDir);
    const bootstrap = fs.readFileSync(path.join(migrationDir, '0004_rls_grants_views_and_triggers.sql'), 'utf8');
    for (const name of ['is_content_manager','is_course_published','guard_profile_role']) {
      const body = bootstrap.split('CREATE OR REPLACE FUNCTION public.' + name + '(')[1].split('$$;')[0];
      await db.exec('CREATE OR REPLACE FUNCTION public.' + name + '(' + body + '$$;');
    }
    await db.exec(`CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();`);
    await apply(db, appFiles.filter((name) => /^00(?:1[2-9]|2\d|3[0-5])_/.test(name)), migrationDir);
    for (const [prefix, table] of [['0001','user_preferences'],['0002','user_levels']]) {
      const file = fs.readdirSync(migrationDir).find((name) => name.startsWith(prefix + '_'));
      const sql = fs.readFileSync(path.join(migrationDir,file),'utf8');
      const declaration = 'CREATE TABLE IF NOT EXISTS public.' + table + ' (';
      await db.exec(declaration + sql.split(declaration)[1].split(';')[0] + ';');
    }
    await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'admin@example.test',now(),'fixture')", [admin]);
    await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'learner@example.test',now(),'fixture')", [learner]);
    await db.query("insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,'instructor@example.test',now(),'fixture')", [instructor]);
    for (const [index, id] of revisionAuthors.entries()) {
      await db.query('insert into auth.users(id,email,email_confirmed_at,encrypted_password) values ($1,$2,now(),\'fixture\')',
        [id,`revision-author-${index+1}@example.test`]);
    }
    await db.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER`);
    await db.query("update public.profiles set role='admin' where id=$1", [admin]);
    await db.query("update public.profiles set role='instructor' where id=$1", [instructor]);
    await db.query("update public.profiles set role='admin' where id=any($1::uuid[])", [revisionAuthors]);
    await db.exec(`ALTER TABLE public.profiles ENABLE TRIGGER USER`);
    await asAdmin(db, (tx) => tx.exec(`
      INSERT INTO public.categories(id,slug,name) VALUES ('revision-category','revision-category','Revision');
      INSERT INTO public.courses(id,slug,category_id,title,description,published,owner_id)
        VALUES ('revision-course','revision-course','revision-category','Original title',
          'A published course description with sufficient length.',true,'${instructor}');
      INSERT INTO public.course_modules(id,course_id,name) VALUES ('revision-module','revision-course','Original module');
      INSERT INTO public.lessons(id,module_id,title,type) VALUES ('revision-lesson','revision-module','Original lesson','reading');
      INSERT INTO public.lesson_blocks(id,lesson_id,type,position,payload_json)
        VALUES ('revision-block','revision-lesson','markdown',1,'{"text":"Original text","format":"markdown"}');
    `));
    await db.exec(`
      CREATE TABLE IF NOT EXISTS public.learning_notes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
        body text NOT NULL,
        deleted_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS public.saved_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        item_type text NOT NULL,
        item_id text NOT NULL,
        bookmarked boolean NOT NULL DEFAULT true,
        deleted_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (profile_id, item_type, item_id)
      );
    `);
    await db.query("insert into public.enrollments(profile_id,course_id) values ($1,'revision-course')", [learner]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[admin]);
    await apply(db, appFiles.filter((name) => /^(?:00(?:3[7-9]|4[0-9]|5[0-9]|6[0-9])|2026\d{10})_/.test(name)), migrationDir);
    await db.query("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claim.role','',false)");
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0041_revision_drafts.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0044_publish_revision.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0045_publication_contract.sql'),'utf8'));

    // Published curricula cannot be changed through direct lesson inserts or moves.
    await asAdmin(db, (tx) => tx.exec(`
      INSERT INTO public.courses(id,slug,category_id,title)
        VALUES ('guard-draft','guard-draft','revision-category','Guard draft');
      INSERT INTO public.course_modules(id,course_id,name)
        VALUES ('guard-module','guard-draft','Draft module');
      INSERT INTO public.lessons(id,module_id,title,type)
        VALUES ('guard-lesson','guard-module','Draft lesson','reading');
    `));
    await assert.rejects(asAdmin(db, (tx) => tx.exec(`
      INSERT INTO public.lessons(id,module_id,title,type)
        VALUES ('guard-published-insert','revision-module','Forbidden','reading')
    `)), (error) => error.code === '55000' && /course_content_frozen/.test(error.message));
    await assert.rejects(asAdmin(db, (tx) => tx.exec(`
      UPDATE public.lessons SET module_id='revision-module' WHERE id='guard-lesson'
    `)), (error) => error.code === '22023' && /curriculum_parent_immutable/.test(error.message));
    assert.equal((await db.query("select module_id from public.lessons where id='guard-lesson'")).rows[0].module_id, 'guard-module');
    console.log('PASS lesson insert and move respect published curriculum freeze');

    // Unreferenced draft content remains removable at each curriculum level.
    for (const level of ['lesson', 'module', 'course']) {
      const id = `cascade-${level}`;
      await asAdmin(db, (tx) => tx.exec(`
        INSERT INTO public.courses(id,slug,category_id,title)
          VALUES ('${id}','${id}','revision-category','Cascade draft');
        INSERT INTO public.course_modules(id,course_id,name)
          VALUES ('${id}-module','${id}','Module');
        INSERT INTO public.lessons(id,module_id,title,type)
          VALUES ('${id}-lesson','${id}-module','Lesson','reading');
        INSERT INTO public.lesson_blocks(id,lesson_id,type,position,payload_json)
          VALUES ('${id}-block','${id}-lesson','markdown',1,'{"text":"Draft"}');
        INSERT INTO public.lesson_assets(lesson_id,kind,uri)
          VALUES ('${id}-lesson','file','https://example.test/asset');
      `));
      const target = level === 'lesson' ? ['lessons', `${id}-lesson`]
        : level === 'module' ? ['course_modules', `${id}-module`] : ['courses', id];
      await asAdmin(db, (tx) => tx.query(`delete from public.${target[0]} where id=$1`, [target[1]]));
      const remaining = await db.query(`select
        (select count(*)::int from public.lessons where id=$1) as lessons,
        (select count(*)::int from public.lesson_blocks where lesson_id=$1) as blocks,
        (select count(*)::int from public.lesson_assets where lesson_id=$1) as assets`, [`${id}-lesson`]);
      assert.deepEqual(remaining.rows[0], { lessons: 0, blocks: 0, assets: 0 });
    }
    console.log('PASS draft lesson, module and course deletion cascades');

    await asAdmin(db, async (tx) => {
      await tx.exec(`INSERT INTO public.courses(id,slug,category_id,title)
        VALUES ('cover-draft','cover-draft','revision-category','Cover draft')`);
      await tx.query("insert into storage.objects(bucket_id,name) values ('course-covers',$1)",
        ['courses/cover-draft/covers/00000000-0000-4000-8000-000000000008.png']);
      const removed = await tx.query("delete from storage.objects where bucket_id='course-covers' returning name");
      assert.equal(removed.rows.length, 0);
    });
    await assert.rejects(() => asAdmin(db, (tx) => tx.query(
      "insert into storage.objects(bucket_id,name) values ('course-covers',$1)",
      ['courses/revision-course/covers/00000000-0000-4000-8000-000000000009.png'],
    )), { code: '42501' });
    console.log('PASS draft cover insertion and published cover protection');

    // Simulate pre-existing malformed legacy aliases without permitting new ones.
    const legacyBad = 'courses/revision-course/revision-lesson/legacy-bad.mp4';
    const legacyOther = 'courses/revision-course/revision-lesson/legacy-other.mp4';
    const legacyGood = 'courses/revision-course/revision-lesson/legacy-good.mp4';
    const unrelated = 'courses/revision-course/revision-lesson/unrelated.mp4';
    for (const name of [legacyBad, legacyOther, legacyGood, unrelated]) {
      await db.query("insert into storage.objects(bucket_id,name) values ('course-media',$1)", [name]);
    }
    await db.exec('ALTER TABLE public.lesson_blocks DISABLE TRIGGER USER');
    await db.query(`insert into public.lesson_blocks(id,lesson_id,type,position,payload_json) values
      ('legacy-conflict','revision-lesson','video',2,jsonb_build_object('uri','storage://course-media/' || $1::text,'url','storage://course-media/' || $2::text)),
      ('legacy-valid','revision-lesson','video',3,jsonb_build_object('uri','storage://course-media/' || $3::text))`,
    [legacyBad,legacyOther,legacyGood]);
    await db.exec('ALTER TABLE public.lesson_blocks ENABLE TRIGGER USER');
    await assert.rejects(db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [instructor]);
      const captured = (await tx.query("select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto;
      const pinned = await tx.query(`select count(*)::int as n from app_private.revision_media_refs mr
        join public.course_revisions r on r.id=mr.revision_id
        join storage.objects o on o.id=mr.object_id
        where r.course_id='revision-course' and r.revision=$1 and o.name=any($2::text[])`,
      [captured.revision,[legacyBad,legacyOther,legacyGood]]);
      assert.equal(pinned.rows[0].n, 3);
      throw new Error('rollback captured legacy fixture');
    }), /rollback captured legacy fixture/);
    const legacyAccess = await asAccount(db, learner, (tx) => tx.query(
      'select public.can_access_course_media($1,false) as bad, public.can_access_course_media($2,false) as good',
      [legacyBad,legacyGood]));
    assert.deepEqual(legacyAccess.rows[0], { bad: false, good: true });
    assert.equal((await db.query("delete from storage.objects where name=$1 returning id", [unrelated])).rows.length, 1);
    await assert.rejects(db.query('delete from storage.objects where name=$1', [legacyOther]),
      (error) => error.code === '55000' && /course_media_in_use/.test(error.message));
    await db.exec('ALTER TABLE public.lesson_blocks DISABLE TRIGGER USER');
    await db.exec("delete from public.lesson_blocks where id in ('legacy-conflict','legacy-valid')");
    await db.exec('ALTER TABLE public.lesson_blocks ENABLE TRIGGER USER');
    await db.query('delete from storage.objects where name=any($1::text[])', [[legacyBad,legacyOther,legacyGood]]);
    console.log('PASS unrelated legacy conflicts do not block media access or cleanup');

    let draft = await asInstructor(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
    const draftVideoPath = 'courses/revision-course/draft-video-lesson/video.mp4';
    const putDraftVideo = () => asInstructor(db, (tx) => tx.query(
      "insert into storage.objects(bucket_id,name) values ('course-media',$1)", [draftVideoPath]));
    await assert.rejects(putDraftVideo(), { code: '42501' });
    draft.snapshot.lessons.push({ id: 'draft-video-lesson', module_id: 'revision-module', title: 'Draft video', type: 'video' });
    draft = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(draft.snapshot)])).rows[0].dto);
    await putDraftVideo();
    assert.equal((await asAccount(db, learner, (tx) => tx.query(
      "select id from storage.objects where bucket_id='course-media' and name=$1", [draftVideoPath]))).rows.length, 0);
    draft.snapshot.blocks.push({ id: 'draft-video-block', lesson_id: 'draft-video-lesson', type: 'video', position: 1,
      payload_json: { uri: `storage://course-media/${draftVideoPath}` } });
    draft = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(draft.snapshot)])).rows[0].dto);
    assert.equal((await asInstructor(db, (tx) => tx.query(
      "delete from storage.objects where bucket_id='course-media' and name=$1 returning id", [draftVideoPath]))).rows.length, 0);
    const conflicting = structuredClone(draft.snapshot);
    conflicting.blocks.find((block) => block.id === 'draft-video-block').payload_json.url = 'https://example.test/other.mp4';
    await assert.rejects(asInstructor(db, (tx) => tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb)',
      ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(conflicting)])),
      (error) => error.code === '22023' && /course_media_conflicting_uri/.test(error.message));
    draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => block.id !== 'draft-video-block');
    draft.snapshot.lessons = draft.snapshot.lessons.filter((lesson) => lesson.id !== 'draft-video-lesson');
    draft = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(draft.snapshot)])).rows[0].dto);
    // Cleanup as the owner after dropping the saved draft reference.
    await db.query("delete from storage.objects where bucket_id='course-media' and name=$1", [draftVideoPath]);
    console.log('PASS draft video authorization, private legacy URI and reference protection');
    await assert.rejects(() => asAccount(db, learner, (tx) => tx.query(
      'select public.api_get_course_revision($1,$2)', ['revision-course',draft.revision],
    )), { code: '42501' });
    const originalIds = ['revision-module','revision-lesson','revision-block'];
    draft.snapshot.course.title = 'Edited title';
    draft.snapshot.course.description = 'An edited description that stays comfortably above twenty characters.';
    draft.snapshot.modules[0].name = 'Edited module';
    draft.snapshot.lessons[0].title = 'Edited lesson';
    draft.snapshot.blocks[0].payload_json.text = 'Edited instructional text';
    draft = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(draft.snapshot)])).rows[0].dto);
    const visibleCourse = () => asAccount(db, learner, async (tx) => (await tx.query(`
      select c.title,b.payload_json->>'text' as block_text
      from public.courses c join public.course_modules m on m.course_id=c.id
      join public.lessons l on l.module_id=m.id join public.lesson_blocks b on b.lesson_id=l.id
      where c.id='revision-course'`)).rows[0]);
    assert.deepEqual(await visibleCourse(), { title: 'Original title', block_text: 'Original text' });
    let submitted = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
      ['revision-course',draft.revision,draft.updatedAt])).rows[0].dto);
    const changes = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_review_course_revision($1,$2,'request_changes','Add closing punctuation',$3) as dto",
      ['revision-course',draft.revision,submitted.updatedAt])).rows[0].dto);
    assert.equal(changes.status, 'changes_requested');
    changes.snapshot.blocks[0].payload_json.text = 'Edited instructional text.';
    draft = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',changes.revision,changes.updatedAt,JSON.stringify(changes.snapshot)])).rows[0].dto);
    submitted = await asInstructor(db, async (tx) => (await tx.query(
      'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
      ['revision-course',draft.revision,draft.updatedAt])).rows[0].dto);
    const approved = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_review_course_revision($1,$2,'approve',null,$3) as dto",
      ['revision-course',draft.revision,submitted.updatedAt])).rows[0].dto);
    const published = await asAdmin(db, async (tx) => (await tx.query(
      'select public.api_publish_course_revision($1,$2,$3) as dto',
      ['revision-course',draft.revision,approved.updatedAt])).rows[0].dto);
    assert.equal(published.status,'published');
    assert.equal(published.contentVersion,2);
    assert.equal((await db.query("select review_revision from public.courses where id='revision-course'")).rows[0].review_revision,
      draft.revision);
    const rows = await db.query(`select c.title,c.description,c.content_version,m.name as module_name,
      l.title as lesson_title,b.id as block_id,b.payload_json->>'text' as block_text
      from public.courses c join public.course_modules m on m.course_id=c.id
      join public.lessons l on l.module_id=m.id join public.lesson_blocks b on b.lesson_id=l.id
      where c.id='revision-course'`);
    assert.deepEqual(rows.rows[0], {
      title:'Edited title', description:'An edited description that stays comfortably above twenty characters.',
      content_version:2, module_name:'Edited module', lesson_title:'Edited lesson',
      block_id:originalIds[2], block_text:'Edited instructional text.',
    });
    assert.deepEqual(await visibleCourse(), { title: 'Edited title', block_text: 'Edited instructional text.' });

    await asAdmin(db, async (tx) => {
      let topology = (await tx.query(
        "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto;
      const snap = topology.snapshot;
      snap.modules.unshift({
        id: 'revision-module-2', course_id: 'revision-course', name: 'Added module',
        description: 'Draft module', position: 0,
      });
      snap.lessons.push({
        id: 'revision-lesson-2', module_id: 'revision-module-2', title: 'Added lesson',
        type: 'reading', position: 1, completion_rule: 'view', preview: false, xp_reward: 10, blocks_version: 1,
      });
      snap.blocks.push({
        id: 'revision-block-2', lesson_id: 'revision-lesson-2', type: 'markdown', position: 1,
        payload_json: { text: 'Brand new lesson body', format: 'markdown' },
      });
      snap.quizzes.push({
        id: 'revision-quiz', lesson_id: 'revision-lesson-2', course_id: 'revision-course',
        title: 'Added quiz', pass_percent: 60, question_count: 1, xp_reward: 15, position: 1, quiz_version: 1,
      });
      snap.questions.push({
        id: 'revision-question', quiz_id: 'revision-quiz', type: 'single', prompt: 'Pick one',
        payload_json: {}, explanation: 'Because', points: 10, position: 1,
      });
      snap.options.push(
        { id: 'revision-option-a', question_id: 'revision-question', label: 'A', is_correct: true, position: 1 },
        { id: 'revision-option-b', question_id: 'revision-question', label: 'B', is_correct: false, position: 2 },
      );
      snap.finals.push({
        id: 'revision-final', course_id: 'revision-course', title: 'Added final', description: 'Final',
        version: 1, pass_percent: 70, published: true,
      });
      snap.finalQuestions.push({
        id: 'revision-final-question', final_id: 'revision-final', type: 'single',
        prompt: 'Final pick', payload_json: {}, points: 10, position: 1,
      });
      snap.finalOptions.push(
        { id: 'revision-final-option-a', question_id: 'revision-final-question', label: 'A', is_correct: true, position: 1 },
        { id: 'revision-final-option-b', question_id: 'revision-final-question', label: 'B', is_correct: false, position: 2 },
      );
      snap.projects.push({
        id: 'revision-project', course_id: 'revision-course', slug: 'revision-project',
        title: 'Added project', description: 'Project', level: 'beginner', estimated_minutes: 30,
        goals_json: [], requirements_json: [], steps_json: [], starter_code: '', starter_language: 'python',
        hints_json: [], expected_output: '', solution_code: '', solution_language: 'python',
        checklist_json: [], published: true,
      });
      topology = (await tx.query(
        'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
        ['revision-course',topology.revision,topology.updatedAt,JSON.stringify(snap)])).rows[0].dto;
      const publishedVideoPath = 'courses/revision-course/revision-lesson-2/published-video.mp4';
      await tx.query("insert into storage.objects(bucket_id,name) values ('course-media',$1)", [publishedVideoPath]);
      topology.snapshot.blocks.push({ id: 'revision-video-2', lesson_id: 'revision-lesson-2', type: 'video', position: 2,
        payload_json: { uri: `storage://course-media/${publishedVideoPath}` } });
      topology = (await tx.query(
        'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
        ['revision-course',topology.revision,topology.updatedAt,JSON.stringify(topology.snapshot)])).rows[0].dto;
      let flow = (await tx.query(
        'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
        ['revision-course',topology.revision,topology.updatedAt])).rows[0].dto;
      flow = (await tx.query(
        "select public.api_review_course_revision($1,$2,'approve',null,$3) as dto",
        ['revision-course',topology.revision,flow.updatedAt])).rows[0].dto;
      const publishedTopology = (await tx.query(
        'select public.api_publish_course_revision($1,$2,$3) as dto',
        ['revision-course',topology.revision,flow.updatedAt])).rows[0].dto;
      assert.equal(publishedTopology.status, 'published');
      assert.equal((await tx.query("select payload_json->>'uri' as uri from public.lesson_blocks where id='revision-video-2'")).rows[0].uri,
        `storage://course-media/${publishedVideoPath}`);
      const topologyRows = await tx.query(`
        select (select count(*) from public.course_modules where course_id='revision-course') as modules,
          (select count(*) from public.lessons l join public.course_modules m on m.id=l.module_id
            where m.course_id='revision-course') as lessons,
          (select count(*) from public.quizzes where course_id='revision-course') as quizzes,
          (select count(*) from public.questions q join public.quizzes z on z.id=q.quiz_id
            where z.course_id='revision-course') as questions,
          (select count(*) from public.course_finals where course_id='revision-course') as finals,
          (select count(*) from public.mini_projects where course_id='revision-course') as projects,
          (select position from public.course_modules where id='revision-module-2') as added_position,
          (select position from public.course_modules where id='revision-module') as original_position,
          (select published from public.course_finals where id='revision-final') as final_published,
          (select question_count from public.quizzes where id='revision-quiz') as quiz_count`);
      assert.deepEqual(topologyRows.rows[0], {
        modules: 2, lessons: 2, quizzes: 1, questions: 1, finals: 1, projects: 1,
        added_position: 1, original_position: 2, final_published: true, quiz_count: 1,
      });
      assert.ok((await tx.query("select 1 from public.lessons where id='revision-lesson'")).rows.length === 1);
    });
    console.log('PASS full revision topology: added module/lesson/quiz/final/project published atomically');

    const assessmentGuards = await db.query(`select tgname from pg_trigger
      where not tgisinternal and tgname = any($1::text[])`, [[
      'trg_revision_quiz_references','trg_revision_question_references','trg_revision_final_references',
      'trg_revision_final_question_references','trg_revision_project_references',
    ]]);
    assert.equal(assessmentGuards.rows.length, 5, 'all assessment/project delete-time guards are installed');

    // Assessment and project history must survive the corresponding removals.
    await db.query(`insert into public.quiz_attempts(profile_id,quiz_id,lesson_id,client_attempt_id)
      values ($1,'revision-quiz','revision-lesson-2','revision-protected-quiz')`, [learner]);
    const attempt = (await db.query("select id from public.quiz_attempts where client_attempt_id='revision-protected-quiz'")).rows[0];
    await assertRemovalRejected(db, (snapshot) => {
      snapshot.quizzes = snapshot.quizzes.filter((row) => row.id !== 'revision-quiz');
      snapshot.questions = snapshot.questions.filter((row) => row.quiz_id !== 'revision-quiz');
      snapshot.options = snapshot.options.filter((row) => row.question_id !== 'revision-question');
    }, 'revision_removes_learner_data', revisionAuthors[0]);
    assert.equal((await db.query("select count(*)::int as n from public.quiz_attempts where id=$1", [attempt.id])).rows[0].n, 1);

    await db.query(`insert into public.quiz_answers(attempt_id,question_id,response_json)
      values ($1,'revision-question','{"selected":"revision-option-a"}')`, [attempt.id]);
    await assertRemovalRejected(db, (snapshot) => {
      snapshot.questions = snapshot.questions.filter((row) => row.id !== 'revision-question');
      snapshot.options = snapshot.options.filter((row) => row.question_id !== 'revision-question');
    }, 'revision_removes_learner_data', revisionAuthors[1]);
    assert.equal((await db.query("select count(*)::int as n from public.quiz_answers where attempt_id=$1", [attempt.id])).rows[0].n, 1);
    await db.query("delete from public.quiz_attempts where id=$1", [attempt.id]);
    console.log('PASS quiz attempts and answers block assessment removal');

    await db.query(`insert into public.final_attempts(profile_id,course_id,final_id,client_attempt_id)
      values ($1,'revision-course','revision-final','revision-protected-final')`, [learner]);
    const finalAttempt = (await db.query("select id from public.final_attempts where client_attempt_id='revision-protected-final'")).rows[0];
    await assertRemovalRejected(db, (snapshot) => {
      snapshot.finals = []; snapshot.finalQuestions = []; snapshot.finalOptions = [];
    }, 'revision_removes_learner_data', revisionAuthors[2]);
    assert.equal((await db.query("select count(*)::int as n from public.final_attempts where id=$1", [finalAttempt.id])).rows[0].n, 1);

    await db.query(`insert into public.final_answers(attempt_id,question_id,response_json)
      values ($1,'revision-final-question','{"selected":"revision-final-option-a"}')`, [finalAttempt.id]);
    await assertRemovalRejected(db, (snapshot) => {
      snapshot.finalQuestions = []; snapshot.finalOptions = [];
    }, 'revision_removes_learner_data', revisionAuthors[3]);
    assert.equal((await db.query("select count(*)::int as n from public.final_answers where attempt_id=$1", [finalAttempt.id])).rows[0].n, 1);
    await db.query("delete from public.final_attempts where id=$1", [finalAttempt.id]);
    console.log('PASS final attempts and answers block final assessment removal');

    await db.query(`insert into public.mini_project_progress(profile_id,project_id,checked_indexes)
      values ($1,'revision-project',ARRAY[0])`, [learner]);
    await assertRemovalRejected(db, (snapshot) => { snapshot.projects = []; },
      'revision_removes_learner_data', revisionAuthors[4]);
    assert.equal((await db.query("select count(*)::int as n from public.mini_project_progress where project_id='revision-project'")).rows[0].n, 1);
    await db.query("delete from public.mini_project_progress where profile_id=$1 and project_id='revision-project'", [learner]);
    console.log('PASS project progress blocks project removal');

    const cleanRemoval = await approvedRevision(db, (snapshot) => {
      snapshot.finals = []; snapshot.finalQuestions = []; snapshot.finalOptions = []; snapshot.projects = [];
    }, revisionAuthors[5]);
    await asAdmin(db, (tx) => tx.query('select public.api_publish_course_revision($1,$2,$3)',
      ['revision-course',cleanRemoval.revision.revision,cleanRemoval.flow.updatedAt]));
    assert.equal((await db.query("select count(*)::int as n from public.course_finals where course_id='revision-course'")).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from public.mini_projects where course_id='revision-course'")).rows[0].n, 0);
    console.log('PASS unreferenced final and project removals remain publishable');

    // Learner data freezes destructive removals and the failed publish rolls back.
    await db.query("insert into public.lesson_progress(profile_id,lesson_id,course_id,status) values ($1,'revision-lesson-2','revision-course','completed')", [learner]);
    let guarded = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
    guarded.snapshot.modules = guarded.snapshot.modules.filter((module) => module.id !== 'revision-module-2');
    guarded.snapshot.lessons = guarded.snapshot.lessons.filter((lesson) => lesson.id !== 'revision-lesson-2');
    guarded.snapshot.blocks = guarded.snapshot.blocks.filter((block) => block.lesson_id !== 'revision-lesson-2');
    guarded.snapshot.quizzes = guarded.snapshot.quizzes.filter((quiz) => quiz.id !== 'revision-quiz');
    guarded.snapshot.questions = guarded.snapshot.questions.filter((question) => question.quiz_id !== 'revision-quiz');
    guarded.snapshot.options = guarded.snapshot.options.filter((option) => option.question_id !== 'revision-question');
    guarded = await asAdmin(db, async (tx) => (await tx.query(
      'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
      ['revision-course',guarded.revision,guarded.updatedAt,JSON.stringify(guarded.snapshot)])).rows[0].dto);
    let guardedFlow = await asAdmin(db, async (tx) => (await tx.query(
      'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
      ['revision-course',guarded.revision,guarded.updatedAt])).rows[0].dto);
    guardedFlow = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_review_course_revision($1,$2,'approve',null,$3) as dto",
      ['revision-course',guarded.revision,guardedFlow.updatedAt])).rows[0].dto);
    await assert.rejects(asAdmin(db, (tx) => tx.query(
      'select public.api_publish_course_revision($1,$2,$3)',
      ['revision-course',guarded.revision,guardedFlow.updatedAt])),
      (error) => error.code === '22023' && /revision_removes_learner_data/.test(error.message));
    assert.equal((await db.query("select draft_state from public.course_revisions where course_id='revision-course' and revision=$1",
      [guarded.revision])).rows[0].draft_state, 'approved');
    assert.ok((await db.query("select 1 from public.lessons where id='revision-lesson-2'")).rows.length === 1);
    console.log('PASS learner progress freezes lesson removal and failed publish rolls back');

    await db.query("delete from public.lesson_progress where lesson_id='revision-lesson-2' and profile_id=$1", [learner]);
    // Each learner reference independently blocks publication and remains intact.
    for (const [table, insert] of [
      ['lesson_highlights', `INSERT INTO public.lesson_highlights(profile_id,lesson_id,block_id,snippet)
        VALUES ('${learner}','revision-lesson-2','revision-block-2','Learner highlight')`],
      ['study_sessions', `INSERT INTO public.study_sessions(profile_id,lesson_id,minutes,operation_id)
        VALUES ('${learner}','revision-lesson-2',5,'revision-session')`],
    ]) {
      await db.exec(insert);
      await assert.rejects(asAdmin(db, (tx) => tx.query(
        'select public.api_publish_course_revision($1,$2,$3)',
        ['revision-course',guarded.revision,guardedFlow.updatedAt])),
        (error) => error.code === '22023' && /revision_removes_learner_data/.test(error.message));
      assert.equal((await db.query(`select count(*)::int as n from public.${table} where lesson_id='revision-lesson-2'`)).rows[0].n, 1);
      assert.equal((await db.query("select draft_state from public.course_revisions where course_id='revision-course' and revision=$1", [guarded.revision])).rows[0].draft_state, 'approved');
      await db.exec(`delete from public.${table} where lesson_id='revision-lesson-2'`);
    }
    console.log('PASS highlights and study sessions independently block lesson removal');

    const removed = await asAdmin(db, async (tx) => (await tx.query(
      'select public.api_publish_course_revision($1,$2,$3) as dto',
      ['revision-course',guarded.revision,guardedFlow.updatedAt])).rows[0].dto);
    assert.equal(removed.status, 'published');
    assert.equal((await db.query("select count(*)::int as n from public.lessons where id='revision-lesson-2'")).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from public.quizzes where id='revision-quiz'")).rows[0].n, 0);
    console.log('PASS removal without learner data publishes cleanly');

    // Editing an existing quiz bumps only that quiz version, keeping old attempts bound.
    let bumpDraft = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
    bumpDraft.snapshot.quizzes.push({
      id: 'revision-quiz-2', lesson_id: 'revision-lesson', course_id: 'revision-course',
      title: 'Versioned quiz', pass_percent: 60, question_count: 1, xp_reward: 15, position: 2, quiz_version: 1,
    });
    bumpDraft.snapshot.questions.push({
      id: 'revision-question-2', quiz_id: 'revision-quiz-2', type: 'single', prompt: 'First prompt',
      payload_json: {}, points: 10, position: 1,
    });
    bumpDraft.snapshot.options.push(
      { id: 'revision-option-c', question_id: 'revision-question-2', label: 'A', is_correct: true, position: 1 },
      { id: 'revision-option-d', question_id: 'revision-question-2', label: 'B', is_correct: false, position: 2 },
    );
    const publishDraft = async (draft) => {
      const saved = await asAdmin(db, async (tx) => (await tx.query(
        'select public.api_save_course_revision_draft($1,$2,$3,$4::jsonb) as dto',
        ['revision-course',draft.revision,draft.updatedAt,JSON.stringify(draft.snapshot)])).rows[0].dto);
      let flow = await asAdmin(db, async (tx) => (await tx.query(
        'select public.api_submit_course_revision_draft($1,$2,$3) as dto',
        ['revision-course',saved.revision,saved.updatedAt])).rows[0].dto);
      flow = await asAdmin(db, async (tx) => (await tx.query(
        "select public.api_review_course_revision($1,$2,'approve',null,$3) as dto",
        ['revision-course',saved.revision,flow.updatedAt])).rows[0].dto);
      return asAdmin(db, async (tx) => (await tx.query(
        'select public.api_publish_course_revision($1,$2,$3) as dto',
        ['revision-course',saved.revision,flow.updatedAt])).rows[0].dto);
    };
    await publishDraft(bumpDraft);
    assert.equal((await db.query("select quiz_version from public.quizzes where id='revision-quiz-2'")).rows[0].quiz_version, 1);
    bumpDraft = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
    bumpDraft.snapshot.questions.find((question) => question.quiz_id === 'revision-quiz-2').prompt = 'Second prompt';
    await publishDraft(bumpDraft);
    assert.equal((await db.query("select quiz_version from public.quizzes where id='revision-quiz-2'")).rows[0].quiz_version, 2);
    assert.equal((await db.query("select prompt from public.questions where id='revision-question-2'")).rows[0].prompt, 'Second prompt');
    console.log('PASS quiz content edit bumps quiz_version');

    // A snapshot may not adopt another course's lesson identity.
    await asAdmin(db, async (tx) => tx.exec(`
      INSERT INTO public.courses(id,slug,category_id,title) VALUES ('other-course','other-course','revision-category','Other draft');
      INSERT INTO public.course_modules(id,course_id,name) VALUES ('other-module','other-course','Other module');
      INSERT INTO public.lessons(id,module_id,title) VALUES ('other-lesson','other-module','Other lesson');
      INSERT INTO public.lesson_blocks(id,lesson_id,type,position,payload_json) VALUES ('other-block','other-lesson','markdown',1,'{"text":"Other"}');
    `));
    const foreignDraft = await asAdmin(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
    foreignDraft.snapshot.lessons.push({
      id: 'other-lesson', module_id: 'revision-module', title: 'Stolen lesson', type: 'reading', position: 9,
    });
    await assert.rejects(publishDraft(foreignDraft),
      (error) => error.code === '22023' && /invalid_revision_snapshot/.test(error.message));
    assert.equal((await db.query("select module_id from public.lessons where id='other-lesson'")).rows[0].module_id, 'other-module');
    console.log('PASS foreign lesson identity is rejected');

    // 0049: learning_paths gains the columns the mobile repository selects, and
    // learning_path_courses exposes path_id instead of learning_path_id.
    const pathCols = (await db.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='learning_paths'"
    )).rows.map((row) => row.column_name);
    for (const required of ['subtitle', 'level', 'position', 'estimated_minutes', 'purpose', 'audience', 'prerequisites_json', 'skills_json', 'next_steps']) {
      assert.ok(pathCols.includes(required), `learning_paths missing ${required}`);
    }
    const linkCols = (await db.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='learning_path_courses'"
    )).rows.map((row) => row.column_name);
    assert.ok(linkCols.includes('path_id'), 'learning_path_courses missing path_id');
    assert.ok(!linkCols.includes('learning_path_id'), 'learning_path_courses still has learning_path_id');
    console.log('PASS 0049 reconciles learning_paths and path_id');

    // 0050: api_start_lesson persists in_progress, is idempotent and never downgrades completed.
    const firstStart = (await asAccount(db, learner, async (tx) => (await tx.query(
      "select public.api_start_lesson('revision-lesson') as dto")).rows[0].dto));
    assert.equal(firstStart.status, 'in_progress');
    assert.ok(firstStart.startedAt, 'started_at must be set');
    const startedAt = firstStart.startedAt;
    const secondStart = (await asAccount(db, learner, async (tx) => (await tx.query(
      "select public.api_start_lesson('revision-lesson') as dto")).rows[0].dto));
    assert.equal(secondStart.startedAt, startedAt, 'repeat start must not move started_at');
    await db.query("update public.lesson_progress set status='completed', completed_at=now() where profile_id=$1 and lesson_id='revision-lesson'", [learner]);
    const afterComplete = (await asAccount(db, learner, async (tx) => (await tx.query(
      "select public.api_start_lesson('revision-lesson') as dto")).rows[0].dto));
    assert.equal(afterComplete.status, 'completed', 'start must not downgrade completed');
    await assert.rejects(asAccount(db, learner, (tx) => tx.query(
      "select public.api_start_lesson('does-not-exist')")),
      (error) => /LESSON_NOT_FOUND/.test(error.message));
    console.log('PASS 0050 api_start_lesson persists, is idempotent and guards completion');

    // 0051: final_answer_options must have RLS enabled so 0015/0035 policies take
    // effect (answer-key disclosure / tamper guard).
    const rlsOn = (await db.query(
      "select relrowsecurity from pg_class where oid = 'public.final_answer_options'::regclass"
    )).rows[0].relrowsecurity;
    assert.equal(rlsOn, true, 'final_answer_options RLS must be enabled');
    const policyCount = (await db.query(
      "select count(*)::int as c from pg_policies where schemaname='public' and tablename='final_answer_options'"
    )).rows[0].c;
    assert.ok(policyCount >= 1, 'final_answer_options must keep at least one policy');
    console.log('PASS 0051 final_answer_options RLS enabled with policies');

    // 20261213150000: hosted-only parity backfill replayed TWICE (base chain +
    // scenario subset re-apply) without error = idempotent; verify it lands the
    // measured hosted objects and does NOT touch the web-named profile trigger.
    const backfillRpc = (await db.query(
      "select p.prosecdef, p.proconfig::text cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.oid = 'public.api_set_course_like(text,boolean)'::regprocedure"
    )).rows[0];
    assert.equal(backfillRpc.prosecdef, true, 'api_set_course_like must stay SECURITY DEFINER');
    assert.match(backfillRpc.cfg, /search_path=/, 'api_set_course_like must pin search_path');
    const backfillPolicies = (await db.query(
      "select count(*)::int c from pg_policies where schemaname='public' and policyname in ('course_likes_own_read','course_likes_own_insert','course_likes_own_delete','p_projects_write_ins','p_projects_write_upd','p_projects_write_del')"
    )).rows[0].c;
    assert.equal(backfillPolicies, 6, 'all six parity policies must exist after double replay');
    const webTrigger = (await db.query(
      "select count(*)::int c from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='profiles' and t.tgname='trg_profiles_role_guard'"
    )).rows[0].c;
    assert.equal(webTrigger, 0, 'backfill must not (re)create the web-named role guard trigger');
    console.log('PASS 20261213150000 parity backfill idempotent, lands 6 policies + pinned RPC, leaves web trigger alone');
  } finally { await db.close(); }
}

main().catch((error) => { console.error(error); process.exit(1); });
