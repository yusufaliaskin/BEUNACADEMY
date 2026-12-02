import fs from 'node:fs';
import path from 'node:path';
import {
  EXPECTED_COURSES,
  compileQuestionExplanation,
  validateCatalogManifests,
  type CourseManifest,
} from './catalog.schema';

const ROOT_DIR = path.resolve(__dirname, '..');
const COURSES_DIR = path.join(ROOT_DIR, 'content', 'courses');
const OUTPUT_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'seed', 'catalog_5_courses.sql');

function sqlText(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlJsonb(value: unknown): string {
  const json = JSON.stringify(value);
  return `${sqlText(json)}::jsonb`;
}

function sqlBool(value: boolean): string {
  return value ? 'true' : 'false';
}

function sqlInt(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return String(Math.trunc(value));
}

export function loadCourseManifests(): CourseManifest[] {
  const manifests: CourseManifest[] = [];
  for (const exp of EXPECTED_COURSES) {
    const filePath = path.join(COURSES_DIR, `${exp.slug}.json`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing course manifest file: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    manifests.push(JSON.parse(raw) as CourseManifest);
  }
  return manifests;
}

export function generateCatalogSql(manifests: CourseManifest[]): string {
  const lines: string[] = [];

  lines.push('-- catalog_5_courses.sql');
  lines.push('-- GENERATED DETERMINISTICALLY by content/build-catalog-sql.ts — DO NOT HAND-EDIT.');
  lines.push('-- Beun Academy V5: 5 Starter Turkish Courses, 15 Modules, 30 Lessons, 15 Mini Quizzes.');
  lines.push('-- Single transaction; existing compatible categories are preserved.');
  lines.push('-- Never executes TRUNCATE/DELETE and never touches AXON Web or learner rows.');
  lines.push('');
  lines.push('BEGIN;');
  lines.push('');

  // 1. Categories
  lines.push('-- 1. Categories (5)');
  lines.push('DO $$');
  lines.push('BEGIN');
  lines.push('  IF EXISTS (');
  lines.push('    SELECT 1 FROM public.categories c JOIN (VALUES');
  lines.push(manifests.map((m) => `      (${sqlText(m.category.id)}, ${sqlText(m.category.slug)})`).join(',\n'));
  lines.push('    ) AS expected(id, slug) ON (c.id = expected.id OR c.slug = expected.slug)');
  lines.push('    WHERE c.id <> expected.id OR c.slug <> expected.slug');
  lines.push("  ) THEN RAISE EXCEPTION 'catalog_category_identity_collision'; END IF;");
  lines.push('END $$;');
  lines.push('INSERT INTO public.categories (id, slug, name, description, accent, artwork_key, position)');
  lines.push('VALUES');
  lines.push(
    manifests
      .map((m) => {
        const c = m.category;
        return `  (${sqlText(c.id)}, ${sqlText(c.slug)}, ${sqlText(c.name)}, ${sqlText(c.description)}, ${sqlText(c.accent)}, ${sqlText(c.artworkKey)}, ${sqlInt(c.position)})`;
      })
      .join(',\n'),
  );
  lines.push('ON CONFLICT (id) DO NOTHING;');
  lines.push('');

  // 2. Courses
  lines.push('-- 2. Courses (5 published Beun Academy starter courses)');
  lines.push('INSERT INTO public.courses (');
  lines.push('  id, slug, category_id, title, subtitle, description, cover_key, difficulty,');
  lines.push('  language, estimated_minutes, outcomes_json, prerequisites_json, skills_json,');
  lines.push('  target_audience, instructor_name, instructor_title, published, content_version');
  lines.push(')');
  lines.push('VALUES');
  lines.push(
    manifests
      .map((m) => {
        const c = m.course;
        const totalMinutes = m.modules.reduce(
          (sum, mod) => sum + mod.lessons.reduce((lsum, l) => lsum + l.estimatedMinutes, 0),
          0,
        );
        return [
          '  (',
          `    ${sqlText(c.id)}, ${sqlText(c.slug)}, ${sqlText(m.category.id)}, ${sqlText(c.title)},`,
          `    ${sqlText(c.subtitle)}, ${sqlText(c.description)}, ${sqlText(c.coverKey)}, ${sqlText(c.difficulty)},`,
          `    ${sqlText(c.language)}, ${sqlInt(totalMinutes)}, ${sqlJsonb(c.outcomes)}, ${sqlJsonb(c.prerequisites)}, ${sqlJsonb(c.skills)},`,
          `    ${sqlText(c.targetAudience)}, ${sqlText(c.instructorName)}, ${sqlText(c.instructorTitle)}, ${sqlBool(c.published)}, ${sqlInt(c.contentVersion)}`,
          '  )',
        ].join('\n');
      })
      .join(',\n'),
  );
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  slug = EXCLUDED.slug,');
  lines.push('  category_id = EXCLUDED.category_id,');
  lines.push('  title = EXCLUDED.title,');
  lines.push('  subtitle = EXCLUDED.subtitle,');
  lines.push('  description = EXCLUDED.description,');
  lines.push('  cover_key = EXCLUDED.cover_key,');
  lines.push('  difficulty = EXCLUDED.difficulty,');
  lines.push('  language = EXCLUDED.language,');
  lines.push('  estimated_minutes = EXCLUDED.estimated_minutes,');
  lines.push('  outcomes_json = EXCLUDED.outcomes_json,');
  lines.push('  prerequisites_json = EXCLUDED.prerequisites_json,');
  lines.push('  skills_json = EXCLUDED.skills_json,');
  lines.push('  target_audience = EXCLUDED.target_audience,');
  lines.push('  instructor_name = EXCLUDED.instructor_name,');
  lines.push('  instructor_title = EXCLUDED.instructor_title,');
  lines.push('  published = EXCLUDED.published,');
  lines.push('  content_version = EXCLUDED.content_version;');
  lines.push('');

  // 3. Modules
  lines.push('-- 3. Course Modules (15)');
  lines.push('INSERT INTO public.course_modules (id, course_id, name, description, position, completion_requirement)');
  lines.push('VALUES');
  const moduleRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      moduleRows.push(
        `  (${sqlText(mod.id)}, ${sqlText(m.course.id)}, ${sqlText(mod.name)}, ${sqlText(mod.description)}, ${sqlInt(mod.position)}, 'all_lessons')`,
      );
    }
  }
  lines.push(moduleRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  course_id = EXCLUDED.course_id,');
  lines.push('  name = EXCLUDED.name,');
  lines.push('  description = EXCLUDED.description,');
  lines.push('  position = EXCLUDED.position,');
  lines.push('  completion_requirement = EXCLUDED.completion_requirement;');
  lines.push('');

  // 4. Lessons
  lines.push('-- 4. Lessons (30)');
  lines.push('INSERT INTO public.lessons (');
  lines.push('  id, module_id, title, type, estimated_minutes, objective,');
  lines.push('  blocks_version, completion_rule, preview, position, xp_reward');
  lines.push(')');
  lines.push('VALUES');
  const lessonRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        lessonRows.push(
          `  (${sqlText(l.id)}, ${sqlText(mod.id)}, ${sqlText(l.title)}, ${sqlText(l.type)}, ${sqlInt(l.estimatedMinutes)}, ${sqlText(l.objective)}, 1, ${sqlText(l.completionRule)}, ${sqlBool(l.preview)}, ${sqlInt(l.position)}, ${sqlInt(l.xpReward)})`,
        );
      }
    }
  }
  lines.push(lessonRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  module_id = EXCLUDED.module_id,');
  lines.push('  title = EXCLUDED.title,');
  lines.push('  type = EXCLUDED.type,');
  lines.push('  estimated_minutes = EXCLUDED.estimated_minutes,');
  lines.push('  objective = EXCLUDED.objective,');
  lines.push('  blocks_version = EXCLUDED.blocks_version,');
  lines.push('  completion_rule = EXCLUDED.completion_rule,');
  lines.push('  preview = EXCLUDED.preview,');
  lines.push('  position = EXCLUDED.position,');
  lines.push('  xp_reward = EXCLUDED.xp_reward;');
  lines.push('');

  // 5. Lesson Blocks
  lines.push('-- 5. Lesson Blocks');
  lines.push('INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)');
  lines.push('VALUES');
  const blockRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        for (const blk of l.blocks) {
          blockRows.push(
            `  (${sqlText(blk.id)}, ${sqlText(l.id)}, ${sqlText(blk.type)}, ${sqlInt(blk.position)}, ${sqlJsonb(blk.payload)})`,
          );
        }
      }
    }
  }
  lines.push(blockRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  lesson_id = EXCLUDED.lesson_id,');
  lines.push('  type = EXCLUDED.type,');
  lines.push('  position = EXCLUDED.position,');
  lines.push('  payload_json = EXCLUDED.payload_json;');
  lines.push('');

  // 6. Lesson Assets (optional)
  const assetRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        for (const a of l.assets) {
          assetRows.push(
            `  (${sqlText(a.id)}::uuid, ${sqlText(l.id)}, ${sqlText(a.kind)}, ${sqlText(a.uri)}, ${sqlInt(a.bytes)}, ${sqlText(a.checksum)}, ${sqlInt(a.version)})`,
          );
        }
      }
    }
  }
  if (assetRows.length > 0) {
    lines.push('-- 6. Lesson Assets');
    lines.push('INSERT INTO public.lesson_assets (id, lesson_id, kind, uri, bytes, checksum, version)');
    lines.push('VALUES');
    lines.push(assetRows.join(',\n'));
    lines.push('ON CONFLICT (id) DO UPDATE SET');
    lines.push('  lesson_id = EXCLUDED.lesson_id,');
    lines.push('  kind = EXCLUDED.kind,');
    lines.push('  uri = EXCLUDED.uri,');
    lines.push('  bytes = EXCLUDED.bytes,');
    lines.push('  checksum = EXCLUDED.checksum,');
    lines.push('  version = EXCLUDED.version;');
    lines.push('');
  }

  // 7. Quizzes
  lines.push('-- 7. Module-End Mini Quizzes (15)');
  lines.push('INSERT INTO public.quizzes (');
  lines.push('  id, lesson_id, course_id, title, description, quiz_version,');
  lines.push('  question_count, time_limit_seconds, pass_percent, xp_reward, position');
  lines.push(')');
  lines.push('VALUES');
  const quizRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        if (!l.quiz) continue;
        const qz = l.quiz;
        quizRows.push(
          `  (${sqlText(qz.id)}, ${sqlText(l.id)}, ${sqlText(m.course.id)}, ${sqlText(qz.title)}, ${sqlText(qz.description)}, ${sqlInt(qz.quizVersion)}, ${sqlInt(qz.questions.length)}, ${sqlInt(qz.timeLimitSeconds)}, ${sqlInt(qz.passPercent)}, ${sqlInt(qz.xpReward)}, ${sqlInt(qz.position)})`,
        );
      }
    }
  }
  lines.push(quizRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  lesson_id = EXCLUDED.lesson_id,');
  lines.push('  course_id = EXCLUDED.course_id,');
  lines.push('  title = EXCLUDED.title,');
  lines.push('  description = EXCLUDED.description,');
  lines.push('  quiz_version = EXCLUDED.quiz_version,');
  lines.push('  question_count = EXCLUDED.question_count,');
  lines.push('  time_limit_seconds = EXCLUDED.time_limit_seconds,');
  lines.push('  pass_percent = EXCLUDED.pass_percent,');
  lines.push('  xp_reward = EXCLUDED.xp_reward,');
  lines.push('  position = EXCLUDED.position;');
  lines.push('');

  // 8. Questions (explanation stored in questions.explanation, NEVER in payload_json)
  lines.push('-- 8. Questions (60 across 7 canonical types)');
  lines.push('INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)');
  lines.push('VALUES');
  const questionRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        if (!l.quiz) continue;
        for (const q of l.quiz.questions) {
          const compiled = compileQuestionExplanation(q);
          questionRows.push(
            `  (${sqlText(q.id)}, ${sqlText(l.quiz.id)}, ${sqlText(q.type)}, ${sqlText(q.prompt)}, ${sqlJsonb(q.payload)}, ${sqlText(compiled)}, ${sqlInt(q.points)}, ${sqlInt(q.position)})`,
          );
        }
      }
    }
  }
  lines.push(questionRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  quiz_id = EXCLUDED.quiz_id,');
  lines.push('  type = EXCLUDED.type,');
  lines.push('  prompt = EXCLUDED.prompt,');
  lines.push('  payload_json = EXCLUDED.payload_json,');
  lines.push('  explanation = EXCLUDED.explanation,');
  lines.push('  points = EXCLUDED.points,');
  lines.push('  position = EXCLUDED.position;');
  lines.push('');

  // 9. Private Answer Options
  lines.push('-- 9. Private Answer Options (revoked from anon, admin/manager-only RLS)');
  lines.push('INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)');
  lines.push('VALUES');
  const optionRows: string[] = [];
  for (const m of manifests) {
    for (const mod of m.modules) {
      for (const l of mod.lessons) {
        if (!l.quiz) continue;
        for (const q of l.quiz.questions) {
          for (const ao of q.options) {
            optionRows.push(
              `  (${sqlText(ao.id)}, ${sqlText(q.id)}, ${sqlText(ao.label)}, ${sqlBool(ao.isCorrect)}, ${sqlText(ao.matchKey)}, ${sqlInt(ao.position)})`,
            );
          }
        }
      }
    }
  }
  lines.push(optionRows.join(',\n'));
  lines.push('ON CONFLICT (id) DO UPDATE SET');
  lines.push('  question_id = EXCLUDED.question_id,');
  lines.push('  label = EXCLUDED.label,');
  lines.push('  is_correct = EXCLUDED.is_correct,');
  lines.push('  match_key = EXCLUDED.match_key,');
  lines.push('  position = EXCLUDED.position;');
  lines.push('');

  lines.push('COMMIT;');
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const manifests = loadCourseManifests();
  const report = validateCatalogManifests(manifests);
  if (!report.valid) {
    console.error('Catalog validation failed before SQL generation:');
    for (const err of report.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const sql = generateCatalogSql(manifests);
  fs.mkdirSync(path.dirname(OUTPUT_SQL_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_SQL_PATH, sql, 'utf8');
  console.log(`Generated ${OUTPUT_SQL_PATH} (${sql.length} bytes)`);
  console.log(
    `Summary: ${report.stats.courses} courses, ${report.stats.modules} modules, ${report.stats.lessons} lessons, ${report.stats.blocks} blocks, ${report.stats.quizzes} quizzes, ${report.stats.questions} questions, ${report.stats.answerOptions} answer_options`,
  );
}

if (require.main === module) {
  main();
}
