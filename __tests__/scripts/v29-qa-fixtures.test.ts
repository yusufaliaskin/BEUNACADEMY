/**
 * V29 QA fixture + network-isolation self-test (A03 Wave 2).
 *
 * Proves, with real commands and real assertions:
 *  1. The fixture router serves PostgREST/auth-shaped synthetic responses for every
 *     endpoint class the V29 Expo Web capture campaign needs (catalog, curriculum,
 *     lesson blocks, quizzes, finals, notifications, profile/settings, legal,
 *     admin/studio RPCs) — derived from src/data/supabase/hosted.types.ts and the
 *     repository mappers, never guessed.
 *  2. While the fixture layer is active, a synthetic hosted Supabase URL request is
 *     blocked or served locally across fetch AND XHR, WebSocket is refused, and
 *     nothing reaches the real hosted project.
 *  3. The synthetic dataset contains no real identity: every e-mail is example.invalid,
 *     every person name carries the QA marker, ids are qa-* literals.
 *
 * The browser part launches Chromium via scripts/e2e/playwright-resolver.cjs (the
 * sibling install), exactly like the existing capture harness does.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const FIXTURES = require('../../scripts/e2e/v29-qa-fixtures.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolvePlaywright } = require('../../scripts/e2e/playwright-resolver.cjs');

const REF = FIXTURES.SUPABASE_PROJECT_REF;
const HOSTED = `https://${REF}.supabase.co`;
const REST = `${HOSTED}/rest/v1`;
const AUTH = `${HOSTED}/auth/v1`;

function objectAccept(headers?: Record<string, string>): Record<string, string> {
  return { ...(headers || {}), accept: 'application/vnd.pgrst.object+json' };
}

/** Deep-collect every string in a JSON-ish value for the hygiene scan. */
function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

describe('V29 QA fixture router (pure, no network)', () => {
  const router = FIXTURES.createFixtureRouter({ role: 'student' });

  test('module loads and exposes the documented API surface', () => {
    expect(typeof FIXTURES.createFixtureRouter).toBe('function');
    expect(typeof FIXTURES.installV29FixtureLayer).toBe('function');
    expect(typeof FIXTURES.buildAuthStorageSeed).toBe('function');
    expect(typeof FIXTURES.makeSession).toBe('function');
    expect(typeof FIXTURES.browserIsolationShimSource).toBe('function');
    expect(typeof FIXTURES.coverPng).toBe('function');
    expect(FIXTURES.AUTH_STORAGE_KEY).toBe(`sb-${REF}-auth-token`);
    expect(FIXTURES.ROLES).toEqual(['guest', 'student', 'instructor', 'admin']);
  });

  test('v_course_catalog returns >=5 published courses with the view row shape', () => {
    const res = router.handleRequest({ method: 'GET', url: `${REST}/v_course_catalog?select=*&published=eq.true` });
    expect(res && res.status).toBe(200);
    const rows = JSON.parse(String(res && res.body));
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const key of ['id', 'slug', 'title', 'subtitle', 'cover_key', 'category_name', 'difficulty', 'published', 'module_count', 'lesson_count', 'like_count', 'enrollments_count']) {
      expect(rows[0]).toHaveProperty(key);
    }
    expect(rows.every((r: { published: boolean }) => r.published === true)).toBe(true);
  });

  test('courses single() by id unwraps to an object (Accept vnd.pgrst.object+json)', () => {
    const res = router.handleRequest({
      method: 'GET',
      url: `${REST}/courses?select=*&id=eq.${FIXTURES.SYNTHETIC_IDS.firstCourseId}`,
      headers: objectAccept(),
    });
    expect(res && res.status).toBe(200);
    const row = JSON.parse(String(res && res.body));
    expect(row.id).toBe(FIXTURES.SYNTHETIC_IDS.firstCourseId);
    expect(row.title).toMatch(/Örnek Kurs/);
  });

  test('maybeSingle on a missing id yields the PostgREST PGRST116 406 envelope', () => {
    const res = router.handleRequest({
      method: 'GET',
      url: `${REST}/courses?select=*&id=eq.qa-course-does-not-exist`,
      headers: objectAccept(),
    });
    expect(res && res.status).toBe(406);
    const err = JSON.parse(String(res && res.body));
    expect(err.code).toBe('PGRST116');
  });

  test('lesson read path: modules, lessons, blocks, assets, quiz, progress shapes', () => {
    const courseId = FIXTURES.SYNTHETIC_IDS.firstCourseId;
    const modules = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/course_modules?select=*&course_id=eq.${courseId}&order=position.asc` }).body,
    ));
    expect(modules.length).toBeGreaterThanOrEqual(2);

    const lessons = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/lessons?select=*&module_id=in.(${modules.map((m: { id: string }) => m.id).join(',')})&order=position.asc` }).body,
    ));
    const types = new Set(lessons.map((l: { type: string }) => l.type));
    expect(types.has('reading')).toBe(true);
    expect(types.has('video')).toBe(true);
    expect(types.has('quiz')).toBe(true);

    const readingId = FIXTURES.SYNTHETIC_IDS.lessonReadingId;
    const blocks = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/lesson_blocks?select=*&lesson_id=eq.${readingId}&order=position.asc` }).body,
    ));
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    const blockTypes = new Set(blocks.map((b: { type: string }) => b.type));
    for (const t of ['heading', 'paragraph', 'callout', 'code', 'quiz_link']) {
      expect(blockTypes.has(t)).toBe(true);
    }
    const videoLessonId = FIXTURES.SYNTHETIC_IDS.lessonVideoId;
    const videoBlocks = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/lesson_blocks?select=*&lesson_id=eq.${videoLessonId}&order=position.asc` }).body,
    ));
    expect(videoBlocks.some((b: { type: string }) => b.type === 'video')).toBe(true);

    const quiz = JSON.parse(String(
      router.handleRequest({
        method: 'GET',
        url: `${REST}/quizzes?select=*&lesson_id=eq.${FIXTURES.SYNTHETIC_IDS.lessonQuizId}`,
        headers: objectAccept(),
      }).body,
    ));
    expect(quiz.id).toBe(FIXTURES.SYNTHETIC_IDS.quizId);
  });

  test('api_quiz_detail returns the shared contract shape the repository mapper parses', () => {
    const res = router.handleRequest({ method: 'POST', url: `${REST}/rpc/api_quiz_detail`, body: { p_quiz: FIXTURES.SYNTHETIC_IDS.quizId } });
    expect(res && res.status).toBe(200);
    const detail = JSON.parse(String(res && res.body));
    for (const key of ['id', 'lessonId', 'courseId', 'title', 'quizVersion', 'questionCount', 'passPercent']) {
      expect(detail).toHaveProperty(key);
    }
    expect(Array.isArray(detail.questions)).toBe(true);
    expect(detail.questions.length).toBeGreaterThanOrEqual(3);
    const q = detail.questions[0];
    for (const key of ['id', 'quizId', 'type', 'prompt', 'payload', 'points', 'position', 'options']) {
      expect(q).toHaveProperty(key);
    }
    expect(Array.isArray(q.options)).toBe(true);
    expect(q.options.length).toBeGreaterThanOrEqual(2);
  });

  test('api_final_intro / api_course_completion return the mapped shapes', () => {
    const courseId = FIXTURES.SYNTHETIC_IDS.finalCourseId;
    const intro = JSON.parse(String(
      router.handleRequest({ method: 'POST', url: `${REST}/rpc/api_final_intro`, body: { p_course: courseId } }).body,
    ));
    for (const key of ['id', 'title', 'version', 'passPercent', 'questionCount', 'lastAttempt']) {
      expect(intro).toHaveProperty(key);
    }
    const completion = JSON.parse(String(
      router.handleRequest({ method: 'POST', url: `${REST}/rpc/api_course_completion`, body: { p_course: courseId } }).body,
    ));
    for (const key of ['completed', 'lessons', 'completedLessons', 'quizzes', 'passedQuizzes', 'requiresFinal', 'finalPassed']) {
      expect(completion).toHaveProperty(key);
    }
  });

  test('profile + user_settings single() rows match the repository column lists', () => {
    const profile = JSON.parse(String(
      router.handleRequest({
        method: 'GET',
        url: `${REST}/profiles?select=id,display_name,username,avatar_url,bio,role,onboarding_completed,revision,created_at,updated_at,first_name,last_name,instructor_title,expertise,account_status&id=eq.${FIXTURES.QA_USERS.student.id}`,
        headers: objectAccept(),
      }).body,
    ));
    expect(profile.display_name).toMatch(/^QA /);
    const settings = JSON.parse(String(
      router.handleRequest({
        method: 'GET',
        url: `${REST}/user_settings?select=profile_id,theme_preference,language,timezone,daily_goal_minutes,weekly_goal_minutes,notify_course_updates,notify_reminders,notify_announcements,notify_new_courses,reduce_motion,high_contrast,reminder_time,reminder_days,auto_next_lesson,default_video_speed,reading_theme,reduce_transparency,haptics_enabled,liquid_glass_mode,font_scale,revision,updated_at&profile_id=eq.${FIXTURES.QA_USERS.student.id}`,
        headers: objectAccept(),
      }).body,
    ));
    expect(settings.theme_preference).toMatch(/^(system|light|dark)$/);
  });

  test('notifications list honors audience + user scoping (student role)', () => {
    const rows = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/notifications?select=id,audience,user_id,type,title,body,href,created_at&order=created_at.desc` }).body,
    ));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((r: { audience: string; user_id: string | null }) => r.audience === 'all' || r.user_id === FIXTURES.QA_USERS.student.id)).toBe(true);
    const reads = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/notification_reads?select=notification_id&profile_id=eq.${FIXTURES.QA_USERS.student.id}` }).body,
    ));
    expect(Array.isArray(reads)).toBe(true);
  });

  test('legal documents serve published rows in the legal row shape', () => {
    const rows = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/legal_documents?select=*&status=eq.published&order=document_type.asc` }).body,
    ));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows[0]).toHaveProperty('document_type');
    expect(rows[0]).toHaveProperty('content');
    expect(rows[0]).toHaveProperty('version');
    expect(rows[0].status).toBe('published');
  });

  test('admin RPCs: full shape for admin role, 403 for non-admin role', () => {
    const admin = FIXTURES.createFixtureRouter({ role: 'admin' });
    const users = JSON.parse(String(
      admin.handleRequest({ method: 'POST', url: `${REST}/rpc/admin_list_users`, body: { p_search: null, p_role: null, p_status: null, p_limit: 50, p_offset: 0 } }).body,
    ));
    expect(users.length).toBeGreaterThanOrEqual(3);
    for (const key of ['id', 'email', 'display_name', 'role', 'account_status', 'created_at', 'enrollment_count']) {
      expect(users[0]).toHaveProperty(key);
    }
    const detail = JSON.parse(String(
      admin.handleRequest({ method: 'POST', url: `${REST}/rpc/admin_user_detail`, body: { p_profile_id: FIXTURES.QA_USERS.student.id } }).body,
    ));
    expect(detail.profile).toBeTruthy();
    expect(detail).toHaveProperty('email');
    expect(detail).toHaveProperty('enrollments');
    const instructors = JSON.parse(String(
      admin.handleRequest({ method: 'POST', url: `${REST}/rpc/admin_list_instructors`, body: {} }).body,
    ));
    expect(instructors.length).toBeGreaterThanOrEqual(1);
    expect(instructors[0]).toHaveProperty('course_count');

    const studentRouter = FIXTURES.createFixtureRouter({ role: 'student' });
    const denied = studentRouter.handleRequest({ method: 'POST', url: `${REST}/rpc/admin_list_users`, body: {} });
    expect(denied && denied.status).toBe(403);
  });

  test('api_studio_students / instructor_course_stats / api_studio_quiz_detail shapes', () => {
    const admin = FIXTURES.createFixtureRouter({ role: 'admin' });
    const students = JSON.parse(String(admin.handleRequest({ method: 'POST', url: `${REST}/rpc/api_studio_students`, body: {} }).body));
    expect(students.length).toBeGreaterThanOrEqual(1);
    for (const key of ['id', 'name', 'email', 'enrolled', 'completedLessons', 'lastActivityAt']) {
      expect(students[0]).toHaveProperty(key);
    }
    const instructor = FIXTURES.createFixtureRouter({ role: 'instructor' });
    const stats = JSON.parse(String(
      instructor.handleRequest({ method: 'POST', url: `${REST}/rpc/instructor_course_stats`, body: { p_course_id: FIXTURES.SYNTHETIC_IDS.firstCourseId } }).body,
    ));
    for (const key of ['enrollments', 'completedEnrollments', 'avgProgressPercent', 'quizAttempts', 'lessonCount']) {
      expect(stats).toHaveProperty(key);
    }
    const quizDetail = JSON.parse(String(
      admin.handleRequest({ method: 'POST', url: `${REST}/rpc/api_studio_quiz_detail`, body: { p_quiz_id: FIXTURES.SYNTHETIC_IDS.quizId } }).body,
    ));
    expect(Array.isArray(quizDetail.questions)).toBe(true);
    expect(quizDetail.questions[0]).toHaveProperty('options');
    expect(quizDetail.questions[0].options[0]).toHaveProperty('isCorrect');
  });

  test('auth password grant returns a session the app can persist (synthetic only)', () => {
    const res = router.handleRequest({
      method: 'POST',
      url: `${AUTH}/token?grant_type=password`,
      body: { email: FIXTURES.QA_USERS.student.email, password: FIXTURES.QA_USERS.student.password },
    });
    expect(res && res.status).toBe(200);
    const session = JSON.parse(String(res && res.body));
    for (const key of ['access_token', 'refresh_token', 'token_type', 'expires_in', 'expires_at', 'user']) {
      expect(session).toHaveProperty(key);
    }
    expect(session.access_token.split('.')).toHaveLength(3);
    expect(session.user.email).toBe(FIXTURES.QA_USERS.student.email);
    expect(session.user.id).toBe(FIXTURES.QA_USERS.student.id);
    expect(session.user.aud).toBe('authenticated');
  });

  test('buildAuthStorageSeed produces the supabase-js localStorage session payload', () => {
    for (const role of ['student', 'instructor', 'admin'] as const) {
      const seed = FIXTURES.buildAuthStorageSeed(role);
      expect(seed.key).toBe(`sb-${REF}-auth-token`);
      const session = JSON.parse(seed.value);
      const [, payloadB64] = String(session.access_token).split('.');
      const payload = JSON.parse(Buffer.from(String(payloadB64), 'base64url').toString('utf8'));
      expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
      expect(payload.role).toBe('authenticated');
      expect(payload.sub).toBe(FIXTURES.QA_USERS[role].id);
      expect(session.user.id).toBe(FIXTURES.QA_USERS[role].id);
      expect(session.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
    }
  });

  test('guest role: user-scoped tables are empty and auth endpoints stay synthetic', () => {
    const guest = FIXTURES.createFixtureRouter({ role: 'guest' });
    const enrollments = JSON.parse(String(guest.handleRequest({ method: 'GET', url: `${REST}/enrollments?select=*` }).body));
    expect(enrollments).toEqual([]);
    const session = guest.handleRequest({ method: 'POST', url: `${AUTH}/token?grant_type=password`, body: { email: FIXTURES.QA_USERS.student.email, password: FIXTURES.QA_USERS.student.password } });
    expect(session && session.status).toBe(400);
  });

  test('writes to rest tables are refused with a PostgREST-style 403', () => {
    const res = router.handleRequest({ method: 'POST', url: `${REST}/notification_reads?on_conflict=profile_id,notification_id`, body: { profile_id: FIXTURES.QA_USERS.student.id, notification_id: 'qa-notif-1' } });
    expect(res && res.status).toBe(403);
    const err = JSON.parse(String(res && res.body));
    expect(err.code).toBe('42501');
  });

  test('unknown hosted path is BLOCKED, local non-supabase path is pass-through', () => {
    const blocked = router.handleRequest({ method: 'GET', url: `${HOSTED}/unknown-endpoint` });
    expect(blocked && blocked.blocked).toBe(true);
    expect(router.stats.blocked).toBeGreaterThanOrEqual(1);
    expect(router.handleRequest({ method: 'GET', url: 'http://localhost:18082/_expo/static/js/web/entry.js' })).toBeNull();
  });

  test('coverPng produces real PNG bytes deterministically', () => {
    const a = Buffer.from(FIXTURES.coverPng('qa-cover-1.png'));
    const b = Buffer.from(FIXTURES.coverPng('qa-cover-1.png'));
    const c = Buffer.from(FIXTURES.coverPng('qa-cover-2.png'));
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
    expect(a.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(a.length).toBeGreaterThan(100);
    // IHDR width/height readable
    expect(a.readUInt32BE(16)).toBeGreaterThan(0);
  });
});

describe('V29 synthetic data hygiene', () => {
  test('no real e-mail, no personal identity anywhere in the datasets', () => {
    // Walk every response the router can produce for every role.
    const strings: string[] = [];
    for (const role of FIXTURES.ROLES) {
      const r = FIXTURES.createFixtureRouter({ role });
      for (const url of [
        `${REST}/v_course_catalog?select=*`,
        `${REST}/courses?select=*`,
        `${REST}/profiles?select=*`,
        `${REST}/user_settings?select=*`,
        `${REST}/notifications?select=*`,
        `${REST}/support_requests?select=*`,
        `${REST}/instructor_invitations?select=*`,
        `${REST}/legal_documents?select=*`,
        `${REST}/announcements?select=*`,
        `${REST}/learning_paths?select=*`,
        `${REST}/mini_projects?select=*`,
      ]) {
        const res = r.handleRequest({ method: 'GET', url });
        if (res && typeof res.body === 'string') collectStrings(JSON.parse(res.body), strings);
      }
    }
    collectStrings(FIXTURES.QA_USERS, strings);
    collectStrings(FIXTURES.SYNTHETIC_IDS, strings);
    const emails = strings.filter((s) => /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(s));
    expect(emails.length).toBeGreaterThanOrEqual(5);
    for (const e of emails) expect(e).toMatch(/@example\.invalid$/);
    const banned = strings.filter((s) => /gmail|hotmail|outlook\.com|yandex|icloud/i.test(s));
    expect(banned).toEqual([]);
    // Deterministic ids only: no bare UUIDs from any real directory.
    const uuids = strings.filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
    expect(uuids).toEqual([]);
  });

  test('fixture self-identifies via the [QA-V29] marker channel the harness already scans', () => {
    const router = FIXTURES.createFixtureRouter({ role: 'student' });
    const rows = JSON.parse(String(
      router.handleRequest({ method: 'GET', url: `${REST}/courses?select=*&id=eq.${FIXTURES.SYNTHETIC_IDS.firstCourseId}`, headers: objectAccept() }).body,
    ));
    expect(JSON.stringify(rows)).toContain('[QA-V29]');
  });
});

describe('V29 network isolation (real Chromium via playwright-resolver)', () => {
  jest.setTimeout(180_000);

  test('hosted requests are served locally or aborted; WS/sendBeacon/EventSource refused', async () => {
    const { chromium } = resolvePlaywright();
    const router = FIXTURES.createFixtureRouter({ role: 'student' });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      const ctx = await browser.newContext();
      await ctx.addInitScript(FIXTURES.browserIsolationShimSource());
      const page = await ctx.newPage();
      // The isolation page: a dedicated local QA origin served by Playwright itself
      // (registered BEFORE the fixture layer; the layer passes it through via fallback).
      const QA_ORIGIN = 'http://v29-qa.local/isolation-probe';
      await page.route('http://v29-qa.local/**', (route: { fulfill(options: { status: number; headers: Record<string, string>; body: string }): PromiseLike<unknown> }) => route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<!doctype html><html><body>V29 QA isolation probe page</body></html>',
      }));
      const uninstall = await FIXTURES.installV29FixtureLayer(page, router);
      await page.goto(QA_ORIGIN);
      // addInitScript timing on a fulfilled page is not guaranteed; the shim is idempotent,
      // so force-install it in the live document before the probes.
      await page.evaluate(FIXTURES.browserIsolationShimSource());
      const shimFlag = await page.evaluate('(() => String(window.__v29QaIsolationShim))()');
      expect(shimFlag).toBe('true');

      // (a) fetch to a synthetic hosted Supabase URL is FULFILLED LOCALLY from fixtures.
      const catalog = await page.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${REST}/v_course_catalog?select=*&published=eq.true`)}, { headers: { apikey: 'qa-local-anon-key-not-a-secret' } });
        return { status: r.status, body: await r.json() };
      })()`);
      expect(catalog.status).toBe(200);
      expect(Array.isArray(catalog.body)).toBe(true);
      expect(catalog.body.length).toBeGreaterThanOrEqual(5);
      expect(String(catalog.body[0].title)).toMatch(/Örnek Kurs/);
      expect(String(catalog.body[0].description)).toContain('[QA-V29]');

      // (b) XHR to the same hosted shape also resolves locally (and is recorded by the shim).
      const xhrResult = await page.evaluate(`(async () => {
        return new Promise((resolve) => {
          const x = new XMLHttpRequest();
          x.open('GET', ${JSON.stringify(`${REST}/courses?select=*&id=eq.${FIXTURES.SYNTHETIC_IDS.firstCourseId}`)});
          x.onload = () => resolve({ ok: x.status === 200 && String(x.responseText).includes('qa-course-1') });
          x.onerror = () => resolve({ ok: false });
          x.send();
        });
      })()`);
      expect(xhrResult.ok).toBe(true);
      const xhrTargets = await page.evaluate('(() => window.__v29QaXhrTargets)()');
      expect(xhrTargets.length).toBeGreaterThanOrEqual(1);

      // (c) auth endpoint served locally: password grant returns the synthetic session.
      const grant = await page.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${AUTH}/token?grant_type=password`)}, {
          method: 'POST',
          headers: { 'content-type': 'application/json', apikey: 'qa-local-anon-key-not-a-secret' },
          body: JSON.stringify({ email: ${JSON.stringify(FIXTURES.QA_USERS.student.email)}, password: ${JSON.stringify(FIXTURES.QA_USERS.student.password)} }),
        });
        return { status: r.status, body: await r.json() };
      })()`);
      expect(grant.status).toBe(200);
      expect(grant.body.user.email).toBe(FIXTURES.QA_USERS.student.email);

      // (d) a hosted path with NO fixture handler is aborted: fetch rejects, nothing sent.
      const blockedByRoute = await page.evaluate(`(async () => {
        try {
          await fetch(${JSON.stringify(`${HOSTED}/functions/v1/account-delete`)});
          return false; // an actual response means it went somewhere
        } catch (e) {
          return true;
        }
      })()`);
      expect(blockedByRoute).toBe(true);

      // (e) an unknown EXTERNAL host is also aborted by the route layer.
      const blockedExternal = await page.evaluate(`(async () => {
        try {
          await fetch('https://example.invalid/v29-isolation-probe');
          return false;
        } catch (e) {
          return true;
        }
      })()`);
      expect(blockedExternal).toBe(true);

      // (f) WebSocket to the realtime endpoint is refused by the browser shim.
      const wsBlocked = await page.evaluate(`(() => {
        try {
          const ws = new WebSocket(${JSON.stringify(`wss://${REF}.supabase.co/realtime/v1/websocket`)});
          try { ws.close(); } catch (e) { /* ignored */ }
          return false;
        } catch (e) {
          return true;
        }
      })()`);
      expect(wsBlocked).toBe(true);

      // (g) navigator.sendBeacon to an external host returns false (refused).
      const beaconOk = await page.evaluate(`(() => {
        try {
          return navigator.sendBeacon('https://example.invalid/v29-beacon', 'probe');
        } catch (e) {
          return false;
        }
      })()`);
      expect(beaconOk).toBe(false);

      // (h) EventSource to a hosted URL is refused.
      const esBlocked = await page.evaluate(`(() => {
        try {
          const es = new EventSource(${JSON.stringify(`${AUTH}/v1/notifications`)});
          try { es.close(); } catch (e) { /* ignored */ }
          return false;
        } catch (e) {
          return true;
        }
      })()`);
      expect(esBlocked).toBe(true);

      // (i) The router logged the blocked attempts; no silent network passthrough.
      expect(router.stats.blocked).toBeGreaterThanOrEqual(2);
      expect(router.log.blocked.some((e: { host: string }) => e.host.endsWith('.supabase.co'))).toBe(true);

      await uninstall();
    } finally {
      await browser.close();
    }
  });

  test('browserIsolationShimSource covers every escape channel the brief names', () => {
    const src = FIXTURES.browserIsolationShimSource();
    for (const token of ['WebSocket', 'XMLHttpRequest', 'sendBeacon', 'EventSource', '__v29QaIsolationShim', 'refuse']) {
      expect(src).toContain(token);
    }
  });
});
