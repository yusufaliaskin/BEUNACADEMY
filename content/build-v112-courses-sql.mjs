import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COURSE_FILES = [
  'content/courses-v112/siber-guvenlige-giris.json',
  'content/courses-v112/linux-sistem-yonetimi.json',
  'content/courses-v112/bilgisayar-aglari.json',
];

const q = (value) => {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
};
const j = (value) => `${q(JSON.stringify(value))}::jsonb`;
const n = (value) => (value === null || value === undefined ? 'NULL' : String(Math.trunc(value)));
const b = (value) => (value ? 'true' : 'false');

function orderedOptions(question) {
  const options = [...question.options];
  if (question.type !== 'single' && question.type !== 'multiple') return options;
  const offset = [...question.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % options.length;
  return options.slice(offset).concat(options.slice(0, offset));
}

function questionRows(question, prefix, optionPrefix, answerOptionsTable) {
  const rows = [];
  rows.push(
    `insert into public.questions(id,quiz_id,type,prompt,payload_json,explanation,points,position) values ` +
      `(${q(question.id)}, ${q(prefix)}, ${q(question.type)}, ${q(question.prompt)}, ${j(question.payload ?? {})}, ` +
      `${q(question.explanation)}, ${n(question.points ?? 10)}, ${n(question.position)});`,
  );
  const optionRows = orderedOptions(question).map((option, index) =>
    `(${q(`${question.id}-o${index + 1}`)}, ${q(question.id)}, ${q(option.label)}, ${b(option.correct)}, ` +
    `${q(option.matchKey ?? null)}, ${n(index + 1)})`,
  );
  rows.push(
    `insert into public.${answerOptionsTable}(id,question_id,label,is_correct,match_key,position) values ${optionRows.join(',')};`,
  );
  return rows.join('\n');
}

function finalQuestionRows(question) {
  const rows = [
    `insert into public.final_questions(id,final_id,type,prompt,payload_json,explanation,points,position) values ` +
      `(${q(question.id)}, ${q(question.finalId)}, ${q(question.type)}, ${q(question.prompt)}, ${j(question.payload ?? {})}, ` +
      `${q(question.explanation)}, ${n(question.points ?? 10)}, ${n(question.position)});`,
  ];
  const optionRows = orderedOptions(question).map((option, index) =>
    `(${q(`${question.id}-o${index + 1}`)}, ${q(question.id)}, ${q(option.label)}, ${b(option.correct)}, ` +
    `${q(option.matchKey ?? null)}, ${n(index + 1)})`,
  );
  rows.push(
    `insert into public.final_answer_options(id,question_id,label,is_correct,match_key,position) values ${optionRows.join(',')};`,
  );
  return rows.join('\n');
}

function buildCourseSql(manifest) {
  const { category, course, modules, final, projects } = manifest;
  const courseId = course.id;
  const out = ['begin;'];

  out.push(
    `insert into public.categories(id,slug,name,description,accent,artwork_key,position) values ` +
      `(${q(category.id)}, ${q(category.slug)}, ${q(category.name)}, ${q(category.description)}, ${q(category.accent)}, ${q(category.artworkKey)}, ${n(category.position)}) ` +
      `on conflict (id) do update set slug=excluded.slug, name=excluded.name, description=excluded.description, accent=excluded.accent, artwork_key=excluded.artwork_key, position=excluded.position, updated_at=now();`,
  );

  // Idempotency: remove previous children of this course (fixed IDs) before re-insert.
  out.push(`delete from public.mini_projects where course_id=${q(courseId)};`);
  out.push(`delete from public.final_answer_options where question_id in (select id from public.final_questions where final_id in (select id from public.course_finals where course_id=${q(courseId)}));`);
  out.push(`delete from public.final_questions where final_id in (select id from public.course_finals where course_id=${q(courseId)});`);
  out.push(`delete from public.course_finals where course_id=${q(courseId)};`);
  out.push(`delete from public.answer_options where question_id in (select id from public.questions where quiz_id in (select id from public.quizzes where course_id=${q(courseId)}));`);
  out.push(`delete from public.questions where quiz_id in (select id from public.quizzes where course_id=${q(courseId)});`);
  out.push(`delete from public.quizzes where course_id=${q(courseId)};`);
  out.push(`delete from public.lesson_blocks where lesson_id in (select id from public.lessons where module_id in (select id from public.course_modules where course_id=${q(courseId)}));`);
  out.push(`delete from public.lessons where module_id in (select id from public.course_modules where course_id=${q(courseId)});`);
  out.push(`delete from public.course_modules where course_id=${q(courseId)};`);

  out.push(
    `insert into public.courses(id,slug,category_id,title,subtitle,description,cover_key,difficulty,language,estimated_minutes,outcomes_json,prerequisites_json,skills_json,target_audience,instructor_name,instructor_title,published,published_at,content_version,requires_projects,requires_final,min_quiz_percent) values ` +
      `(${q(courseId)}, ${q(course.slug)}, ${q(category.id)}, ${q(course.title)}, ${q(course.subtitle)}, ${q(course.description)}, ${q(course.coverKey)}, ${q(course.difficulty)}, 'tr', ${n(course.estimatedMinutes)}, ` +
      `${j(course.outcomes)}, ${j(course.prerequisites)}, ${j(course.skills)}, ${q(course.targetAudience)}, ${q('Beün Academy İçerik Ekibi')}, ${q('Eğitim İçerik Ekibi')}, false, NULL, 1, true, true, 70) ` +
      `on conflict (id) do update set slug=excluded.slug, category_id=excluded.category_id, title=excluded.title, subtitle=excluded.subtitle, description=excluded.description, cover_key=excluded.cover_key, difficulty=excluded.difficulty, language='tr', estimated_minutes=excluded.estimated_minutes, outcomes_json=excluded.outcomes_json, prerequisites_json=excluded.prerequisites_json, skills_json=excluded.skills_json, target_audience=excluded.target_audience, published=false, published_at=NULL, content_version=excluded.content_version, requires_projects=true, requires_final=true, min_quiz_percent=70, updated_at=now();`,
  );

  modules.forEach((module, moduleIndex) => {
    const position = moduleIndex + 1;
    out.push(
      `insert into public.course_modules(id,course_id,name,description,position,completion_requirement) values ` +
        `(${q(module.id)}, ${q(courseId)}, ${q(module.name)}, ${q(module.description)}, ${n(position)}, 'all_lessons');`,
    );

    module.lessons.forEach((lesson, lessonIndex) => {
      const lessonPosition = lessonIndex + 1;
      out.push(
        `insert into public.lessons(id,module_id,title,type,estimated_minutes,objective,blocks_version,completion_rule,preview,position,xp_reward) values ` +
          `(${q(lesson.id)}, ${q(module.id)}, ${q(lesson.title)}, ${q(lesson.type)}, ${n(lesson.estimatedMinutes)}, ${q(lesson.objective)}, 1, ${q(lesson.completionRule)}, ${b(lesson.preview)}, ${n(lessonPosition)}, ${n(lesson.xpReward)});`,
      );
      lesson.blocks.forEach((block, blockIndex) => {
        out.push(
          `insert into public.lesson_blocks(id,lesson_id,type,position,payload_json) values ` +
            `(${q(`${lesson.id}-b${blockIndex + 1}`)}, ${q(lesson.id)}, ${q(block.type)}, ${n(blockIndex + 1)}, ${j(block.payload)});`,
        );
      });
    });

    const moduleQuiz = module.quiz ?? module.lessons.find((lesson) => lesson.quiz)?.quiz;
    if (moduleQuiz) {
      const practiceLesson = module.lessons[module.lessons.length - 1];
      out.push(
        `insert into public.quizzes(id,lesson_id,course_id,title,description,quiz_version,question_count,time_limit_seconds,pass_percent,xp_reward,position) values ` +
          `(${q(moduleQuiz.id)}, ${q(practiceLesson.id)}, ${q(courseId)}, ${q(moduleQuiz.title)}, ${q(moduleQuiz.description)}, 1, ${n(moduleQuiz.questions.length)}, NULL, 70, 30, ${n(position)});`,
      );
      moduleQuiz.questions.forEach((question, questionIndex) => {
        const prepared = { ...question, id: `${moduleQuiz.id}-q${questionIndex + 1}`, position: questionIndex + 1 };
        out.push(questionRows(prepared, moduleQuiz.id, null, 'answer_options'));
      });
    }
  });

  if (final) {
    out.push(
      `insert into public.course_finals(id,course_id,title,description,version,pass_percent,time_limit_seconds,published) values ` +
        `(${q(final.id)}, ${q(courseId)}, ${q(final.title)}, ${q(final.description)}, 1, 70, NULL, false);`,
    );
    final.questions.forEach((question, index) => {
      out.push(finalQuestionRows({ ...question, id: `${final.id}-q${index + 1}`, finalId: final.id, position: index + 1 }));
    });
  }

  (projects ?? []).forEach((project, index) => {
    out.push(
      `insert into public.mini_projects(id,course_id,slug,title,description,level,estimated_minutes,goals_json,requirements_json,steps_json,starter_code,starter_language,hints_json,expected_output,solution_code,solution_language,checklist_json,published) values ` +
        `(${q(`${courseId}-proj-${index + 1}`)}, ${q(courseId)}, ${q(`${course.slug}-${project.slug}`)}, ${q(project.title)}, ${q(project.description)}, ${q(project.level ?? 'beginner')}, ${n(project.estimatedMinutes ?? 45)}, ` +
        `${j(project.goals)}, ${j(project.requirements)}, ${j(project.steps)}, ${q(project.starterCode ?? '')}, ${q(project.starterLanguage ?? 'text')}, ${j(project.hints ?? [])}, ${q(project.expectedOutput ?? '')}, ` +
        `${q(project.solutionCode ?? '')}, ${q(project.solutionLanguage ?? 'text')}, ${j(project.checklist ?? [])}, false);`,
    );
  });

  out.push('commit;');
  return out.join('\n');
}

const statements = COURSE_FILES.map((relative) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
  return { manifest, sql: buildCourseSql(manifest) };
});

fs.mkdirSync(path.join(ROOT, 'artifacts', 'v11.2'), { recursive: true });
for (const { manifest, sql } of statements) {
  const file = path.join(ROOT, 'artifacts', 'v11.2', `seed-${manifest.course.slug}.sql`);
  fs.writeFileSync(file, sql);
  console.log(`${manifest.course.slug}: ${sql.length} bytes -> ${path.relative(ROOT, file)}`);
}
