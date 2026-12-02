const URL = 'https://uyallpcykygkdcezpgym.supabase.co';
const KEY = process.env.BEUN_PUBLISHABLE;
const stamp = Date.now();
const log = (m) => console.log(m);

async function login(email, password) {
  const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, token: body.access_token, userId: body.user?.id };
}

function authed(token) {
  return { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function rest(token, path, init = {}) {
  const res = await fetch(`${URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...authed(token), ...(init.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text.slice(0, 200); }
  return { status: res.status, body };
}

const admin = await login('admin@admin.com', '123456');
log(`admin_login=${admin.status} role_check_len=${admin.token ? 'ok' : 'fail'}`);
const student = await login('test@test.com', '123456');
log(`student_login=${student.status} has_token=${Boolean(student.token)}`);
if (!admin.token || !student.token) process.exit(1);

// Profiles visible to self/admin
const adminProfiles = await rest(admin.token, 'profiles?select=id,role,display_name&limit=5');
log(`admin_profiles=${adminProfiles.status} count=${Array.isArray(adminProfiles.body) ? adminProfiles.body.length : 'n/a'} roles=${JSON.stringify((adminProfiles.body || []).map((p) => p.role))}`);
const settings = await rest(admin.token, `user_settings?select=profile_id&profile_id=eq.${admin.userId}`);
log(`admin_settings=${settings.status} rows=${Array.isArray(settings.body) ? settings.body.length : 'n/a'}`);

// Admin studio RPC
const students = await rest(admin.token, 'rpc/api_studio_students', { method: 'POST', body: '{}' });
log(`admin_studio_students=${students.status} list=${Array.isArray(students.body) ? students.body.length : typeof students.body}`);

// Student cannot run admin RPC (SECURITY DEFINER raises ADMIN_REQUIRED)
const studentStudio = await rest(student.token, 'rpc/api_studio_students', { method: 'POST', body: '{}' });
log(`student_studio_denied=${studentStudio.status} msg=${String(students?.body ?? '').slice(0,0)}${JSON.stringify(studentStudio.body).slice(0, 120)}`);

// Admin creates a clearly-labeled test category/course/module/lesson, publishes
const catId = `cat-qoder-smoke-${stamp}`;
const courseId = `course-qoder-smoke-${stamp}`;
const modId = `mod-qoder-smoke-${stamp}`;
const lessonId = `lesson-qoder-smoke-${stamp}`;
const ins = (table, rows) => rest(admin.token, table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(rows) });

const c1 = await ins('categories', [{ id: catId, slug: `qoder-smoke-${stamp}`, name: 'Qoder Smoke' }]);
log(`insert_category=${c1.status}`);
const c2 = await ins('courses', [{
  id: courseId, slug: `qoder-smoke-${stamp}`, category_id: catId, title: 'Qoder Smoke Kursu',
  description: 'Otomatik hosted doğrulama kursu. Geçicidir.', difficulty: 'beginner', language: 'tr',
  estimated_minutes: 10, published: false,
}]);
log(`insert_course=${c2.status} ${JSON.stringify(c2.body).slice(0, 100)}`);
const c3 = await ins('course_modules', [{ id: modId, course_id: courseId, name: 'Smoke Modül', position: 1 }]);
log(`insert_module=${c3.status}`);
const c4 = await ins('lessons', [{
  id: lessonId, module_id: modId, title: 'Smoke Ders', type: 'reading', estimated_minutes: 5, position: 1, preview: true,
}]);
log(`insert_lesson=${c4.status}`);
const pub = await rest(admin.token, 'rpc/api_publish_course', { method: 'POST', body: JSON.stringify({ p_course: courseId }) });
log(`publish_course=${pub.status} ${JSON.stringify(pub.body).slice(0, 120)}`);

// Guest + student catalog visibility
const guestCatalog = await rest(KEY, `v_course_catalog?select=id,title&id=eq.${courseId}`);
log(`guest_catalog=${guestCatalog.status} rows=${Array.isArray(guestCatalog.body) ? guestCatalog.body.length : 'n/a'}`);
const studentCatalog = await rest(student.token, `v_course_catalog?select=id,title&id=eq.${courseId}`);
log(`student_catalog=${studentCatalog.status} rows=${Array.isArray(studentCatalog.body) ? studentCatalog.body.length : 'n/a'}`);

// Student enrolls and reads own enrollment (no further progress writes)
const enroll = await rest(student.token, 'rpc/enroll_in_course_v2', {
  method: 'POST', body: JSON.stringify({ p_course_id: courseId, p_operation_id: `qoder-smoke-enroll-${stamp}` }),
});
log(`enroll=${enroll.status} ${JSON.stringify(enroll.body).slice(0, 160)}`);
const myEnroll = await rest(student.token, `enrollments?select=course_id&course_id=eq.${courseId}`);
log(`student_enrollment_rows=${myEnroll.status} rows=${Array.isArray(myEnroll.body) ? myEnroll.body.length : 'n/a'}`);
const otherEnroll = await rest(student.token, `enrollments?select=course_id&course_id=eq.course-beun-python-101`);
log(`student_other_enrollment_rows=${otherEnroll.status} rows=${Array.isArray(otherEnroll.body) ? otherEnroll.body.length : 'n/a'}`);

// Practice/final honest preconditions on empty course (no quiz/final yet)
const practice = await rest(student.token, 'rpc/api_practice_start', {
  method: 'POST', body: JSON.stringify({ p_quiz: 'quiz-missing', p_source_attempt: '00000000-0000-0000-0000-000000000000', p_client_attempt: `p-${stamp}` }),
});
log(`practice_precondition=${practice.status} ${JSON.stringify(practice.body).slice(0, 120)}`);
const finalIntro = await rest(student.token, 'rpc/api_final_intro', { method: 'POST', body: JSON.stringify({ p_course: courseId }) });
log(`final_intro_precondition=${finalIntro.status} ${JSON.stringify(finalIntro.body).slice(0, 120)}`);
const completion = await rest(student.token, 'rpc/api_course_completion', { method: 'POST', body: JSON.stringify({ p_course: courseId }) });
log(`completion=${completion.status} ${JSON.stringify(completion.body).slice(0, 220)}`);

// Cleanup: unpublish test course (data stays for inspection; no deletes)
const unpub = await rest(admin.token, `courses?id=eq.${courseId}`, { method: 'PATCH', body: JSON.stringify({ published: false }) });
log(`cleanup_unpublish=${unpub.status}`);

process.exit(0);
