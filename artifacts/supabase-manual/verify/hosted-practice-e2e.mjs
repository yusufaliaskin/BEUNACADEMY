const URL = 'https://uyallpcykygkdcezpgym.supabase.co';
const KEY = process.env.BEUN_PUBLISHABLE;
const S = Date.now();
const log = (...a) => console.log(...a);
async function login(e, p) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: e, password: p }) });
  const b = await r.json().catch(() => ({}));
  return { token: b.access_token, userId: b.user?.id };
}
const H = (t) => ({ apikey: KEY, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });
async function rest(t, path, init = {}) {
  const r = await fetch(`${URL}/rest/v1/${path}`, { ...init, headers: { ...H(t), ...(init.headers || {}) } });
  const x = await r.text(); let b = null; try { b = x ? JSON.parse(x) : null; } catch { b = x.slice(0, 200); }
  return { status: r.status, body: b };
}
const rpc = (t, fn, args) => rest(t, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
const ins = (t, table, rows) => rest(t, table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(rows) });

const admin = await login('admin@admin.com', '123456');
const stu = await login('test@test.com', '123456');
log('logins', Boolean(admin.token), Boolean(stu.token));

const cat = `cat-p${S}`, course = `course-p${S}`, mod = `mod-p${S}`, les = `lesson-p${S}`, blk = `blk-p${S}`, quiz = `quiz-p${S}`;
await ins(admin.token, 'categories', [{ id: cat, slug: `p${S}`, name: 'P' }]);
await ins(admin.token, 'courses', [{ id: course, slug: `p${S}`, category_id: cat, title: 'P Kurs', description: 'Practice dogrulama kursu (gecici).', published: false }]);
await ins(admin.token, 'course_modules', [{ id: mod, course_id: course, name: 'M', position: 1 }]);
await ins(admin.token, 'lessons', [{ id: les, module_id: mod, title: 'L', type: 'reading', position: 1 }]);
await ins(admin.token, 'lesson_blocks', [{ id: blk, lesson_id: les, type: 'markdown', position: 1, payload_json: { text: 'x' } }]);
await ins(admin.token, 'quizzes', [{ id: quiz, lesson_id: les, course_id: course, title: 'P Quiz', quiz_version: 1, time_limit_seconds: 600, pass_percent: 70, question_count: 0, position: 1 }]);
await rpc(admin.token, 'api_save_quiz_questions', { p_quiz: quiz, p_questions: [
  { type: 'single', prompt: '2+2?', points: 10, payload: {}, explanation: '4', options: [{ label: '4', isCorrect: true, matchKey: null, position: 1 }, { label: '5', isCorrect: false, matchKey: null, position: 2 }] },
  { type: 'boolean', prompt: 'Sky blue', points: 10, payload: {}, explanation: 'true', options: [{ label: 'True', isCorrect: true, matchKey: null, position: 1 }, { label: 'False', isCorrect: false, matchKey: null, position: 2 }] },
] });
const pub = await rpc(admin.token, 'api_publish_course', { p_course: course });
log('publish', pub.status);
log('enroll', (await rpc(stu.token, 'enroll_course_self', { p_course: course })).status);

const detail = await rpc(stu.token, 'api_quiz_detail', { p_quiz: quiz });
const qs = detail.body?.questions ?? [];
const single = qs.find((q) => q.type === 'single');
const bool = qs.find((q) => q.type === 'boolean');
const wrongS = single?.options.find((o) => o.label === '5')?.id;
const wrongB = bool?.options.find((o) => o.label === 'False')?.id;
const okS = single?.options.find((o) => o.label === '4')?.id;
const okB = bool?.options.find((o) => o.label === 'True')?.id;

const start = await rpc(stu.token, 'api_quiz_start', { p_quiz: quiz, p_client_attempt: `pz-${S}` });
const graded = await rpc(stu.token, 'api_quiz_submit', { p_attempt: start.body?.id, p_answers: { [single?.id]: { optionId: wrongS }, [bool?.id]: { optionId: wrongB } } });
log('gradedSubmit', graded.status, 'percent', graded.body?.percent, 'attemptId', Boolean(graded.body?.attemptId));
const compBefore = await rpc(stu.token, 'api_course_completion', { p_course: course });
const historyBefore = await rest(stu.token, `quiz_attempts?select=id&quiz_id=eq.${quiz}`);

const pStart = await rpc(stu.token, 'api_practice_start', { p_quiz: quiz, p_source_attempt: graded.body?.attemptId, p_client_attempt: `pp-${S}` });
log('practiceStart', pStart.status, 'questions', pStart.body?.questions?.length, 'attemptId', Boolean(pStart.body?.attemptId));
const pSub = await rpc(stu.token, 'api_practice_submit', { p_attempt: pStart.body?.attemptId, p_answers: { [single?.id]: { optionId: okS }, [bool?.id]: { optionId: okB } } });
log('practiceSubmit', pSub.status, 'percent', pSub.body?.percent, 'review', pSub.body?.review?.length, JSON.stringify(pSub.body).slice(0, 140));
const pAgain = await rpc(stu.token, 'api_practice_submit', { p_attempt: pStart.body?.attemptId, p_answers: {} });
log('practiceDuplicate', pAgain.status, JSON.stringify(pAgain.body).slice(0, 120));

const historyAfter = await rest(stu.token, `quiz_attempts?select=id&quiz_id=eq.${quiz}`);
const compAfter = await rpc(stu.token, 'api_course_completion', { p_course: course });
log('gradedHistory', historyBefore.body?.length, '->', historyAfter.body?.length);
log('completionUnchanged', JSON.stringify(compBefore.body?.completed), '->', JSON.stringify(compAfter.body?.completed));

const keysRead = await rest(stu.token, `answer_options?select=id&limit=1`);
log('studentAnswerKeysRows', keysRead.status, Array.isArray(keysRead.body) ? keysRead.body.length : JSON.stringify(keysRead.body).slice(0, 80));
const anonAttempt = await rest(KEY, `practice_attempts?select=id&limit=1`);
log('anonPracticeRead', anonAttempt.status, JSON.stringify(anonAttempt.body).slice(0, 80));
const foreign = await rpc(stu.token, 'api_practice_submit', { p_attempt: '00000000-0000-0000-0000-000000000000', p_answers: {} });
log('foreignAttempt', foreign.status, JSON.stringify(foreign.body).slice(0, 80));

await rest(admin.token, `courses?id=eq.${course}`, { method: 'DELETE' });
await rest(admin.token, `categories?id=eq.${cat}`, { method: 'DELETE' });
const gone = await rest(admin.token, `courses?select=id&id=eq.${course}`);
log('cleanup', gone.body?.length ?? 'n/a');
process.exit(0);
