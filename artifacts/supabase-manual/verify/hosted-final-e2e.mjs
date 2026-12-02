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
const cat = `cat-f${S}`, course = `course-f${S}`, mod = `mod-f${S}`, les = `lesson-f${S}`, blk = `blk-f${S}`, fin = `final-f${S}`, fq = `fq-${S}`;

log('setup', (await ins(admin.token, 'categories', [{ id: cat, slug: `f${S}`, name: 'F' }])).status,
  (await ins(admin.token, 'courses', [{ id: course, slug: `f${S}`, category_id: cat, title: 'F Kurs', description: 'Final dogrulama kursu (gecici).', published: false }])).status,
  (await ins(admin.token, 'course_modules', [{ id: mod, course_id: course, name: 'M', position: 1 }])).status,
  (await ins(admin.token, 'lessons', [{ id: les, module_id: mod, title: 'L', type: 'reading', position: 1 }])).status,
  (await ins(admin.token, 'lesson_blocks', [{ id: blk, lesson_id: les, type: 'markdown', position: 1, payload_json: { text: 'x' } }])).status);
log('publishCourse', (await rpc(admin.token, 'api_publish_course', { p_course: course })).status);
log('enroll', (await rpc(stu.token, 'enroll_course_self', { p_course: course })).status);
log('finalRow', (await ins(admin.token, 'course_finals', [{ id: fin, course_id: course, title: 'F Final', description: 'F', version: 1, pass_percent: 70, time_limit_seconds: 600, published: true }])).status);
log('finalQ', (await ins(admin.token, 'final_questions', [{ id: fq, final_id: fin, type: 'single', prompt: '3+3?', payload_json: {}, explanation: '6', points: 10, position: 1 }])).status,
  (await ins(admin.token, 'final_answer_options', [{ id: `fo-${S}-1`, question_id: fq, label: '6', is_correct: true, position: 1 }, { id: `fo-${S}-2`, question_id: fq, label: '7', is_correct: false, position: 2 }])).status);
log('policy', (await rest(admin.token, `courses?id=eq.${course}`, { method: 'PATCH', body: JSON.stringify({ requires_final: true, min_quiz_percent: 0 }) })).status);

const detail = await rpc(stu.token, 'api_final_detail', { p_course: course });
const q = detail.body?.questions?.[0];
log('finalDetail', detail.status, 'questions', detail.body?.questions?.length, 'hasOptionIds', q?.options?.length, 'noKeys', !JSON.stringify(q).includes('isCorrect'));
const fOpts = await rest(stu.token, `final_answer_options?select=id&question_id=eq.${fq}`);
log('studentKeyRows', fOpts.status, Array.isArray(fOpts.body) ? fOpts.body.length : 'denied');
const start = await rpc(stu.token, 'api_final_start', { p_course: course, p_client_attempt: `fc-${S}` });
const sub = await rpc(stu.token, 'api_final_submit', { p_attempt: start.body?.attemptId, p_answers: { [q?.id]: { optionId: `fo-${S}-1` } } });
log('finalSubmit', sub.status, 'percent', sub.body?.percent, 'passed', sub.body?.passed);
const receipt = await rpc(stu.token, 'api_final_receipt_by_client', { p_course: course, p_client_attempt: `fc-${S}` });
log('receiptByClient', receipt.status, 'sameAttempt', receipt.body?.result?.attemptId === sub.body?.attemptId);
log('completeLesson', (await rpc(stu.token, 'complete_lesson_self', { p_lesson: les })).status);
const comp = await rpc(stu.token, 'api_course_completion', { p_course: course });
log('completion', comp.status, 'completed', comp.body?.completed, 'finalPassed', comp.body?.finalPassed);
const anon = await rpc(KEY, 'api_final_detail', { p_course: course });
log('anonFinalDetail', anon.status, JSON.stringify(anon.body).slice(0, 70));

for (const [tbl, q2] of [['course_finals', `id=eq.${fin}`], ['courses', `id=eq.${course}`], ['categories', `id=eq.${cat}`]]) {
  log(`cleanup ${tbl}`, (await rest(admin.token, `${tbl}?${q2}`, { method: 'DELETE' })).status);
}
process.exit(0);
