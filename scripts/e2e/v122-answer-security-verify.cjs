#!/usr/bin/env node
'use strict';
/**
 * V12.2 answer-security verification over the real hosted API.
 * Uses only public/student RPCs and never prints answer material.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v122', 'security');
const results = [];
const FORBIDDEN = ['match_key', 'matchKey', 'answer_key', 'answerKey', 'correct_option', 'correctOption', 'accepted_answers', 'acceptedAnswers', 'correctAnswer', 'correct_answer'];

function env() {
  const all = {};
  for (const file of ['.env.local', '.env.qa.local']) {
    const target = path.join(__dirname, '..', '..', file);
    if (!fs.existsSync(target)) continue;
    for (const line of fs.readFileSync(target, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) all[match[1]] = match[2];
    }
  }
  return all;
}

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? `: ${detail}` : ''}`);
}

function forbiddenPaths(value, trail = '$', found = []) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => forbiddenPaths(entry, `${trail}[${index}]`, found));
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN.includes(key)) found.push(`${trail}.${key}`);
      if ((key === 'isCorrect' || key === 'is_correct') && trail.includes('.options[')) found.push(`${trail}.${key}`);
      forbiddenPaths(child, `${trail}.${key}`, found);
    }
  }
  return found;
}

function walkQuestions(payload) {
  const questions = [];
  if (Array.isArray(payload?.questions)) {
    for (const entry of payload.questions) questions.push(entry);
  }
  if (Array.isArray(payload?.result?.questions)) {
    for (const entry of payload.result.questions) questions.push(entry);
  }
  return questions;
}

function typeRuleFailures(payload) {
  const failures = [];
  for (const question of walkQuestions(payload)) {
    const type = question.type;
    const options = Array.isArray(question.options) ? question.options : [];
    if ((type === 'fill' || type === 'image') && options.length > 0) {
      failures.push(`${question.id}:${type}-options=${options.length}`);
    }
    if (type === 'ordering' && options.some((option) => Number(option.position ?? 0) !== 0)) {
      failures.push(`${question.id}:ordering-position-leak`);
    }
  }
  return failures;
}

async function main() {
  const cfg = env();
  if (!cfg.BEUN_QA_STUDENT_EMAIL || !cfg.BEUN_QA_STUDENT_PASSWORD || !cfg.BEUN_QA_ADMIN_EMAIL) {
    record('credentials', 'BLOCKED_CREDENTIAL');
    process.exitCode = 0;
    return;
  }
  const student = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const admin = createClient(cfg.EXPO_PUBLIC_SUPABASE_URL, cfg.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const login = await student.auth.signInWithPassword({ email: cfg.BEUN_QA_STUDENT_EMAIL, password: cfg.BEUN_QA_STUDENT_PASSWORD });
  const adminLogin = await admin.auth.signInWithPassword({ email: cfg.BEUN_QA_ADMIN_EMAIL, password: cfg.BEUN_QA_ADMIN_PASSWORD });
  if (login.error || adminLogin.error) {
    record('login', 'FAIL', login.error?.message ?? adminLogin.error?.message);
    process.exitCode = 1;
    return;
  }
  record('login', 'PASS');
  const studentId = login.data.session.user.id;

  const quizzes = await admin.from('quizzes').select('id,course_id').order('id');
  const courses = await admin.from('courses').select('id').eq('published', true).order('id');
  if (quizzes.error || courses.error) {
    record('catalog', 'FAIL', quizzes.error?.message ?? courses.error?.message);
    process.exitCode = 1;
    return;
  }

  let quizSafe = 0;
  for (const quiz of quizzes.data ?? []) {
    const detail = await student.rpc('api_quiz_detail', { p_quiz: quiz.id });
    if (detail.error) {
      record(`quiz:${quiz.id}`, 'FAIL', detail.error.message);
      continue;
    }
    const leaks = forbiddenPaths(detail.data);
    const rules = typeRuleFailures(detail.data);
    if (leaks.length || rules.length) {
      record(`quiz:${quiz.id}`, 'FAIL', [...leaks, ...rules].slice(0, 6).join('|'));
    } else {
      quizSafe += 1;
    }
  }
  record('quiz-detail-security', quizSafe === (quizzes.data ?? []).length ? 'PASS' : 'FAIL', `safe=${quizSafe}/${(quizzes.data ?? []).length}`);

  let finalSafe = 0;
  for (const course of courses.data ?? []) {
    const detail = await student.rpc('api_final_detail', { p_course: course.id });
    if (detail.error) {
      record(`final:${course.id}`, 'FAIL', detail.error.message);
      continue;
    }
    const leaks = forbiddenPaths(detail.data);
    const rules = typeRuleFailures(detail.data);
    if (leaks.length || rules.length) {
      record(`final:${course.id}`, 'FAIL', [...leaks, ...rules].slice(0, 6).join('|'));
    } else {
      finalSafe += 1;
    }
  }
  record('final-detail-security', finalSafe === (courses.data ?? []).length ? 'PASS' : 'FAIL', `safe=${finalSafe}/${(courses.data ?? []).length}`);

  const attempts = await admin.from('quiz_attempts').select('id,quiz_id,status,percent').eq('profile_id', studentId).eq('status', 'completed').order('completed_at', { ascending: false }).limit(3);
  let historySafe = 0;
  for (const attempt of attempts.data ?? []) {
    const receipt = await student.rpc('api_quiz_attempt_json', { p_attempt: attempt.id });
    const leaks = receipt.error ? ['rpc-error'] : forbiddenPaths(receipt.data);
    if (!receipt.error && !leaks.length) historySafe += 1;
    else record(`history:${attempt.quiz_id}`, 'FAIL', receipt.error?.message ?? leaks.slice(0, 4).join('|'));
  }
  record('quiz-history-security', historySafe === (attempts.data ?? []).length && historySafe > 0 ? 'PASS' : 'FAIL', `safe=${historySafe}/${(attempts.data ?? []).length}`);

  const finalAttempts = await admin.from('final_attempts').select('id,course_id,status,percent').eq('profile_id', studentId).eq('status', 'completed').order('completed_at', { ascending: false }).limit(3);
  let finalHistorySafe = 0;
  for (const attempt of finalAttempts.data ?? []) {
    const receipt = await student.rpc('api_final_result', { p_attempt: attempt.id });
    const leaks = receipt.error ? ['rpc-error'] : forbiddenPaths(receipt.data);
    if (!receipt.error && !leaks.length) finalHistorySafe += 1;
    else record(`final-history:${attempt.course_id}`, 'FAIL', receipt.error?.message ?? leaks.slice(0, 4).join('|'));
  }
  record('final-history-security', finalHistorySafe === (finalAttempts.data ?? []).length && finalHistorySafe > 0 ? 'PASS' : 'FAIL', `safe=${finalHistorySafe}/${(finalAttempts.data ?? []).length}`);

  const wrong = await admin.from('quiz_attempts').select('id,quiz_id').eq('profile_id', studentId).eq('status', 'completed').lt('percent', 100).limit(1);
  if (wrong.data?.[0]) {
    const practice = await student.rpc('api_practice_start', {
      p_quiz: wrong.data[0].quiz_id,
      p_source_attempt: wrong.data[0].id,
      p_client_attempt: `qa-security-practice-${Date.now()}`,
    });
    if (practice.error) record('practice-security', 'FAIL', practice.error.message);
    else {
      const leaks = forbiddenPaths(practice.data);
      const rules = typeRuleFailures(practice.data);
      record('practice-security', leaks.length || rules.length ? 'FAIL' : 'PASS', [...leaks, ...rules].slice(0, 5).join('|'));
    }
  } else {
    record('practice-security', 'BLOCKED', 'no wrong attempt available');
  }

  const attemptCount = await admin.from('quiz_attempts').select('id', { count: 'exact', head: true }).eq('profile_id', studentId);
  const finalCount = await admin.from('final_attempts').select('id', { count: 'exact', head: true }).eq('profile_id', studentId);
  record('history-preserved', (attemptCount.count ?? 0) > 0 && (finalCount.count ?? 0) > 0 ? 'PASS' : 'FAIL',
    `quiz-attempts=${attemptCount.count ?? 0} final-attempts=${finalCount.count ?? 0}`);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  process.exitCode = results.some((row) => row.status === 'FAIL') ? 1 : 0;
}

main().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
