const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const migrationDir = path.join(root, 'supabase', 'migrations');
const sharedDir = process.env.BEUN_SHARED_MIGRATIONS || path.resolve(root, '../BEUN Academy Web/supabase/migrations');
const sharedFiles = fs.readdirSync(sharedDir).filter((name) => /^\d{12}_.*\.sql$/.test(name)).sort();
const appFiles = fs.readdirSync(migrationDir).filter((name) => /^00(?:1[2-9]|2\d|3[0-5]|3[7-9]|4[0-5])_.*\.sql$/.test(name)).sort();
const fixtureFile = path.join(root, 'supabase', 'tests', 'role-and-content-fixtures.sql');
const admin = '00000000-0000-4000-8000-000000000001';
const learner = '00000000-0000-4000-8000-000000000002';
const instructor = '00000000-0000-4000-8000-000000000003';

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
    await db.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER`);
    await db.query("update public.profiles set role='admin' where id=$1", [admin]);
    await db.query("update public.profiles set role='instructor' where id=$1", [instructor]);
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
    await apply(db, appFiles.filter((name) => /^00(?:3[7-9]|4[0-5])_/.test(name)), migrationDir);
    await db.query("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claim.role','',false)");
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0041_revision_drafts.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0044_publish_revision.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'supabase/tests/0045_publication_contract.sql'),'utf8'));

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

    let draft = await asInstructor(db, async (tx) => (await tx.query(
      "select public.api_get_or_create_course_revision_draft('revision-course') as dto")).rows[0].dto);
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
  } finally { await db.close(); }
}

main().catch((error) => { console.error(error); process.exit(1); });
