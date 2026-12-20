#!/usr/bin/env node
'use strict';
/**
 * V29 QA fixture + network-isolation kit (A03 Wave 2) — USAGE CONTRACT for A02.
 * ============================================================================
 *
 * WHAT THIS IS
 * A local-only fixture layer for the V29 Expo Web screenshot campaign. The app runs
 * as real Expo Web (`npm run web`), and every request it makes to the hosted
 * Supabase project (project ref `uyallpcykygkdcezpgym`) is served from the synthetic
 * datasets below or ABORTED — nothing ever reaches the network. There is no src/
 * change and no production auth bypass: the layer exists only inside this module and
 * only inside the Playwright capture harness that loads it.
 *
 * ACTIVATION (inside your capture harness — do NOT modify v25-web-capture.cjs, wrap it):
 *   const { createFixtureRouter, installV29FixtureLayer, browserIsolationShimSource,
 *           buildAuthStorageSeed, SYNTHETIC_IDS, QA_USERS } =
 *     require('./v29-qa-fixtures.cjs');
 *   const router = createFixtureRouter({ role: 'student' });   // 'guest'|'student'|'instructor'|'admin'
 *   const ctx = await browser.newContext({ viewport: {...} });
 *   await ctx.addInitScript(browserIsolationShimSource());     // blocks WS/EventSource/sendBeacon
 *   const page = await ctx.newPage();
 *   const uninstall = await installV29FixtureLayer(page, router); // fetch/XHR via page.route glob on every URL
 *   // Seeded session (authenticated roles) BEFORE any app navigation:
 *   if (role !== 'guest') {
 *     const seed = buildAuthStorageSeed(role);                 // { key, value }
 *     await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [seed.key, seed.value]);
 *   }
 *   ROLE SWITCH: recreate the router + context per role (router.setRole is available
 *   but a fresh context is the deterministic path).
 *
 * SYNTHETIC IDS (use in routes; the harness resolves ids from DOM testids, so these
 * appear as explore-course-qa-course-1 / lesson-row-qa-course-1-m1-l1 etc.):
 *   courses      qa-course-1..qa-course-5   (1 published+final, 2 mini-project, 3 reading,
 *                                            4 quiz lessons, 5 submitted-for-review draft)
 *   lesson reading qa-course-1-m1-l1 | video qa-course-1-m1-l2 | quiz qa-course-1-m1-l3
 *   quiz         qa-quiz-1 (course 1) / qa-quiz-2 (course 4)
 *   final course  qa-course-1 (qa-final-1, 3 questions, pass 70)
 *   learning path qa-path-1 (courses 1-3), qa-path-2 (course 4)
 *   categories   qa-cat-1..4 ("Örnek Kategori N")
 *   route templates: /course/<id> · /course/<id>/curriculum ·
 *                    /lesson/<lessonId>?courseId=<courseId> · /quiz history via /quiz-history
 *
 * POPULATED vs EMPTY (per role):
 *   student  home/explore/categories/catalog rails, my-learning (3 enrollments), quiz
 *            history, notifications (1 unread of 5), profile/settings, legal, lesson
 *            reading+video+quiz, final intro, learning paths, saved/bookmarks/notes.
 *   guest    catalog + legal populated; every account-scoped table is EMPTY (my-learning,
 *            saved, notifications, history render their empty states).
 *   admin    users/instructors/support/announcements/audit/reports/invitations/review
 *            queue (qa-course-6 is 'submitted'.) all populated.
 *   instructor  own courses (qa-course-1/2), course stats, quiz builder (with answer keys).
 *   WRITES to REST tables are refused with PostgREST 403 42501 (deterministic). Quiz/
 *   practice/final attempt RPCs return synthetic attempts + receipts so the whole flow
 *   renders; enrollment/lesson-progress RPCs (api_start_lesson, api_save_video_position,
 *   enroll_course_self, complete_lesson_self, record_study_session, api_save_*,
 *   api_publish_course, admin_review_course, api_set_course_like...) are refused 42501,
 *   so interactive mutations surface the app's own error states — never a fake success.
 *
 * IDENTITY: every e-mail is @example.invalid, every person name starts with "QA ",
 * every id is a deterministic qa-* literal, and every course description carries the
 * [QA-V29] marker the V25 harness scans for. QA_USERS passwords are fake strings for
 * the login FORM only; the harness should seed the session instead of typing them.
 *
 * SHAPE SOURCES (matched, not guessed): src/data/supabase/hosted.types.ts (table/view
 * Row shapes), supabaseAssessmentRepository.ts mapSharedQuizDetail/buildSharedReceipt,
 * supabaseAssessmentExtrasRepository.ts (final/practice/completion mappers),
 * adminUsersRepository.ts + instructorAdminRepository.ts + supabaseStudioRepository.ts
 * (admin/studio RPC mappers), supabaseNotificationRepository.ts, supabaseProfileRepository.ts
 * PROFILE_COLUMNS/SETTINGS_COLUMNS, legalRepository.ts, sharedPublicCatalogRepository.ts
 * cover URL (course-covers bucket). Storage covers are served as generated PNG bytes.
 */
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const SUPABASE_PROJECT_REF = 'uyallpcykygkdcezpgym';
const AUTH_STORAGE_KEY = `sb-${SUPABASE_PROJECT_REF}-auth-token`;
const ROLES = ['guest', 'student', 'instructor', 'admin'];
const QA_MARKER = '[QA-V29]';
const BASE_ISO = '2026-12-01T09:00:00.000Z'; // deterministic clock base

const QA_USERS = {
  student: {
    id: 'qa-user-student-0001', email: 'ornek.ogrenci@example.invalid', password: 'qa-sifre-ogrenci-1',
    displayName: 'QA Öğrenci', firstName: 'Örnek', lastName: 'Öğrenci', username: 'qa-ogrenci',
  },
  instructor: {
    id: 'qa-user-instructor-0001', email: 'ornek.eitmen@example.invalid', password: 'qa-sifre-eitmen-1',
    displayName: 'QA Eğitmen', firstName: 'Örnek', lastName: 'Eğitmen', username: 'qa-eitmen',
  },
  admin: {
    id: 'qa-user-admin-0001', email: 'ornek.yonetici@example.invalid', password: 'qa-sifre-yonetici-1',
    displayName: 'QA Yönetici', firstName: 'Örnek', lastName: 'Yönetici', username: 'qa-yonetici',
  },
};

const SYNTHETIC_IDS = {
  courses: ['qa-course-1', 'qa-course-2', 'qa-course-3', 'qa-course-4', 'qa-course-5', 'qa-course-6'],
  firstCourseId: 'qa-course-1',
  lessonReadingId: 'qa-course-1-m1-l1',
  lessonVideoId: 'qa-course-1-m1-l2',
  lessonQuizId: 'qa-course-1-m1-l3',
  quizId: 'qa-quiz-1',
  quiz2Id: 'qa-quiz-2',
  finalCourseId: 'qa-course-1',
  finalId: 'qa-final-1',
  pathId: 'qa-path-1',
  path2Id: 'qa-path-2',
  categoryId: 'qa-cat-1',
};

// ---------------------------------------------------------------------------
// Deterministic time + id helpers
// ---------------------------------------------------------------------------
function iso(offsetMinutes) {
  const t = Date.parse(BASE_ISO) + (offsetMinutes || 0) * 60_000;
  return new Date(t).toISOString();
}

// ---------------------------------------------------------------------------
// Synthetic datasets (full hosted.types.ts Row shapes + live extra columns)
// ---------------------------------------------------------------------------
function buildDatasets() {
  const S = QA_USERS.student, I = QA_USERS.instructor, A = QA_USERS.admin;
  const extraStudents = [2, 3, 4, 5].map((n) => ({
    id: `qa-user-student-000${n}`, email: `ornek.ogrenci${n}@example.invalid`, password: `qa-sifre-ogrenci-${n}`,
    displayName: `QA Öğrenci ${n}`, firstName: 'Örnek', lastName: `Öğrenci ${n}`, username: `qa-ogrenci-${n}`,
  }));
  const allUsers = [S, I, A, ...extraStudents];

  const categories = [1, 2, 3, 4].map((n) => ({
    id: `qa-cat-${n}`, name: `Örnek Kategori ${n}`, slug: `qa-kategori-${n}`,
    description: `${QA_MARKER} Sentezik kategori ${n}.`, accent: ['#2563eb', '#059669', '#d97706', '#7c3aed'][n - 1],
    artwork_key: null, position: n, created_at: iso(0), updated_at: iso(0),
  }));

  const courseDefs = [
    { n: 1, cat: 1, published: true, review: 'published', requiresFinal: true, requiresProjects: false, diff: 'beginner' },
    { n: 2, cat: 1, published: true, review: 'published', requiresFinal: false, requiresProjects: true, diff: 'intermediate' },
    { n: 3, cat: 2, published: true, review: 'published', requiresFinal: false, requiresProjects: false, diff: 'beginner' },
    { n: 4, cat: 3, published: true, review: 'published', requiresFinal: false, requiresProjects: false, diff: 'intermediate' },
    { n: 5, cat: 4, published: true, review: 'published', requiresFinal: false, requiresProjects: false, diff: 'beginner' },
    { n: 6, cat: 4, published: false, review: 'submitted', requiresFinal: false, requiresProjects: false, diff: 'advanced' },
  ];
  const courses = courseDefs.map((c) => ({
    id: `qa-course-${c.n}`, slug: `qa-kurs-${c.n}`, title: `Örnek Kurs ${c.n}`,
    subtitle: `${QA_MARKER} Örnek kurs alt başlığı ${c.n}.`,
    description: `${QA_MARKER} Bu kurs tamamen sentetik QA verisidir; hiçbir gerçek kişi veya içerik içermez.`,
    category_id: `qa-cat-${c.cat}`, cover_key: `qa-cover-${c.n}.png`,
    difficulty: c.diff, language: 'tr', estimated_minutes: 90 + c.n * 10,
    content_version: 1, published: c.published, published_at: c.published ? iso(10) : null,
    instructor_name: c.n <= 2 ? QA_USERS.instructor.displayName : 'QA Eğitmen Kadrosu',
    instructor_title: c.n <= 2 ? 'Örnek Eğitmen Ünvanı' : null,
    owner_id: c.n <= 2 ? I.id : A.id,
    min_quiz_percent: 70, requires_final: c.requiresFinal, requires_projects: c.requiresProjects,
    review_status: c.review, review_note: c.review === 'submitted' ? `${QA_MARKER} İnceleme bekliyor.` : null,
    review_revision: 1, submitted_at: c.review === 'submitted' ? iso(-60) : null,
    outcomes_json: [`${QA_MARKER} Örnek çıktı 1`, `${QA_MARKER} Örnek çıktı 2`],
    prerequisites_json: [], skills_json: [`${QA_MARKER} örnek yetenek`],
    target_audience: `${QA_MARKER} Örnek hedef kitle.`,
    created_at: iso(-500), updated_at: iso(-10),
  }));

  const v_course_catalog = courses.filter((c) => c.published).map((c, i) => ({
    id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, description: c.description,
    cover_key: c.cover_key, difficulty: c.difficulty, language: c.language,
    estimated_minutes: c.estimated_minutes, total_minutes: c.estimated_minutes,
    category_id: c.category_id, category_name: categories[c.category_id ? Number(c.category_id.slice(-1)) - 1 : 0].name,
    category_slug: categories[c.category_id ? Number(c.category_id.slice(-1)) - 1 : 0].slug,
    category_accent: categories[c.category_id ? Number(c.category_id.slice(-1)) - 1 : 0].accent,
    content_version: 1, instructor_name: c.instructor_name, instructor_title: c.instructor_title,
    module_count: 2, lesson_count: 12, like_count: i === 0 ? 3 : i === 1 ? 1 : 0,
    enrollments_count: [12, 5, 8, 2][i] || 1,
    outcomes_json: c.outcomes_json, prerequisites_json: c.prerequisites_json, skills_json: c.skills_json,
    target_audience: c.target_audience, published: c.published, published_at: c.published_at,
    created_at: c.created_at, updated_at: c.updated_at,
  }));

  const course_modules = [];
  const lessons = [];
  for (const c of courseDefs) {
    if (!c.published && c.review !== 'submitted') continue;
    const courseId = `qa-course-${c.n}`;
    for (const m of [1, 2]) {
      const mid = `qa-course-${c.n}-m${m}`;
      course_modules.push({
        id: mid, course_id: courseId, name: `Örnek Modül ${m}`, description: `${QA_MARKER} Örnek modül açıklaması.`,
        completion_requirement: 'all_lessons', position: m, created_at: iso(-400), updated_at: iso(-20),
      });
      const types = ['reading', 'video', 'quiz'];
      for (const li of [1, 2, 3]) {
        const lid = `${mid}-l${li}`;
        lessons.push({
          id: lid, module_id: mid, title: `Örnek Ders ${m}-${li}`,
          objective: `${QA_MARKER} Örnek ders hedefi.`, type: types[li - 1],
          estimated_minutes: 15, blocks_version: 1, completion_rule: 'read_and_scroll',
          preview: c.n === 3 && li === 1, position: li, xp_reward: 10,
          created_at: iso(-400), updated_at: iso(-20),
        });
      }
    }
  }

  const lesson_blocks = [];
  const block = (id, lessonId, position, type, payload) => lesson_blocks.push({
    id, lesson_id: lessonId, position, type, payload_json: payload,
    created_at: iso(-300), updated_at: iso(-20),
  });
  const l1 = SYNTHETIC_IDS.lessonReadingId;
  block('qa-block-1', l1, 1, 'heading', { level: 2, text: `${QA_MARKER} Örnek Başlık` });
  block('qa-block-2', l1, 2, 'paragraph', { text: `${QA_MARKER} Bu paragraf sentetik QA içeriğidir. Örnek okuma metni burada yer alır.` });
  block('qa-block-3', l1, 3, 'bullets', { points: [`${QA_MARKER} Örnek madde 1`, `${QA_MARKER} Örnek madde 2`] });
  block('qa-block-4', l1, 4, 'callout', { title: 'Örnek Not', text: `${QA_MARKER} Örnek açıklama kutusu metni.` });
  block('qa-block-5', l1, 5, 'code', { language: 'javascript', code: 'console.log("[QA-V29] örnek");', filename: 'qa-ornek.js' });
  block('qa-block-6', l1, 6, 'quiz_link', { quizId: SYNTHETIC_IDS.quizId, title: 'Örnek Sınav', description: `${QA_MARKER} Örnek sınav bağlantısı.` });
  const l2 = SYNTHETIC_IDS.lessonVideoId;
  block('qa-block-7', l2, 1, 'heading', { level: 2, text: `${QA_MARKER} Örnek Video Dersi` });
  block('qa-block-8', l2, 2, 'video', { provider: 'native', videoId: null, uri: null, caption: `${QA_MARKER} Örnek video yer tutucusu.` });
  const l3 = SYNTHETIC_IDS.lessonQuizId;
  block('qa-block-9', l3, 1, 'heading', { level: 2, text: `${QA_MARKER} Örnek Sınav Dersi` });
  block('qa-block-10', l3, 2, 'paragraph', { text: `${QA_MARKER} Bu dersin sonunda örnek sınav yer alır.` });
  block('qa-block-11', 'qa-course-4-m1-l3', 1, 'paragraph', { text: `${QA_MARKER} İkinci örnek sınav dersi metni.` });

  const quizzes = [
    { id: SYNTHETIC_IDS.quizId, lesson_id: l3, course_id: 'qa-course-1', title: 'Örnek Sınav 1', description: `${QA_MARKER} Örnek sınav.`, pass_percent: 70, position: 1, question_count: 5, quiz_version: 1, time_limit_seconds: 600, xp_reward: 20, created_at: iso(-300), updated_at: iso(-20) },
    { id: SYNTHETIC_IDS.quiz2Id, lesson_id: 'qa-course-4-m1-l3', course_id: 'qa-course-4', title: 'Örnek Sınav 2', description: `${QA_MARKER} Örnek sınav 2.`, pass_percent: 70, position: 1, question_count: 5, quiz_version: 1, time_limit_seconds: null, xp_reward: 20, created_at: iso(-300), updated_at: iso(-20) },
  ];

  const questionTypes = ['single', 'multiple', 'boolean', 'fill', 'ordering'];
  const questions = [];
  const answerOptions = [];
  for (const quiz of quizzes) {
    for (let i = 1; i <= 5; i += 1) {
      const qid = `qa-q-${quiz.id.slice(-1)}-${i}`;
      const type = questionTypes[i - 1];
      const payload = type === 'multiple' ? { minSelections: 2, maxSelections: 3 }
        : type === 'fill' ? { placeholder: 'Cevabınızı yazın', maxLength: 120, caseSensitive: false }
          : type === 'matching' ? { matchOptions: [] } : {};
      questions.push({
        id: qid, quiz_id: quiz.id, type, prompt: `${QA_MARKER} Örnek soru ${i}: seçeneklerden doğru olanı seçin.`,
        payload_json: payload, points: 10, position: i, explanation: `${QA_MARKER} Örnek açıklama.`,
        created_at: iso(-300), updated_at: iso(-20),
      });
      for (let o = 1; o <= (type === 'boolean' ? 2 : 4); o += 1) {
        answerOptions.push({
          id: `qa-opt-${quiz.id.slice(-1)}-${i}-${o}`, question_id: qid,
          label: type === 'boolean' ? (o === 1 ? 'Doğru' : 'Yanlış') : `${QA_MARKER} Seçenek ${o}`,
          is_correct: o === 1, match_key: null, position: o, created_at: iso(-300),
        });
      }
    }
  }

  const course_finals = [{
    id: SYNTHETIC_IDS.finalId, course_id: SYNTHETIC_IDS.finalCourseId, title: 'Örnek Final Sınavı',
    description: `${QA_MARKER} Örnek final.`, pass_percent: 70, time_limit_seconds: 900,
    published: true, version: 1, created_at: iso(-200), updated_at: iso(-20),
  }];
  const final_questions = [1, 2, 3].map((i) => ({
    id: `qa-fq-${i}`, final_id: SYNTHETIC_IDS.finalId, type: 'single',
    prompt: `${QA_MARKER} Örnek final sorusu ${i}.`, payload_json: {}, points: 10, position: i,
    explanation: `${QA_MARKER} Örnek final açıklaması.`,
  }));
  const final_answer_options = [];
  for (const q of final_questions) {
    for (let o = 1; o <= 3; o += 1) {
      final_answer_options.push({ id: `qa-fopt-${q.id.slice(-1)}-${o}`, question_id: q.id, label: `${QA_MARKER} Final Seçenek ${o}`, is_correct: o === 1, match_key: null, position: o });
    }
  }

  const lessonCountOf = (courseId) => lessons.filter((l) => l.module_id.startsWith(courseId)).length;
  const enrollments = ['qa-course-1', 'qa-course-2', 'qa-course-3'].map((cid, i) => ({
    id: `qa-enroll-${i + 1}`, profile_id: S.id, course_id: cid, enrolled_at: iso(-100 + i),
    completed_at: null, revision: 1, operation_id: `qa-op-enroll-${i + 1}`,
  }));
  const course_progress = [
    { id: 'qa-cprog-1', profile_id: S.id, course_id: 'qa-course-1', percent: 45, completed_lessons: 5, total_lessons: lessonCountOf('qa-course-1'), completed_modules: 0, total_modules: 2, last_lesson_id: 'qa-course-1-m1-l2', last_activity_at: iso(-15), completed_at: null, updated_at: iso(-15) },
    { id: 'qa-cprog-2', profile_id: S.id, course_id: 'qa-course-2', percent: 10, completed_lessons: 1, total_lessons: lessonCountOf('qa-course-2'), completed_modules: 0, total_modules: 2, last_lesson_id: 'qa-course-2-m1-l1', last_activity_at: iso(-40), completed_at: null, updated_at: iso(-40) },
    { id: 'qa-cprog-3', profile_id: S.id, course_id: 'qa-course-3', percent: 0, completed_lessons: 0, total_lessons: lessonCountOf('qa-course-3'), completed_modules: 0, total_modules: 2, last_lesson_id: null, last_activity_at: null, completed_at: null, updated_at: iso(-80) },
  ];
  const lesson_progress = [
    { id: 'qa-lprog-1', profile_id: S.id, course_id: 'qa-course-1', lesson_id: 'qa-course-1-m1-l1', status: 'completed', progress_percent: 100, position_seconds: 0, revision: 2, started_at: iso(-30), completed_at: iso(-29), updated_at: iso(-29) },
    { id: 'qa-lprog-2', profile_id: S.id, course_id: 'qa-course-1', lesson_id: l2, status: 'in_progress', progress_percent: 30, position_seconds: 45, revision: 1, started_at: iso(-15), completed_at: null, updated_at: iso(-15) },
  ];
  const quiz_attempts = [1, 2, 3].map((n) => ({
    id: `qa-qattempt-${n}`, profile_id: S.id, quiz_id: SYNTHETIC_IDS.quizId, lesson_id: l3,
    client_attempt_id: `qa-client-attempt-${n}`, quiz_version: 1, status: 'completed',
    score: [80, 100, 60][n - 1], max_score: 100, percent: [80, 100, 60][n - 1],
    passed: n <= 2, request_hash: `qa-hash-${n}`, started_at: iso(-70 + n), completed_at: iso(-70 + n + 1),
  }));
  const practice_attempts = [{
    id: 'qa-pattempt-1', profile_id: S.id, quiz_id: SYNTHETIC_IDS.quizId, source_attempt_id: 'qa-qattempt-1',
    client_attempt_id: 'qa-practice-client-1', status: 'completed', score: 70, max_score: 100,
    percent: 70, started_at: iso(-50), completed_at: iso(-50),
  }];
  const final_attempts = [{
    id: 'qa-fattempt-1', profile_id: S.id, course_id: SYNTHETIC_IDS.finalCourseId, final_id: SYNTHETIC_IDS.finalId,
    final_version: 1, client_attempt_id: 'qa-final-client-1', status: 'completed', score: 86,
    max_score: 100, percent: 86, passed: true, started_at: iso(-25), completed_at: iso(-25),
  }];
  const quiz_receipts = quiz_attempts.map((a, i) => ({
    id: `qa-qreceipt-${i + 1}`, attempt_id: a.id, profile_id: S.id, quiz_id: a.quiz_id, quiz_version: 1,
    score: a.score, max_score: a.max_score, percent: a.percent, pass_percent: 70, passed: a.passed,
    verified_at: a.completed_at,
  }));
  const finalReceipts = [];
  const learning_paths = [
    { id: SYNTHETIC_IDS.pathId, slug: 'qa-yol-1', title: 'Örnek Öğrenme Yolu 1', subtitle: `${QA_MARKER} Örnek yol alt başlığı.`, description: `${QA_MARKER} Örnek öğrenme yolu açıklaması.`, level: 'beginner', audience: 'Örnek kitle', purpose: `${QA_MARKER} Örnek amaç.`, next_steps: `${QA_MARKER} Örnek sonraki adımlar.`, estimated_minutes: 300, position: 1, published: true, prerequisites_json: [], skills_json: [`${QA_MARKER} yol yeteneği`], created_at: iso(-450), updated_at: iso(-30) },
    { id: SYNTHETIC_IDS.path2Id, slug: 'qa-yol-2', title: 'Örnek Öğrenme Yolu 2', subtitle: `${QA_MARKER} Örnek yol alt başlığı 2.`, description: `${QA_MARKER} Örnek öğrenme yolu 2 açıklaması.`, level: 'intermediate', audience: 'Örnek kitle 2', purpose: `${QA_MARKER} Örnek amaç 2.`, next_steps: null, estimated_minutes: 180, position: 2, published: true, prerequisites_json: [], skills_json: [`${QA_MARKER} yol yeteneği 2`], created_at: iso(-440), updated_at: iso(-31) },
  ];
  const learning_path_courses = [
    { path_id: SYNTHETIC_IDS.pathId, course_id: 'qa-course-1', position: 1 },
    { path_id: SYNTHETIC_IDS.pathId, course_id: 'qa-course-2', position: 2 },
    { path_id: SYNTHETIC_IDS.pathId, course_id: 'qa-course-3', position: 3 },
    { path_id: SYNTHETIC_IDS.path2Id, course_id: 'qa-course-4', position: 1 },
  ];
  const mini_projects = [{
    id: 'qa-project-1', course_id: 'qa-course-2', slug: 'qa-proje-1', title: 'Örnek Mini Proje 1',
    description: `${QA_MARKER} Örnek mini proje açıklaması.`, level: 'intermediate', published: true,
    estimated_minutes: 45, goals_json: [`${QA_MARKER} Örnek hedef`], requirements_json: [`${QA_MARKER} Örnek gereksinim`],
    checklist_json: [`${QA_MARKER} Kontrol maddesi 1`, `${QA_MARKER} Kontrol maddesi 2`],
    hints_json: [`${QA_MARKER} Örnek ipucu`], steps_json: [`${QA_MARKER} Adım 1`],
    starter_code: '// [QA-V29] örnek başlangıç kodu', starter_language: 'javascript',
    solution_code: '// [QA-V29] örnek çözüm', solution_language: 'javascript',
    expected_output: `${QA_MARKER} Örnek çıktı.`, created_at: iso(-350), updated_at: iso(-25),
  }];
  const mini_project_progress = [{
    profile_id: S.id, project_id: 'qa-project-1', checked_indexes: [0], completed_at: null, updated_at: iso(-12),
  }];
  const announcements = [1, 2, 3].map((n) => ({
    id: `qa-ann-${n}`, title: `Örnek Duyuru ${n}`, body: `${QA_MARKER} Örnek duyuru metni ${n}.`,
    audience: n === 3 ? 'admins' : 'all', published: true, publish_at: iso(-90 + n), href: null,
    created_by: A.id, created_at: iso(-90 + n),
  }));
  const notifications = [
    { id: 'qa-notif-1', audience: 'all', user_id: null, type: 'system', title: 'Örnek Sistem Bildirimi', body: `${QA_MARKER} Örnek sistem bildirimi metni.`, href: '/announcements', created_at: iso(-20) },
    { id: 'qa-notif-2', audience: 'all', user_id: null, type: 'course', title: 'Örnek Kurs Bildirimi', body: `${QA_MARKER} Örnek kurs güncellemesi.`, href: '/course/qa-course-1', created_at: iso(-22) },
    { id: 'qa-notif-3', audience: 'user', user_id: S.id, type: 'system', title: 'Örnek Kişisel Bildirim', body: `${QA_MARKER} Örnek kişisel bildirim.`, href: null, created_at: iso(-24) },
    { id: 'qa-notif-4', audience: 'user', user_id: I.id, type: 'system', title: 'Örnek Eğitmen Bildirimi', body: `${QA_MARKER} Örnek eğitmen bildirimi.`, href: null, created_at: iso(-26) },
    { id: 'qa-notif-5', audience: 'all', user_id: null, type: 'course', title: 'Örnek Kurs Bildirimi 2', body: `${QA_MARKER} Örnek kurs güncellemesi 2.`, href: '/course/qa-course-2', created_at: iso(-28) },
  ];
  const notification_reads = [{ notification_id: 'qa-notif-1', profile_id: S.id, read_at: iso(-19) }];
  const legal_documents = [
    { id: 'qa-legal-kvkk', document_type: 'kvkk', title: 'Örnek KVKK Aydınlatma Metni', locale: 'tr', status: 'published', version: 1, effective_at: iso(-600), published_at: iso(-600), content_hash: 'qa-hash-kvkk-1', content: `${QA_MARKER}\n\nBu örnek KVKK metni tamamen sentetiktir.`, created_at: iso(-600), updated_at: iso(-60) },
    { id: 'qa-legal-privacy', document_type: 'privacy', title: 'Örnek Gizlilik Politikası', locale: 'tr', status: 'published', version: 1, effective_at: iso(-600), published_at: iso(-600), content_hash: 'qa-hash-privacy-1', content: `${QA_MARKER}\n\nBu örnek gizlilik politikası sentetiktir.`, created_at: iso(-600), updated_at: iso(-60) },
    { id: 'qa-legal-terms', document_type: 'terms', title: 'Örnek Kullanım Koşulları', locale: 'tr', status: 'published', version: 1, effective_at: iso(-600), published_at: iso(-600), content_hash: 'qa-hash-terms-1', content: `${QA_MARKER}\n\nBu örnek kullanım koşulları sentetiktir.`, created_at: iso(-600), updated_at: iso(-60) },
  ];
  const user_legal_acceptances = [{ id: 'qa-accept-1', user_id: S.id, document_id: 'qa-legal-kvkk', accepted_at: iso(-550) }];
  const profiles = allUsers.map((u, i) => ({
    id: u.id, display_name: u.displayName, username: u.username, avatar_url: null,
    bio: `${QA_MARKER} Örnek profil açıklaması.`, role: u === I ? 'instructor' : u === A ? 'admin' : 'user',
    onboarding_completed: true, revision: 1, created_at: iso(-600 + i), updated_at: iso(-5),
    first_name: u.firstName, last_name: u.lastName, instructor_title: u === I ? 'Örnek Eğitmen Ünvanı' : null,
    expertise: u === I ? 'Örnek Uzmanlık' : null, account_status: 'active',
  }));
  const user_settings = allUsers.map((u, i) => ({
    profile_id: u.id, theme_preference: 'system', language: 'tr', timezone: 'Europe/Istanbul',
    daily_goal_minutes: 30, weekly_goal_minutes: 210, notify_course_updates: true, notify_reminders: true,
    notify_announcements: true, notify_new_courses: true, reduce_motion: false, high_contrast: false,
    reminder_time: '20:00', reminder_days: '1,2,3,4,5', auto_next_lesson: false, default_video_speed: 1,
    reading_theme: 'system', reduce_transparency: false, haptics_enabled: true,
    liquid_glass_mode: 'auto', font_scale: 1, revision: 1, created_at: iso(-600), updated_at: iso(-6 + i),
  }));
  const user_privacy_preferences = allUsers.map((u) => ({
    profile_id: u.id, analytics_opt_in: false, marketing_opt_in: false, updated_at: iso(-7),
  }));
  const study_plans = [1, 2, 3, 4, 5, 6, 7].map((d) => ({
    profile_id: S.id, day_of_week: d, target_minutes: 30, updated_at: iso(-8),
  }));
  const study_sessions = [1, 2, 3].map((n) => ({
    id: `qa-session-${n}`, profile_id: S.id, lesson_id: 'qa-course-1-m1-l1', minutes: 15 + n,
    occurred_at: iso(-100 + n * 30), operation_id: `qa-op-session-${n}`,
  }));
  const search_history = [{ id: 'qa-search-1', profile_id: S.id, query: 'örnek arama', created_at: iso(-35) }];
  const learning_notes = [
    { id: 'qa-note-1', profile_id: S.id, course_id: 'qa-course-1', lesson_id: l1, body: `${QA_MARKER} Örnek ders notu.`, revision: 1, created_at: iso(-40), updated_at: iso(-40), deleted_at: null },
    { id: 'qa-note-2', profile_id: S.id, course_id: 'qa-course-1', lesson_id: l2, body: `${QA_MARKER} Örnek ders notu 2.`, revision: 1, created_at: iso(-38), updated_at: iso(-38), deleted_at: null },
  ];
  const lesson_bookmarks = [{ course_id: 'qa-course-1', lesson_id: l1, profile_id: S.id, created_at: iso(-36) }];
  const lesson_highlights = [{ id: 'qa-hl-1', lesson_id: l1, block_id: 'qa-block-2', profile_id: S.id, snippet: `${QA_MARKER} Örnek vurgu metni.`, created_at: iso(-34) }];
  const course_bookmarks = [{ course_id: 'qa-course-2', profile_id: S.id, created_at: iso(-33) }];
  const course_likes = [{ course_id: 'qa-course-2', user_id: S.id, created_at: iso(-32) }];
  const course_like_counts = [{ course_id: 'qa-course-1', like_count: 3 }, { course_id: 'qa-course-2', like_count: 1 }, { course_id: 'qa-course-3', like_count: 0 }, { course_id: 'qa-course-4', like_count: 0 }];
  const support_requests = [
    { id: 'qa-support-1', user_id: S.id, category: 'technical', subject: `${QA_MARKER} Örnek destek talebi`, description: 'Örnek destek talebi açıklaması.', status: 'open', admin_response: null, created_at: iso(-45), updated_at: iso(-45) },
    { id: 'qa-support-2', user_id: S.id, category: 'account', subject: `${QA_MARKER} Örnek hesap talebi`, description: 'Örnek hesap talebi açıklaması.', status: 'in_progress', admin_response: `${QA_MARKER} Örnek yönetici yanıtı.`, created_at: iso(-55), updated_at: iso(-44) },
    { id: 'qa-support-3', user_id: extraStudents[0].id, category: 'content', subject: `${QA_MARKER} Örnek içerik talebi`, description: 'Örnek içerik talebi.', status: 'resolved', admin_response: `${QA_MARKER} Örnek çözüm yanıtı.`, created_at: iso(-65), updated_at: iso(-50) },
  ];
  const content_reports = [
    { id: 'qa-report-1', profile_id: S.id, course_id: 'qa-course-1', lesson_id: null, quiz_id: null, category: 'typo', message: `${QA_MARKER} Örnek içerik hatası bildirimi.`, status: 'open', resolution_note: null, created_at: iso(-42), updated_at: iso(-42) },
    { id: 'qa-report-2', profile_id: extraStudents[1].id, course_id: 'qa-course-2', lesson_id: null, quiz_id: null, category: 'broken_link', message: `${QA_MARKER} Örnek bozuk bağlantı bildirimi.`, status: 'resolved', resolution_note: 'Örnek çözüm.', created_at: iso(-52), updated_at: iso(-48) },
  ];
  const privacy_requests = [{ id: 'qa-privacy-1', user_id: S.id, request_type: 'account_deletion', details: `${QA_MARKER} Örnek gizlilik talebi.`, status: 'pending', created_at: iso(-46), updated_at: iso(-46) }];
  const audit_logs = [1, 2, 3].map((n) => ({
    id: `qa-audit-${n}`, action: 'qa.example_action', actor_id: A.id, target_type: 'course',
    target_id: 'qa-course-1', result: 'success', meta_json: { [QA_MARKER]: 'örnek denetim kaydı' },
    created_at: iso(-60 + n),
  }));
  const audit_events = [1, 2].map((n) => ({
    id: `qa-aevent-${n}`, created_at: iso(-61 + n), event_type: 'qa.role_change',
    actor_id: A.id, subject_id: I.id, metadata_json: { [QA_MARKER]: 'örnek rol olayı' },
  }));
  const instructor_invitations = [
    { id: 'qa-invite-1', email: 'ornek.yeni-eitmen@example.invalid', first_name: 'Örnek', last_name: 'Yeni Eğitmen', title: 'Örnek Ünvan', status: 'pending', expires_at: iso(60 * 24 * 7), created_at: iso(-70), delivery_id: null, delivery_requested_at: null, auth_user_id: null },
    { id: 'qa-invite-2', email: 'ornek.eski-eitmen@example.invalid', first_name: 'Örnek', last_name: 'Eski Eğitmen', title: null, status: 'accepted', expires_at: iso(60 * 24), created_at: iso(-160), delivery_id: 'qa-delivery-2', delivery_requested_at: iso(-159), auth_user_id: 'qa-user-instructor-0002' },
  ];
  const publication_receipts = [{ id: 'qa-pub-1', course_id: 'qa-course-1', revision: 1, published_at: iso(10), published_by: A.id }];
  const media_assets = [{ id: 'qa-media-1', path: 'course-covers/qa-cover-1.png', mime: 'image/png', bytes: 1024, created_by: I.id, created_at: iso(-200) }];
  const lesson_assets = [
    { id: 'qa-asset-1', lesson_id: SYNTHETIC_IDS.lessonReadingId, kind: 'attachment', uri: `https://${SUPABASE_PROJECT_REF}.supabase.co/storage/v1/object/public/course-covers/qa-cover-1.png`, bytes: 2048, checksum: 'qa-checksum-1', version: 1 },
    { id: 'qa-asset-2', lesson_id: SYNTHETIC_IDS.lessonVideoId, kind: 'video', uri: `https://${SUPABASE_PROJECT_REF}.supabase.co/storage/v1/object/public/course-covers/qa-cover-2.png`, bytes: 4096, checksum: 'qa-checksum-2', version: 1 },
  ];
  const sharedQuizQuestions = buildSharedQuestions(questions, answerOptions);

  return {
    users: allUsers, categories, courses, v_course_catalog, course_modules, lessons, lesson_blocks,
    quizzes, questions, answerOptions, sharedQuizQuestions, course_finals, final_questions,
    final_answer_options, enrollments, course_progress, lesson_progress, quiz_attempts,
    practice_attempts, final_attempts, quiz_receipts, finalReceipts, learning_paths,
    learning_path_courses, mini_projects, mini_project_progress, announcements, notifications,
    notification_reads, legal_documents, user_legal_acceptances, profiles, user_settings,
    user_privacy_preferences, study_plans, study_sessions, search_history, learning_notes,
    lesson_bookmarks, lesson_highlights, course_bookmarks, course_likes, course_like_counts,
    support_requests, content_reports, privacy_requests, audit_logs, audit_events,
    instructor_invitations, publication_receipts, media_assets, lesson_assets, course_assignments: [],
  };
}

/** Shared api_quiz_* question shape (mapSharedQuestionList contract). */
function buildSharedQuestions(questions, answerOptions) {
  return questions.map((q) => ({
    id: q.id, quizId: q.quiz_id, type: q.type, prompt: q.prompt,
    payload: q.payload_json, points: q.points, position: q.position,
    explanation: q.explanation,
    options: answerOptions.filter((o) => o.question_id === q.id).map((o) => ({
      id: o.id, questionId: o.question_id, label: o.label, position: o.position,
    })),
  }));
}

// ---------------------------------------------------------------------------
// Auth session / JWT (synthetic; signature never verified client-side)
// ---------------------------------------------------------------------------
const QA_JWT_SECRET = 'v29-qa-local-only-not-a-credential';
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function signJwt(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', QA_JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}
function makeUser(role, nowMs) {
  if (role === 'guest') return null;
  const u = QA_USERS[role];
  const at = new Date(nowMs || Date.now()).toISOString();
  return {
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
    email_confirmed_at: at, phone: '', confirmed_at: at, last_sign_in_at: at,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { display_name: u.displayName, first_name: u.firstName, last_name: u.lastName, username: u.username },
    identities: [{
      id: `qa-identity-${u.id}`, user_id: u.id, identity_data: { email: u.email, sub: u.id },
      provider: 'email', last_sign_in_at: at, created_at: at, updated_at: at,
    }],
    created_at: at, updated_at: at,
  };
}
function makeSession(role, nowMs) {
  const user = makeUser(role, nowMs);
  if (!user) return null;
  const now = Math.floor((nowMs || Date.now()) / 1000);
  const expires_in = 7 * 24 * 3600;
  return {
    access_token: signJwt({
      sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated',
      iss: `https://${SUPABASE_PROJECT_REF}.supabase.co/auth/v1`, iat: now, exp: now + expires_in,
      app_metadata: user.app_metadata, user_metadata: user.user_metadata,
      session_id: 'qa-session-local-only',
    }),
    token_type: 'bearer', expires_in, expires_at: now + expires_in,
    refresh_token: `qa-refresh-${role}-local-only`, user,
  };
}
function buildAuthStorageSeed(role) {
  const session = makeSession(role);
  if (!session) throw new Error(`buildAuthStorageSeed: no session for role '${role}'`);
  return { key: AUTH_STORAGE_KEY, value: JSON.stringify(session) };
}

// ---------------------------------------------------------------------------
// PNG placeholder generator (deterministic cover art)
// ---------------------------------------------------------------------------
function coverPng(key) {
  const seed = crypto.createHash('sha256').update(String(key)).digest();
  const palette = [[37, 99, 235], [5, 150, 105], [217, 119, 6], [124, 58, 237], [190, 24, 93]];
  const [r, g, b] = palette[seed[0] % palette.length];
  const w = 640, h = 360;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (1 + w * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < w; x += 1) {
      const band = Math.floor((y / h) * 3);
      const shade = [1, 0.8, 0.6][band];
      const off = rowStart + 1 + x * 3;
      raw[off] = Math.round(r * shade); raw[off + 1] = Math.round(g * shade); raw[off + 2] = Math.round(b * shade);
    }
  }
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4);
  ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12);
  ihdr[16] = 8; ihdr[17] = 2; ihdr[18] = 0; ihdr[19] = 0; ihdr[20] = 0;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };
  const ihdrData = ihdr.subarray(4);
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const iend = chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([sig, chunk('IHDR', ihdrData), chunk('IDAT', idat), iend]);
}
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let crc = -1;
  for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

// ---------------------------------------------------------------------------
// RLS simulation + PostgREST request handling
// ---------------------------------------------------------------------------
const PROFILE_ID_TABLES = new Set(['enrollments', 'course_progress', 'lesson_progress', 'course_bookmarks',
  'lesson_bookmarks', 'lesson_highlights', 'learning_notes', 'search_history', 'study_plans', 'study_sessions',
  'quiz_attempts', 'practice_attempts', 'quiz_receipts', 'final_attempts', 'mini_project_progress',
  'notification_reads', 'user_settings', 'user_privacy_preferences', 'content_reports']);
const USER_ID_TABLES = new Set(['privacy_requests', 'support_requests', 'user_legal_acceptances', 'course_likes']);
const ADMIN_ONLY_TABLES = new Set(['audit_logs', 'audit_events', 'instructor_invitations', 'publication_receipts', 'media_assets']);
const READ_RPC_ADMIN = new Set(['admin_list_users', 'admin_user_detail', 'admin_list_instructors', 'api_studio_students', 'api_list_course_revision_reviews']);
const READ_RPC_STUDIO = new Set(['instructor_course_stats', 'api_studio_quiz_detail', 'is_course_instructor']);
const FUNCTIONAL_RPC = new Set(['api_quiz_detail', 'api_quiz_start', 'api_quiz_submit', 'api_quiz_receipt_by_client',
  'api_practice_start', 'api_practice_submit', 'api_final_intro', 'api_final_start', 'api_final_submit',
  'api_final_result', 'api_final_detail', 'api_final_receipt_by_client', 'api_course_completion']);
void FUNCTIONAL_RPC; // documented allowlist; enforcement is the per-fn switch below

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'content-range,x-total-count',
};
function jsonHeaders(extra) {
  return { 'content-type': 'application/json; charset=utf-8', ...CORS, ...(extra || {}) };
}
function json(status, value, extraHeaders) {
  return { status, headers: jsonHeaders(extraHeaders), body: JSON.stringify(value) };
}
function postgrestError(status, code, message, details) {
  return json(status, { code, message, details: details || null, hint: null });
}

function parseQueryFilters(searchParams) {
  const filters = [];
  for (const [key, raw] of searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(key) || key === 'apikey') continue;
    const m = /^(eq|neq|gt|gte|lt|lte|is|in)\.(.*)$/s.exec(raw);
    if (m) filters.push({ column: key, op: m[1], value: m[2] });
  }
  return filters;
}
function matchFilter(value, f) {
  const str = value === null || value === undefined ? null : String(value);
  switch (f.op) {
    case 'eq': return str === f.value;
    case 'neq': return str !== f.value;
    case 'gt': return str !== null && str > f.value;
    case 'gte': return str !== null && str >= f.value;
    case 'lt': return str !== null && str < f.value;
    case 'lte': return str !== null && str <= f.value;
    case 'is': return f.value === 'null' ? value === null || value === undefined : value === f.value;
    case 'in': {
      const items = f.value.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
      return items.includes(str);
    }
    default: return true;
  }
}
function applyOrder(rows, orderParam) {
  if (!orderParam) return rows;
  const parts = String(orderParam).split('.');
  const col = parts[0];
  const desc = parts.includes('desc');
  const sorted = [...rows].sort((a, b) => {
    const av = a[col], bv = b[col];
    if (av === bv) return 0;
    if (av === null || av === undefined) return 1;
    if (bv === null || bv === undefined) return -1;
    return String(av) < String(bv) ? -1 : 1;
  });
  return desc ? sorted.reverse() : sorted;
}
function rangeFromHeaders(headers) {
  const range = headers && (headers.range || headers.Range);
  const simple = /^(\d+)-(\d+)$/.exec(String(range || ''));
  if (simple) return { from: Number(simple[1]), to: Number(simple[2]) };
  return null;
}

function createFixtureRouter(options = {}) {
  const data = buildDatasets();
  const state = {
    role: ROLES.includes(options.role) ? options.role : 'student',
    stats: { blocked: 0, served: 0, passthrough: 0, byEndpoint: {} },
    log: { blocked: [], served: [] },
  };
  const LOG_LIMIT = 500;
  const pushLog = (kind, entry) => {
    state.log[kind].push(entry);
    if (state.log[kind].length > LOG_LIMIT) state.log[kind].shift();
  };
  const endpoint = (label) => { state.stats.byEndpoint[label] = (state.stats.byEndpoint[label] || 0) + 1; };
  const uid = () => (state.role === 'guest' ? null : QA_USERS[state.role].id);
  const isAuthed = () => state.role !== 'guest';

  function serve(label, body) {
    state.stats.served += 1; endpoint(label);
    pushLog('served', { label, at: new Date().toISOString() });
    return body;
  }
  function block(url, reason) {
    state.stats.blocked += 1; endpoint('BLOCKED');
    let host = '';
    try { host = new URL(url).hostname; } catch { host = 'unparseable'; }
    pushLog('blocked', { host, url: String(url).slice(0, 200), reason, at: new Date().toISOString() });
    return { status: 0, blocked: true, reason };
  }

  function scopeTable(name, rows) {
    let out = rows;
    if (ADMIN_ONLY_TABLES.has(name)) {
      if (state.role !== 'admin') return { denied: true };
      return { rows: out };
    }
    if (PROFILE_ID_TABLES.has(name) || USER_ID_TABLES.has(name)) {
      if (!isAuthed()) return { rows: [] };
      const col = PROFILE_ID_TABLES.has(name) ? 'profile_id' : 'user_id';
      out = out.filter((r) => r[col] === uid());
      return { rows: out };
    }
    if (name === 'notifications') {
      if (!isAuthed()) return { rows: [] };
      out = out.filter((r) => r.audience === 'all' || r.user_id === uid());
      return { rows: out };
    }
    if (name === 'courses' || name === 'v_course_catalog') {
      out = out.filter((r) => (name === 'v_course_catalog' ? r.published === true
        : r.published === true || state.role === 'admin' || state.role === 'instructor'));
      return { rows: out };
    }
    if (name === 'support_requests') {
      if (!isAuthed()) return { rows: [] };
      return { rows: state.role === 'admin' ? rows : rows.filter((r) => r.user_id === uid()) };
    }
    if (name === 'announcements') {
      if (!isAuthed()) return { rows: rows.filter((r) => r.audience === 'all' && r.published) };
      const allowed = state.role === 'admin' ? ['all', 'students', 'admins'] : ['all', 'students'];
      return { rows: rows.filter((r) => allowed.includes(r.audience) && r.published) };
    }
    return { rows: out };
  }

  function handleTable(name, method, url, headers) {
    if (method !== 'GET' && method !== 'HEAD') {
      return serve(`rest:${name}:write-block`, postgrestError(403, '42501',
        `V29 QA fixture: writes to '${name}' are disabled; nothing reaches the hosted project.`));
    }
    const scoped = scopeTable(name, data[name] || []);
    if (scoped.denied) {
      return serve(`rest:${name}:denied`, postgrestError(403, '42501', 'permission denied'));
    }
    let rows = scoped.rows;
    const u = new URL(url);
    for (const f of parseQueryFilters(u.searchParams)) {
      rows = rows.filter((r) => matchFilter(r[f.column], f));
    }
    rows = applyOrder(rows, u.searchParams.get('order'));
    const limit = Number(u.searchParams.get('limit'));
    const offset = Number(u.searchParams.get('offset')) || 0;
    const range = rangeFromHeaders(headers);
    const from = range ? range.from : offset;
    const total = rows.length;
    if (Number.isFinite(limit) && limit > 0) rows = rows.slice(from, from + limit);
    else if (range) rows = rows.slice(range.from, range.to + 1);
    else if (from > 0) rows = rows.slice(from);

    const accept = String((headers && headers.accept) || '');
    const wantsObject = accept.includes('application/vnd.pgrst.object+json');
    if (wantsObject) {
      if (rows.length === 0) {
        return serve(`rest:${name}:single-empty`, postgrestError(406, 'PGRST116',
          'JSON object requested, multiple (or no) rows returned', 'The result contains 0 rows'));
      }
      if (rows.length > 1) {
        return serve(`rest:${name}:single-multi`, postgrestError(406, 'PGRST116',
          'JSON object requested, multiple (or no) rows returned', `Results contain ${rows.length} rows`));
      }
      return serve(`rest:${name}:single`, json(200, rows[0]));
    }
    const prefer = String((headers && headers.prefer) || '');
    const extra = {};
    if (/count=(exact|planned|estimated)/.test(prefer)) extra['content-range'] = total === 0 ? '*/0' : `0-${Math.max(0, rows.length - 1)}/${total}`;
    return serve(`rest:${name}`, json(200, rows, extra));
  }

  function finalResultShape(attemptId) {
    const f = data.course_finals[0];
    return {
      attemptId, finalId: f.id, courseId: f.course_id, title: f.title,
      score: 86, maxScore: 100, percent: 86, passPercent: f.pass_percent, passed: true,
      completedAt: iso(-25),
      review: data.final_questions.map((q) => ({
        questionId: q.id, isCorrect: true, pointsAwarded: q.points, points: q.points, explanation: q.explanation,
      })),
    };
  }

  function handleRpc(fn, args) {
    if (!isAuthed()) return serve(`rpc:${fn}:guest`, postgrestError(401, '28000', 'AUTH_REQUIRED'));
    if (READ_RPC_ADMIN.has(fn) && state.role !== 'admin') {
      return serve(`rpc:${fn}:denied`, postgrestError(403, '42501', 'permission denied'));
    }
    if (READ_RPC_STUDIO.has(fn) && !(state.role === 'admin' || state.role === 'instructor')) {
      return serve(`rpc:${fn}:denied`, postgrestError(403, '42501', 'permission denied'));
    }
    const a = args && typeof args === 'object' ? args : {};
    switch (fn) {
      case 'api_quiz_detail': {
        const quiz = data.quizzes.find((q) => q.id === String(a.p_quiz || ''));
        if (!quiz) return serve('rpc:api_quiz_detail:missing', json(200, null));
        return serve('rpc:api_quiz_detail', json(200, {
          id: quiz.id, lessonId: quiz.lesson_id, courseId: quiz.course_id, title: quiz.title,
          description: quiz.description, quizVersion: quiz.quiz_version, questionCount: quiz.question_count,
          timeLimitSeconds: quiz.time_limit_seconds, passPercent: quiz.pass_percent, xpReward: quiz.xp_reward,
          position: quiz.position, questions: data.sharedQuizQuestions.filter((q) => q.quizId === quiz.id),
        }));
      }
      case 'api_list_course_revision_reviews': return serve('rpc:api_list_course_revision_reviews', json(200, []));
      case 'api_quiz_start': {
        const quiz = data.quizzes.find((q) => q.id === String(a.p_quiz || ''));
        if (!quiz) return serve('rpc:api_quiz_start:missing', postgrestError(404, 'P0002', 'QUIZ_NOT_FOUND'));
        return serve('rpc:api_quiz_start', json(200, {
          id: `qa-attempt-${quiz.id}`, quizId: quiz.id, quizVersion: quiz.quiz_version,
          clientAttemptId: String(a.p_client_attempt || 'qa-client'), status: 'in_progress', startedAt: iso(0),
        }));
      }
      case 'api_quiz_submit': {
        return serve('rpc:api_quiz_submit', json(200, {
          attemptId: String(a.p_attempt || 'qa-attempt-quiz'), lessonId: SYNTHETIC_IDS.lessonQuizId,
          passed: true, score: 50, maxScore: 50, percent: 100, passPercent: 70,
          completedAt: iso(1),
          review: data.questions.filter((q) => q.quiz_id === SYNTHETIC_IDS.quizId).map((q) => ({
            questionId: q.id, isCorrect: true, pointsAwarded: q.points, points: q.points, explanation: q.explanation,
          })),
        }));
      }
      case 'api_quiz_receipt_by_client': {
        const attempt = data.quiz_attempts.find((r) => r.client_attempt_id === String(a.p_client_attempt || '') && r.profile_id === uid() && r.status === 'completed');
        const receipt = attempt ? {
          attemptId: attempt.id, clientAttemptId: attempt.client_attempt_id, quizId: attempt.quiz_id, quizVersion: attempt.quiz_version,
          result: { attemptId: attempt.id, quizId: attempt.quiz_id, lessonId: attempt.lesson_id, score: attempt.score,
            maxScore: attempt.max_score, percent: attempt.percent, passPercent: 70, passed: attempt.passed,
            completedAt: attempt.completed_at, review: [] },
        } : null;
        return serve('rpc:api_quiz_receipt_by_client', json(200, receipt));
      }
      case 'api_practice_start': {
        const quiz = data.quizzes.find((q) => q.id === String(a.p_quiz || ''));
        if (!quiz) return serve('rpc:api_practice_start:missing', postgrestError(404, 'P0002', 'QUIZ_NOT_FOUND'));
        return serve('rpc:api_practice_start', json(200, {
          attemptId: `qa-practice-${quiz.id}`, questions: data.sharedQuizQuestions.filter((q) => q.quizId === quiz.id),
        }));
      }
      case 'api_practice_submit':
        return serve('rpc:api_practice_submit', json(200, {
          attemptId: String(a.p_attempt || 'qa-practice'), status: 'completed',
          score: 40, maxScore: 50, percent: 80,
          review: data.questions.filter((q) => q.quiz_id === SYNTHETIC_IDS.quizId).map((q) => ({
            questionId: q.id, isCorrect: true, pointsAwarded: q.points, points: q.points, explanation: q.explanation,
          })),
        }));
      case 'api_final_intro': {
        const f = data.course_finals.find((x) => x.course_id === String(a.p_course || ''));
        if (!f) return serve('rpc:api_final_intro:missing', postgrestError(404, 'P0002', 'FINAL_NOT_FOUND'));
        return serve('rpc:api_final_intro', json(200, {
          id: f.id, title: f.title, description: f.description, version: f.version,
          passPercent: f.pass_percent, timeLimitSeconds: f.time_limit_seconds,
          questionCount: data.final_questions.filter((q) => q.final_id === f.id).length,
          lastAttempt: { percent: 86, passed: true, completedAt: iso(-25) },
        }));
      }
      case 'api_final_start': {
        const f = data.course_finals.find((x) => x.course_id === String(a.p_course || ''));
        if (!f) return serve('rpc:api_final_start:missing', postgrestError(404, 'P0002', 'FINAL_NOT_FOUND'));
        return serve('rpc:api_final_start', json(200, {
          attemptId: 'qa-final-attempt-live', finalId: f.id,
          questions: data.final_questions.map((q) => ({
            id: q.id, quizId: f.id, type: q.type, prompt: q.prompt, payload: q.payload_json,
            points: q.points, position: q.position,
            options: data.final_answer_options.filter((o) => o.question_id === q.id).map((o) => ({
              id: o.id, questionId: o.question_id, label: o.label, position: o.position,
            })),
          })),
        }));
      }
      case 'api_final_submit':
      case 'api_final_result':
        return serve(`rpc:${fn}`, json(200, finalResultShape(String(a.p_attempt || 'qa-fattempt-1'))));
      case 'api_final_detail': {
        const f = data.course_finals.find((x) => x.course_id === String(a.p_course || ''));
        if (!f) return serve('rpc:api_final_detail:missing', postgrestError(404, 'P0002', 'FINAL_NOT_FOUND'));
        return serve('rpc:api_final_detail', json(200, {
          id: f.id, title: f.title, description: f.description, version: f.version,
          passPercent: f.pass_percent, timeLimitSeconds: f.time_limit_seconds,
          questionCount: data.final_questions.filter((q) => q.final_id === f.id).length,
          questions: data.final_questions.map((q) => ({
            id: q.id, quizId: f.id, type: q.type, prompt: q.prompt, payload: q.payload_json,
            points: q.points, position: q.position, options: data.final_answer_options.filter((o) => o.question_id === q.id).map((o) => ({
              id: o.id, questionId: o.question_id, label: o.label, position: o.position,
            })),
          })),
        }));
      }
      case 'api_final_receipt_by_client': {
        if (String(a.p_client_attempt || '') === 'qa-final-client-1') {
          return serve('rpc:api_final_receipt_by_client', json(200, {
            attemptId: 'qa-fattempt-1', finalId: SYNTHETIC_IDS.finalId, version: 1,
            result: finalResultShape('qa-fattempt-1'),
          }));
        }
        return serve('rpc:api_final_receipt_by_client', json(200, null));
      }
      case 'api_course_completion': {
        const cid = String(a.p_course || '');
        const prog = data.course_progress.find((p) => p.course_id === cid) || null;
        const course = data.courses.find((c) => c.id === cid) || null;
        return serve('rpc:api_course_completion', json(200, {
          completed: false, lessons: prog ? prog.total_lessons : 0,
          completedLessons: prog ? prog.completed_lessons : 0,
          quizzes: course && course.id === 'qa-course-1' ? 1 : 0, passedQuizzes: 0,
          minQuizPercent: 70, requiresProjects: Boolean(course && course.requires_projects),
          projectsRequired: course && course.requires_projects ? 1 : 0,
          projectsCompleted: course && course.requires_projects ? 0 : 0,
          requiresFinal: Boolean(course && course.requires_final), finalPassed: false,
        }));
      }
      case 'admin_list_users': {
        let rows = data.profiles.map((p) => ({
          id: p.id, email: (data.users.find((u) => u.id === p.id) || {}).email || null,
          display_name: p.display_name, first_name: p.first_name, last_name: p.last_name,
          role: p.role, account_status: p.account_status, created_at: p.created_at,
          enrollment_count: data.enrollments.filter((e) => e.profile_id === p.id).length,
        }));
        if (a.p_role) rows = rows.filter((r) => r.role === a.p_role);
        if (a.p_status) rows = rows.filter((r) => r.account_status === a.p_status);
        if (a.p_search) {
          const q = String(a.p_search).toLowerCase();
          rows = rows.filter((r) => [r.email, r.display_name].some((v) => v && v.toLowerCase().includes(q)));
        }
        const limit = Number(a.p_limit) || 50;
        const offset = Number(a.p_offset) || 0;
        return serve('rpc:admin_list_users', json(200, rows.slice(offset, offset + limit)));
      }
      case 'admin_user_detail': {
        const p = data.profiles.find((x) => x.id === String(a.p_profile_id || ''));
        if (!p) return serve('rpc:admin_user_detail:missing', postgrestError(404, 'P0002', 'not found'));
        return serve('rpc:admin_user_detail', json(200, {
          profile: p,
          email: (data.users.find((u) => u.id === p.id) || {}).email || null,
          last_sign_in_at: iso(-3),
          enrollments: data.enrollments.filter((e) => e.profile_id === p.id).length,
          completed_lessons: data.lesson_progress.filter((l) => l.profile_id === p.id && l.status === 'completed').length,
          quiz_attempts: data.quiz_attempts.filter((r) => r.profile_id === p.id).length,
          final_attempts: data.final_attempts.filter((r) => r.profile_id === p.id).length,
          owned_courses: data.courses.filter((c) => c.owner_id === p.id).length,
          assigned_courses: p.role === 'instructor' ? 2 : 0,
        }));
      }
      case 'admin_list_instructors':
        return serve('rpc:admin_list_instructors', json(200, data.profiles
          .filter((p) => p.role === 'instructor')
          .map((p) => ({
            id: p.id, email: (data.users.find((u) => u.id === p.id) || {}).email || null,
            display_name: p.display_name, first_name: p.first_name, last_name: p.last_name,
            instructor_title: p.instructor_title, expertise: p.expertise, bio: p.bio,
            role: p.role, account_status: p.account_status,
            course_count: data.courses.filter((c) => c.owner_id === p.id && c.published).length,
          }))));
      case 'api_studio_students':
        return serve('rpc:api_studio_students', json(200, data.profiles
          .filter((p) => p.role === 'user')
          .map((p) => ({
            id: p.id, name: p.display_name,
            email: (data.users.find((u) => u.id === p.id) || {}).email || null,
            enrolled: data.enrollments.filter((e) => e.profile_id === p.id).length,
            completedLessons: data.lesson_progress.filter((l) => l.profile_id === p.id && l.status === 'completed').length,
            lastActivityAt: iso(-15),
          }))));
      case 'instructor_course_stats': {
        const cid = String(a.p_course_id || '');
        const enrolled = data.enrollments.filter((e) => e.course_id === cid).length;
        return serve('rpc:instructor_course_stats', json(200, {
          enrollments: enrolled + 12, completedEnrollments: 1,
          avgProgressPercent: 42, quizAttempts: 3,
          lessonCount: data.lessons.filter((l) => l.module_id.startsWith(cid)).length,
        }));
      }
      case 'is_course_instructor': return serve('rpc:is_course_instructor', json(200, true));
      case 'api_studio_quiz_detail': {
        const qid = String(a.p_quiz_id || '');
        const quiz = data.quizzes.find((q) => q.id === qid);
        if (!quiz) return serve('rpc:api_studio_quiz_detail:missing', json(200, { questions: [] }));
        return serve('rpc:api_studio_quiz_detail', json(200, {
          questions: data.questions.filter((q) => q.quiz_id === qid).map((q) => ({
            id: q.id, type: q.type, prompt: q.prompt, points: q.points, position: q.position,
            payload: q.payload_json, explanation: q.explanation || '',
            options: data.answerOptions.filter((o) => o.question_id === q.id).map((o) => ({
              id: o.id, label: o.label, isCorrect: o.is_correct, matchKey: o.match_key, position: o.position,
            })),
          })),
        }));
      }
      default:
        return serve(`rpc:${fn}:write-block`, postgrestError(403, '42501',
          `V29 QA fixture: RPC '${fn}' (write or unmapped) is disabled; nothing reaches the hosted project.`));
    }
  }

  function handleAuth(pathname, search, method, body) {
    const grant = /^\/token$/.test(pathname) ? new URLSearchParams(search).get('grant_type') : null;
    if (method === 'POST' && grant === 'password') {
      if (!isAuthed()) return serve('auth:token:guest', postgrestError(400, '400', 'Guest role has no synthetic account'));
      const session = makeSession(state.role);
      return serve('auth:token:password', json(200, session));
    }
    if (method === 'POST' && grant === 'refresh_token') {
      if (!isAuthed()) return serve('auth:token:refresh-guest', postgrestError(400, '400', 'Guest role has no synthetic account'));
      return serve('auth:token:refresh', json(200, makeSession(state.role)));
    }
    if (method === 'GET' && /^\/user$/.test(pathname)) {
      if (!isAuthed()) return serve('auth:user:guest', postgrestError(401, '401', 'no session'));
      return serve('auth:user', json(200, makeUser(state.role)));
    }
    if (method === 'POST' && /^\/logout$/.test(pathname)) {
      return serve('auth:logout', { status: 204, headers: { ...CORS }, body: '' });
    }
    if (method === 'GET' && /^\/settings$/.test(pathname)) {
      return serve('auth:settings', json(200, {
        external: { email: true }, disable_signup: false, mailer_autoconfirm: false,
        sms_provider: 'none', anonymous_users_disabled: true, [QA_MARKER]: true,
      }));
    }
    if (method === 'GET' && /^\/health$/.test(pathname)) return serve('auth:health', json(200, { version: 'qa-v29-local' }));
    return null; // unknown auth path -> blocked by caller
  }

  function handleRequest(input) {
    const method = String(input.method || 'GET').toUpperCase();
    const url = String(input.url || '');
    const headers = input.headers || {};
    let parsed;
    try { parsed = new URL(url); } catch { return block(url, 'unparseable-url'); }
    const host = parsed.hostname;
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|::1|v29-qa\.local)$/.test(host);
    const isSupabaseHost = /(^|\.)supabase\.co$/.test(host) || host === SUPABASE_PROJECT_REF || host.includes(SUPABASE_PROJECT_REF);
    if (!isLocal && !isSupabaseHost) return block(url, `unknown-external-host:${host}`);
    if (!isSupabaseHost) {
      state.stats.passthrough += 1;
      return null; // local app/dev-server traffic continues to the real local origin
    }
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    // CORS preflight for the synthetic Supabase origin
    if (method === 'OPTIONS') {
      const h = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'access-control-allow-headers': headers['access-control-request-headers'] || '*',
        'access-control-max-age': '86400',
      };
      return { status: 204, headers: h, body: '' };
    }
    // Auth API
    if (path.startsWith('/auth/v1')) {
      let body = input.body;
      if (typeof body === 'string' && body) { try { body = JSON.parse(body); } catch { body = {}; } }
      const handled = handleAuth(path.slice('/auth/v1'.length), parsed.search, method, body);
      if (handled) return handled;
      return block(url, `unknown-auth-path:${path}`);
    }
    // Storage (covers + avatars as generated PNGs)
    if (path.startsWith('/storage/v1/object/public/')) {
      const key = path.slice('/storage/v1/object/public/'.length);
      if (/^course-covers\/|^avatars\//.test(key)) {
        state.stats.served += 1; endpoint(`storage:${key.split('/')[0]}`);
        pushLog('served', { label: `storage:${key}`, at: new Date().toISOString() });
        return { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', ...CORS }, body: coverPng(key) };
      }
      return block(url, `unknown-storage-key:${key}`);
    }
    // REST
    if (path.startsWith('/rest/v1')) {
      let body = input.body;
      if (typeof body === 'string' && body) { try { body = JSON.parse(body); } catch { body = {}; } }
      const rest = path.slice('/rest/v1'.length).replace(/^\//, '');
      if (rest.startsWith('rpc/')) return handleRpc(rest.slice(4), method === 'POST' ? body : {});
      const name = rest.split('?')[0];
      if (!Array.isArray(data[name])) return block(url, `unknown-rest-relation:${name}`);
      return handleTable(name, method, url, headers);
    }
    // Edge Functions + everything else on the hosted host: hard block
    return block(url, `no-fixture-handler:${method} ${path}`);
  }

  return {
    role: state.role,
    setRole(role) { if (ROLES.includes(role)) state.role = role; return state.role; },
    get role_() { return state.role; },
    handleRequest,
    stats: state.stats,
    log: state.log,
    datasets: data,
  };
}

// ---------------------------------------------------------------------------
// Browser isolation shim (WebSocket / EventSource / sendBeacon escape channels)
// ---------------------------------------------------------------------------
function browserIsolationShimSource() {
  return `(function () {
  if (window.__v29QaIsolationShim) return;
  window.__v29QaIsolationShim = true;
  var LOCAL = /^(localhost|127\\.0\\.0\\.1|\\[::1\\]|::1|v29-qa\\.local)$/;
  function isLocal(u) {
    try { return LOCAL.test(new URL(String(u), location.href).hostname); }
    catch (e) { return false; }
  }
  function refuse(kind, u) {
    throw new Error('[V29-QA] ' + kind + ' blocked to non-local host: ' + String(u).slice(0, 120));
  }
  var NativeWS = window.WebSocket;
  function QaWebSocket(url, protocols) {
    if (!isLocal(url)) refuse('WebSocket', url);
    return new NativeWS(url, protocols);
  }
  QaWebSocket.prototype = NativeWS.prototype;
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) {
    if (k in NativeWS) QaWebSocket[k] = NativeWS[k];
  });
  window.WebSocket = QaWebSocket;
  var NativeES = window.EventSource;
  function QaEventSource(url, cfg) {
    if (!isLocal(url)) refuse('EventSource', url);
    return new NativeES(url, cfg);
  }
  QaEventSource.prototype = NativeES.prototype;
  ['CONNECTING', 'OPEN', 'CLOSED'].forEach(function (k) {
    if (k in NativeES) QaEventSource[k] = NativeES[k];
  });
  window.EventSource = QaEventSource;
  var nativeBeacon = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = function (url) {
    if (!isLocal(url)) return false;
    return nativeBeacon ? nativeBeacon.apply(null, arguments) : false;
  };
  // XHR stays OPEN by default: fetch/XHR to fixture-served Supabase URLs must succeed.
  // The route layer aborts anything it does not serve. We only RECORD targets so a run
  // can prove every XHR destination was local-or-fixture.
  window.__v29QaXhrTargets = [];
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { window.__v29QaXhrTargets.push(String(url).slice(0, 300)); } catch (e) { /* ignore */ }
    return nativeOpen.apply(this, arguments);
  };
})();`;
}

// ---------------------------------------------------------------------------
// Playwright wiring
// ---------------------------------------------------------------------------
async function installV29FixtureLayer(page, router) {
  await page.route('**/*', async (route) => {
    const req = route.request();
    let body = null;
    try {
      const post = req.postDataBuffer();
      body = post ? post.toString('utf8') : null;
    } catch { body = null; }
    let decision = null;
    try {
      decision = router.handleRequest({ method: req.method(), url: req.url(), headers: req.headers(), body });
    } catch (e) {
      decision = { status: 500, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v29_fixture_error: String(e && e.message || e) }) };
    }
    if (decision === null) { await route.fallback().catch(() => {}); return; }
    if (decision.blocked) { await route.abort('failed').catch(() => {}); return; }
    await route.fulfill({ status: decision.status, headers: decision.headers, body: decision.body }).catch(() => {});
  });
  return async function uninstall() {
    await page.unroute('**/*').catch(() => {});
  };
}

module.exports = {
  SUPABASE_PROJECT_REF, AUTH_STORAGE_KEY, ROLES, QA_USERS, SYNTHETIC_IDS,
  createFixtureRouter, buildAuthStorageSeed, makeSession, makeUser,
  browserIsolationShimSource, installV29FixtureLayer, coverPng,
};
