#!/usr/bin/env node
'use strict';
/**
 * V12.2 real student/admin content verification over hosted Supabase.
 * Credentials come only from BEUN_QA_STUDENT_* and BEUN_QA_ADMIN_* env vars.
 * Answer material is fetched with the authorized admin session and never logged.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

function loadEnv() {
  const env = {};
  for (const file of ['.env.local', '.env.qa.local']) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) env[match[1]] = match[2];
    }
  }
  return env;
}

const OUT = process.env.QA_OUT || path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v122', 'content');
const results = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function rpcWithRateRetry(client, fn, args, attempts = 4) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = await client.rpc(fn, args);
    if (!result.error || result.error.code !== 'RATE_LIMITED' || attempt === attempts) return result;
    await sleep(15000);
  }
  throw new Error('unreachable');
}

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? `: ${detail}` : ''}`);
}

function buildSharedAnswers(questions) {
  const answers = {};
  for (const question of questions) {
    const options = question.options ?? [];
    const correct = options.filter((option) => option.isCorrect === true);
    if (['single', 'boolean'].includes(question.type)) {
      answers[question.id] = { optionId: correct[0]?.id };
    } else if (question.type === 'image') {
      answers[question.id] = { regionId: correct[0]?.matchKey ?? '' };
    } else if (question.type === 'multiple') {
      answers[question.id] = { optionIds: correct.map((option) => option.id) };
    } else if (question.type === 'fill') {
      answers[question.id] = { text: correct[0]?.label ?? '' };
    } else if (question.type === 'ordering') {
      const ordered = [...options].sort((a, b) => {
        const aKey = /^-?\d+$/.test(a.matchKey ?? '') ? Number(a.matchKey) : a.position;
        const bKey = /^-?\d+$/.test(b.matchKey ?? '') ? Number(b.matchKey) : b.position;
        return aKey - bKey;
      });
      answers[question.id] = { order: ordered.map((option) => option.id) };
    } else if (question.type === 'matching') {
      answers[question.id] = {
        matches: Object.fromEntries(correct.map((option) => [option.id, option.matchKey])),
      };
    }
  }
  return answers;
}

async function main() {
  const env = loadEnv();
  if (!env.BEUN_QA_STUDENT_EMAIL || !env.BEUN_QA_STUDENT_PASSWORD || !env.BEUN_QA_ADMIN_EMAIL || !env.BEUN_QA_ADMIN_PASSWORD) {
    record('credentials', 'BLOCKED_CREDENTIAL');
    console.log(JSON.stringify({ status: 'BLOCKED_CREDENTIAL', results }, null, 2));
    return;
  }
  const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const student = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const adminLogin = await admin.auth.signInWithPassword({ email: env.BEUN_QA_ADMIN_EMAIL, password: env.BEUN_QA_ADMIN_PASSWORD });
  const studentLogin = await student.auth.signInWithPassword({ email: env.BEUN_QA_STUDENT_EMAIL, password: env.BEUN_QA_STUDENT_PASSWORD });
  if (adminLogin.error || studentLogin.error) {
    record('login', 'FAIL', adminLogin.error?.message ?? studentLogin.error?.message);
    return;
  }
  record('login', 'PASS');
  const studentId = studentLogin.data.session?.user.id;

  const { data: courseRows, error: courseError } = await admin.from('courses').select('id,title').eq('published', true).order('id');
  if (courseError) throw courseError;
  const { data: moduleRows } = await admin.from('course_modules').select('id,course_id,position');
  const { data: lessonRows } = await admin.from('lessons').select('id,module_id,position,completion_rule');
  const { data: quizRows } = await admin.from('quizzes').select('id,lesson_id,course_id,pass_percent');
  const { data: projectRows } = await admin.from('mini_projects').select('id,course_id,checklist_json').eq('published', true);
  const { data: pathRows } = await admin.from('learning_paths').select('id').eq('published', true);

  const progressRows = studentId
    ? (await admin.from('lesson_progress').select('lesson_id,status').eq('profile_id', studentId)).data ?? []
    : [];
  const completedLessons = new Set(progressRows.filter((row) => row.status === 'completed').map((row) => row.lesson_id));
  const moduleMap = new Map((moduleRows ?? []).map((row) => [row.id, row]));
  let lessonCount = 0;
  let quizCount = 0;
  let finalCount = 0;
  let projectCount = 0;
  let practiceDone = false;

  for (const course of courseRows ?? []) {
    const enroll = await student.rpc('enroll_course_self', { p_course: course.id });
    record(`enroll:${course.id}`, enroll.error ? 'FAIL' : 'PASS', enroll.error?.message ?? '');

    const courseModules = (moduleRows ?? []).filter((row) => row.course_id === course.id);
    const moduleIds = new Set(courseModules.map((row) => row.id));
    const lessons = (lessonRows ?? [])
      .filter((row) => moduleIds.has(row.module_id))
      .sort((a, b) => (moduleMap.get(a.module_id)?.position ?? 0) - (moduleMap.get(b.module_id)?.position ?? 0) || a.position - b.position);

    for (const lesson of lessons) {
      if (completedLessons.has(lesson.id)) {
        record(`lesson:${lesson.id}`, 'PASS', 'already-completed');
        lessonCount += 1;
        continue;
      }
      await sleep(1200);
      const quiz = (quizRows ?? []).find((row) => row.lesson_id === lesson.id);
      if (!quiz) {
        const done = await student.rpc('complete_lesson_self', { p_lesson: lesson.id });
        record(`lesson:${lesson.id}`, done.error ? 'FAIL' : 'PASS', done.error?.message ?? '');
        lessonCount += 1;
        continue;
      }
      const detail = await admin.rpc('api_studio_quiz_detail', { p_quiz_id: quiz.id });
      if (detail.error) {
        record(`quiz-detail:${quiz.id}`, 'FAIL', detail.error.message);
        continue;
      }
      const answers = buildSharedAnswers(detail.data.questions ?? []);

      if (!practiceDone) {
        const wrongStart = await rpcWithRateRetry(student, 'api_quiz_start', { p_quiz: quiz.id, p_client_attempt: `qa-wrong-${Date.now()}` });
        if (!wrongStart.error) {
          await student.rpc('api_quiz_submit', { p_attempt: wrongStart.data.id, p_answers: {} });
          const practiceStart = await student.rpc('api_practice_start', {
            p_quiz: quiz.id,
            p_source_attempt: wrongStart.data.id,
            p_client_attempt: `qa-practice-${Date.now()}`,
          });
          if (practiceStart.error) {
            record(`practice-start:${quiz.id}`, 'FAIL', practiceStart.error.message);
          } else {
            const practiceAnswers = {};
            for (const question of practiceStart.data.questions ?? []) {
              if (answers[question.id]) practiceAnswers[question.id] = answers[question.id];
            }
            const practiceSubmit = await student.rpc('api_practice_submit', {
              p_attempt: practiceStart.data.attemptId,
              p_answers: practiceAnswers,
            });
            record(`practice:${quiz.id}`, practiceSubmit.error ? 'FAIL' : 'PASS', practiceSubmit.error?.message ?? '');
            practiceDone = !practiceSubmit.error;
          }
        }
      }

      const start = await rpcWithRateRetry(student, 'api_quiz_start', { p_quiz: quiz.id, p_client_attempt: `qa-pass-${quiz.id}-${Date.now()}` });
      if (start.error) {
        record(`quiz-start:${quiz.id}`, 'FAIL', start.error.message);
        continue;
      }
      const submit = await student.rpc('api_quiz_submit', { p_attempt: start.data.id, p_answers: answers });
      if (submit.error) {
        record(`quiz-submit:${quiz.id}`, 'FAIL', submit.error.message);
        continue;
      }
      const passed = submit.data?.passed === true || Number(submit.data?.percent ?? 0) >= Number(quiz.pass_percent ?? 70);
      record(`quiz:${quiz.id}`, passed ? 'PASS' : 'FAIL', `percent=${submit.data?.percent ?? '?'}`);
      quizCount += 1;
      lessonCount += 1;
    }

    const finalRow = await admin.from('course_finals').select('id').eq('course_id', course.id).maybeSingle();
    const finalId = finalRow.data?.id;
    const finalQuestions = finalId
      ? await admin.from('final_questions').select('*').eq('final_id', finalId)
      : { data: [] };
    if (finalId) {
      const optionRows = await admin.from('final_answer_options').select('*').in('question_id', (finalQuestions.data ?? []).map((q) => q.id));
      const finalAnswers = buildSharedAnswers((finalQuestions.data ?? []).map((q) => ({
        ...q,
        options: (optionRows.data ?? []).filter((o) => o.question_id === q.id).map((o) => ({
          id: o.id, label: o.label, position: o.position, isCorrect: o.is_correct, matchKey: o.match_key,
        })),
      })));
      const start = await student.rpc('api_final_start', { p_course: course.id, p_client_attempt: `qa-final-${course.id}-${Date.now()}` });
      if (start.error) {
        record(`final-start:${course.id}`, 'FAIL', start.error.message);
      } else {
        const submit = await student.rpc('api_final_submit', { p_attempt: start.data.attemptId, p_answers: finalAnswers });
        record(`final:${course.id}`, submit.error ? 'FAIL' : (submit.data?.passed ? 'PASS' : 'FAIL'), submit.error?.message ?? `percent=${submit.data?.percent}`);
        finalCount += 1;
      }
    }

    for (const project of (projectRows ?? []).filter((row) => row.course_id === course.id)) {
      const indexes = (project.checklist_json ?? []).map((_, index) => index);
      const progress = await student.rpc('api_project_progress', { p_project: project.id, p_checked: indexes });
      record(`project:${project.id}`, progress.error ? 'FAIL' : 'PASS', progress.error?.message ?? '');
      projectCount += 1;
    }

    const completion = await student.rpc('api_course_completion', { p_course: course.id });
    record(`completion:${course.id}`, completion.error ? 'FAIL' : (completion.data?.completed ? 'PASS' : 'PENDING'), completion.error?.message ?? '');
  }

  record('paths', (pathRows?.length ?? 0) >= 2 ? 'PASS' : 'FAIL', `count=${pathRows?.length ?? 0}`);
  const finalProgress = studentId
    ? (await admin.from('lesson_progress').select('lesson_id,status').eq('profile_id', studentId)).data ?? []
    : [];
  const finalQuizAttempts = studentId
    ? (await admin.from('quiz_attempts').select('quiz_id,status').eq('profile_id', studentId)).data ?? []
    : [];
  const dbLessonCount = finalProgress.filter((row) => row.status === 'completed').length;
  const dbQuizCount = new Set(finalQuizAttempts.filter((row) => row.status === 'completed').map((row) => row.quiz_id)).size;
  record('totals', dbLessonCount === 45 && dbQuizCount === 15 && finalCount === 3 && projectCount === 6 ? 'PASS' : 'FAIL',
    `lessons=${dbLessonCount} quizzes=${dbQuizCount} finals=${finalCount} projects=${projectCount} (run-lessons=${lessonCount} run-quizzes=${quizCount})`);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  console.log(JSON.stringify({ status: 'COMPLETE', results }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
