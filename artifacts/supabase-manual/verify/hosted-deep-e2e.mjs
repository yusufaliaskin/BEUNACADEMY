const URL = 'https://uyallpcykygkdcezpgym.supabase.co';
const KEY = process.env.BEUN_PUBLISHABLE;
const S = Date.now();
const log = (...a) => console.log(...a);

async function login(email, password) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const b = await r.json().catch(() => ({}));
  return { token: b.access_token, userId: b.user?.id, status: r.status };
}
const H = (t) => ({ apikey: KEY, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });
async function rest(t, path, init = {}) {
  const r = await fetch(`${URL}/rest/v1/${path}`, { ...init, headers: { ...H(t), ...(init.headers || {}) } });
  const x = await r.text();
  let b = null;
  try { b = x ? JSON.parse(x) : null; } catch { b = x.slice(0, 200); }
  return { status: r.status, body: b };
}
const rpc = (t, fn, args) => rest(t, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
const ins = (t, table, rows) => rest(t, table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(rows) });

const admin = await login('admin@admin.com', '123456');
const stu = await login('test@test.com', '123456');
log(`logins=${admin.status}/${stu.status}`);
if (!admin.token || !stu.token) process.exit(1);

const cat = `cat-d${S}`, course = `course-d${S}`, mod = `mod-d${S}`, les = `lesson-d${S}`, blk = `blk-d${S}`;
const quiz = `quiz-d${S}`, final = `final-d${S}`, proj = `proj-d${S}`, path = `path-d${S}`;

log('cat', (await ins(admin.token, 'categories', [{ id: cat, slug: `d${S}`, name: 'Deep' }])).status);
log('course', (await ins(admin.token, 'courses', [{ id: course, slug: `d${S}`, category_id: cat, title: 'Deep Kurs', description: 'Hosted derin dogrulama kursu (gecici).', difficulty: 'beginner', language: 'tr', estimated_minutes: 20, published: false }])).status);
log('module', (await ins(admin.token, 'course_modules', [{ id: mod, course_id: course, name: 'M1', position: 1 }])).status);
log('lesson', (await ins(admin.token, 'lessons', [{ id: les, module_id: mod, title: 'D1', type: 'reading', estimated_minutes: 5, position: 1, preview: true }])).status);
log('block', (await ins(admin.token, 'lesson_blocks', [{ id: blk, lesson_id: les, type: 'markdown', position: 1, payload_json: { text: 'Icerik' } }])).status);
log('quizRow', (await ins(admin.token, 'quizzes', [{ id: quiz, lesson_id: les, course_id: course, title: 'Deep Quiz', quiz_version: 1, question_count: 0, time_limit_seconds: 600, pass_percent: 70, position: 1 }])).status);

const saveQ = await rpc(admin.token, 'api_save_quiz_questions', {
  p_quiz: quiz,
  p_questions: [
    { type: 'single', prompt: '2+2?', points: 10, payload: {}, explanation: '4', options: [{ label: '4', isCorrect: true, matchKey: null, position: 1 }, { label: '5', isCorrect: false, matchKey: null, position: 2 }] },
    { type: 'boolean', prompt: 'Gokyuzu mavidir', points: 10, payload: {}, explanation: 'Dogru', options: [{ label: 'Dogru', isCorrect: true, matchKey: null, position: 1 }, { label: 'Yanlis', isCorrect: false, matchKey: null, position: 2 }] },
  ],
});
log('saveQuizQuestions', saveQ.status, JSON.stringify(saveQ.body).slice(0, 80));
const pub = await rpc(admin.token, 'api_publish_course', { p_course: course });
log('publish', pub.status, JSON.stringify(pub.body).slice(0, 80));
log('enroll', (await rpc(stu.token, 'enroll_course_self', { p_course: course })).status);

const detail = await rpc(stu.token, 'api_quiz_detail', { p_quiz: quiz });
const qs = detail.body?.questions ?? [];
const qSingle = qs.find((q) => q.type === 'single');
const qBool = qs.find((q) => q.type === 'boolean');
const wrongSingle = qSingle?.options?.find((o) => o.label === '5')?.id;
const wrongBool = qBool?.options?.find((o) => o.label === 'Yanlis')?.id;
const correctSingle = qSingle?.options?.find((o) => o.label === '4')?.id;
const correctBool = qBool?.options?.find((o) => o.label === 'Dogru')?.id;
log('quizDetail', detail.status, 'questions', qs.length, 'ids', Boolean(qSingle?.id), Boolean(qBool?.id));

const start1 = await rpc(stu.token, 'api_quiz_start', { p_quiz: quiz, p_client_attempt: `dq1-${S}` });
const a1 = start1.body?.id;
const sub1 = await rpc(stu.token, 'api_quiz_submit', { p_attempt: a1, p_answers: { [qSingle?.id]: { optionId: wrongSingle }, [qBool?.id]: { optionId: wrongBool } } });
log('quizWrongSubmit', sub1.status, 'percent', sub1.body?.percent, 'passed', sub1.body?.passed, 'attempt', Boolean(sub1.body?.attemptId));
const again = await rpc(stu.token, 'api_quiz_submit', { p_attempt: a1, p_answers: {} });
log('duplicateSubmitSame', again.status, 'sameAttempt', again.body?.attemptId === sub1.body?.attemptId, 'percent', again.body?.percent);
const hist = await rest(stu.token, `quiz_attempts?select=id&quiz_id=eq.${quiz}`);
log('gradedRows', Array.isArray(hist.body) ? hist.body.length : 'n/a');

const prStart = await rpc(stu.token, 'api_practice_start', { p_quiz: quiz, p_source_attempt: sub1.body?.attemptId, p_client_attempt: `dp1-${S}` });
log('practiceStart', prStart.status, 'questions', prStart.body?.questions?.length);
const prSub = await rpc(stu.token, 'api_practice_submit', { p_attempt: prStart.body?.attemptId, p_answers: { [qSingle?.id]: { optionId: correctSingle }, [qBool?.id]: { optionId: correctBool } } });
log('practiceSubmit', prSub.status, 'percent', prSub.body?.percent, JSON.stringify(prSub.body).slice(0,180));
const hist2 = await rest(stu.token, `quiz_attempts?select=id&quiz_id=eq.${quiz}`);
log('gradedRowsAfterPractice', Array.isArray(hist2.body) ? hist2.body.length : 'n/a');

const start2 = await rpc(stu.token, 'api_quiz_start', { p_quiz: quiz, p_client_attempt: `dq2-${S}` });
const sub2 = await rpc(stu.token, 'api_quiz_submit', { p_attempt: start2.body?.id, p_answers: { [qSingle?.id]: { optionId: correctSingle }, [qBool?.id]: { optionId: correctBool } } });
log('quizCorrectSubmit', sub2.status, 'percent', sub2.body?.percent, 'passed', sub2.body?.passed);

log('finalRow', (await ins(admin.token, 'course_finals', [{ id: final, course_id: course, title: 'Deep Final', description: 'Final', version: 1, pass_percent: 70, time_limit_seconds: 600, published: true }])).status);
const fq = `fq-${S}-1`;
log('finalQ', (await ins(admin.token, 'final_questions', [{ id: fq, final_id: final, type: 'single', prompt: '3+3?', payload_json: {}, explanation: '6', points: 10, position: 1 }])).status);
log('finalOpts', (await ins(admin.token, 'final_answer_options', [{ id: `fo-${S}-1`, question_id: fq, label: '6', is_correct: true, position: 1 }, { id: `fo-${S}-2`, question_id: fq, label: '7', is_correct: false, position: 2 }])).status);
const fIntro = await rpc(stu.token, 'api_final_intro', { p_course: course });
log('finalIntro', fIntro.status, 'questions', fIntro.body?.questionCount);
const fStart = await rpc(stu.token, 'api_final_start', { p_course: course, p_client_attempt: `df-${S}` });
const fOptRead = await rest(stu.token, `final_answer_options?select=id&question_id=eq.${fq}`);
const fSub = await rpc(stu.token, 'api_final_submit', { p_attempt: fStart.body?.attemptId, p_answers: { [fq]: { optionId: `fo-${S}-1` } } });
log('finalSubmit', fSub.status, 'percent', fSub.body?.percent, 'passed', fSub.body?.passed, 'studentOptionRows', Array.isArray(fOptRead.body) ? fOptRead.body.length : fOptRead.status);

log('projectRow', (await ins(admin.token, 'mini_projects', [{ id: proj, course_id: course, slug: `dp${S}`, title: 'Deep Proje', description: '', checklist_json: ['a', 'b'], published: true }])).status);
const pp = await rpc(stu.token, 'api_project_progress', { p_project: proj, p_checked: [0, 1] });
log('projectProgress', pp.status, JSON.stringify(pp.body).slice(0, 80));

log('pathRow', (await ins(admin.token, 'learning_paths', [{ id: path, slug: `dpath${S}`, title: 'Deep Yol', published: true, position: 1, estimated_minutes: 30 }])).status);
log('pathLink', (await ins(admin.token, 'learning_path_courses', [{ path_id: path, course_id: course, position: 1 }])).status);
const pathRead = await rest(stu.token, `learning_paths?select=id&id=eq.${path}`);
log('pathStudentRead', pathRead.status, Array.isArray(pathRead.body) ? pathRead.body.length : 'n/a');

const rep = await ins(stu.token, 'content_reports', [{ profile_id: stu.userId, category: 'content', message: 'Deep E2E raporu.' }]);
log('reportInsert', rep.status, JSON.stringify(rep.body).slice(0,120));
const repAdmin = await rest(admin.token, 'content_reports?select=id,status&limit=5');
log('reportAdminRead', repAdmin.status, Array.isArray(repAdmin.body) ? repAdmin.body.length : 'n/a');

const policy = await rest(admin.token, `courses?id=eq.${course}`, { method: 'PATCH', body: JSON.stringify({ requires_final: true, requires_projects: true, min_quiz_percent: 70 }) });
log('policy', policy.status);
const c0 = await rpc(stu.token, 'api_course_completion', { p_course: course });
log('completionBeforeLesson', JSON.stringify(c0.body).slice(0, 220));
log('completeLesson', (await rpc(stu.token, 'complete_lesson_self', { p_lesson: les })).status);
const c1 = await rpc(stu.token, 'api_course_completion', { p_course: course });
log('completionAfterLesson', JSON.stringify(c1.body).slice(0, 220));

for (const [tbl, q] of [
  ['learning_path_courses', `path_id=eq.${path}`], ['learning_paths', `id=eq.${path}`],
  ['mini_projects', `id=eq.${proj}`], ['course_finals', `id=eq.${final}`],
  ['courses', `id=eq.${course}`], ['categories', `id=eq.${cat}`],
]) {
  const r = await rest(admin.token, `${tbl}?${q}`, { method: 'DELETE' });
  log(`cleanup ${tbl}`, r.status);
}
process.exit(0);
