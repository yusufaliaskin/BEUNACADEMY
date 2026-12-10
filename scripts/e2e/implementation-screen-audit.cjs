'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolvePlaywright } = require('./playwright-resolver.cjs');
const { diagnosticError } = require('./qa-diagnostics.cjs');
const { createRevisionFixture } = require('./qa-revision-fixture.cjs');

const root = path.resolve(__dirname, '../..');
const web = new URL(process.env.WEB_ORIGIN || 'http://localhost:19006');
if (!['localhost', '127.0.0.1'].includes(web.hostname)) {
  throw new Error('The screen audit requires a loopback Expo Web origin.');
}
const out = path.resolve(root, process.env.BEUN_AUDIT_OUTPUT_DIR || 'artifacts/verification/implementation-web');
const modes = process.argv.slice(2);
const routeFilter = new Set((process.env.BEUN_AUDIT_ROUTES || '').split(',').filter(Boolean));
const themes = process.env.AUDIT_WIDE === '1' ? ['light', 'dark'] : ['light'];
const widths = [320, 360, 390, 412, 768, 1024, 1440];
const axePath = process.env.AXE_JS_PATH;
const browserName = process.env.BEUN_AUDIT_BROWSER || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(browserName)) throw new Error('Unsupported audit browser.');
const fullPage = process.env.BEUN_AUDIT_FULL_PAGE === '1';
const captureAll = process.env.BEUN_AUDIT_CAPTURE_ALL === '1';
const axeAll = process.env.BEUN_AUDIT_AXE_ALL === '1';
const axeTargets = process.env.BEUN_AUDIT_AXE_TARGETS === '1';
const waitSkeleton = process.env.BEUN_AUDIT_SETTLE === '1';
const reducedMotion = process.env.BEUN_AUDIT_MOTION === 'native' ? 'no-preference' : 'reduce';
const outputSuffix = `${browserName === 'chromium' ? '' : `-${browserName}`}${reducedMotion === 'reduce' ? '' : '-motion'}${fullPage ? '-full' : ''}${captureAll ? '-all' : ''}${axeAll ? '-axe-all' : ''}${axeTargets ? '-axe-targets' : ''}${waitSkeleton ? '-settled' : ''}`;
const namedOutput = (name) => name.replace(/(\.[^.]+)$/, `${outputSuffix}$1`);

function readEnv(file) {
  const name = path.join(root, file);
  return fs.existsSync(name) ? require('node:util').parseEnv(fs.readFileSync(name, 'utf8')) : {};
}

const env = { ...readEnv('.env.local'), ...readEnv('.env.qa.local'), ...process.env };
const backendOrigin = new URL(env.EXPO_PUBLIC_SUPABASE_URL).origin;
const course = env.BEUN_AUDIT_COURSE_ID || 'course-beun-linux-101';
const lesson = env.BEUN_AUDIT_LESSON_ID || 'lesson-beun-linux-m1-l1';
const quiz = env.BEUN_AUDIT_QUIZ_ID || 'quiz-beun-linux-m1';
const revisionFixture = env.BEUN_AUDIT_REVISION_FIXTURE === '1' ? createRevisionFixture(course) : null;
const coverFixtureEnabled = env.BEUN_AUDIT_COVER_FIXTURE === '1';
const videoFixtureEnabled = Boolean(revisionFixture && env.BEUN_AUDIT_VIDEO_FIXTURE === '1');
const videoFixture = { signs: 0, puts: 0, cancelled: 0, completed: 0, readSigns: 0, reads: 0, uploadedBytes: 0, lastReadStatus: null, lastReadBytes: 0 };
const videoBytes = new Map();
const fixtures = {
  'category/[id]': env.BEUN_AUDIT_CATEGORY_ID || 'linux-sistem-yonetimi',
  'learning-paths/[id]': env.BEUN_AUDIT_PATH_ID || 'path-beun-systems-networks',
  'projects/[id]': env.BEUN_AUDIT_PROJECT_ID || 'linux-sistem-yonetimi-izin-laboratuvari',
  'quiz-history/[attemptId]': env.BEUN_AUDIT_ATTEMPT_ID,
  'legal/[id]': 'privacy-policy',
  'settings/legal-document/[id]': 'privacy-policy',
};
const safeReadRpc = new Set([
  'admin_list_instructors', 'admin_list_users', 'admin_user_detail',
  'api_course_completion', 'api_final_detail', 'api_final_intro', 'api_final_result',
  'api_get_course_revision', 'api_list_course_revision_reviews',
  'api_quiz_detail', 'api_quiz_receipt_by_client', 'api_studio_quiz_detail', 'api_studio_students', 'instructor_course_stats',
]);
const instructorScreens = new Set(['studio', 'studio/courses', 'studio/content', 'studio/statistics', 'studio/[courseId]', 'studio/[courseId]/revision']);
const redirects = new Set(['', 'callback']);
const capture = new Set(['login', 'register', 'home', 'explore', 'course/[id]', 'lesson/[id]',
  'studio', 'studio/review', 'studio/content', 'studio/[courseId]/revision', 'studio/revision-reviews', 'settings/appearance']);

function inventory() {
  const app = path.join(root, 'src/app');
  return fs.readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.tsx') &&
      !entry.name.startsWith('_') && entry.name !== '+native-intent.tsx')
    .map((entry) => {
      const file = path.relative(app, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/');
      const route = file.replace(/^\([^/]+\)\//, '').replace(/\.tsx$/, '').replace(/(^|\/)index$/, '');
      const role = file.startsWith('(auth)') || route === '' || route.startsWith('legal/') || route === 'session-expired'
        ? 'public'
        : route.startsWith('studio') ? (['studio/content', 'studio/statistics'].includes(route) ? 'instructor' : 'admin') : 'user';
      const fallbackId = route.startsWith('course') || route.startsWith('final') || route.startsWith('studio')
        ? course : route.startsWith('lesson') ? lesson : route.startsWith('quiz/') ? quiz : null;
      const id = fixtures[route] || fallbackId;
      const missingFixture = route.includes('[') && !id;
      const url = route === '+not-found' ? 'route-audit-not-found' : route.replace(/\[[^\]]+\]/g, encodeURIComponent(id || 'missing-audit-fixture'));
      return { file, route, role, href: `/${url}${route.startsWith('lesson/') ? `?courseId=${encodeURIComponent(course)}` : ''}`, missingFixture };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

async function protectHosted(context, mode, theme, held) {
  let courseFixture;
  let fixtureCoverPath;
  await context.route(`${backendOrigin}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    if (videoFixtureEnabled && mode === 'instructor') {
      const readPrefix = '/storage/v1/object/sign/course-media/';
      if (pathname.startsWith(readPrefix)) {
        const mediaPath = decodeURIComponent(pathname.slice(readPrefix.length));
        const bytes = videoBytes.get(mediaPath);
        if (!bytes) return await route.fulfill({ status: 404, json: { message: 'Fixture media missing.' } });
        if (req.method() === 'POST') {
          videoFixture.readSigns += 1;
          return await route.fulfill({ json: { signedURL: `/object/sign/course-media/${mediaPath}?token=fixture` } });
        }
        if (req.method() === 'GET') {
          videoFixture.reads += 1;
          const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers().range || '');
          const start = range ? Number(range[1]) : 0;
          const end = range && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
          if (start >= bytes.length || end < start) {
            return await route.fulfill({ status: 416, headers: { 'content-range': `bytes */${bytes.length}` } });
          }
          const body = bytes.subarray(start, end + 1);
          const status = range ? 206 : 200;
          videoFixture.lastReadStatus = status;
          videoFixture.lastReadBytes = body.length;
          return await route.fulfill({ status, body, headers: {
            'content-type': 'video/webm', 'content-length': String(body.length),
            'access-control-allow-origin': '*', 'accept-ranges': 'bytes',
            ...(range ? { 'content-range': `bytes ${start}-${end}/${bytes.length}` } : {}),
          } }).catch(() => undefined);
        }
      }
      const prefix = '/storage/v1/object/upload/sign/course-media/';
      if (pathname.startsWith(prefix)) {
        const mediaPath = decodeURIComponent(pathname.slice(prefix.length));
        const parts = mediaPath.split('/');
        const allowed = parts.length === 4 && parts[0] === 'courses' && parts[1] === course &&
          revisionFixture.hasSavedLesson(parts[2]);
        if (!allowed) return await route.fulfill({ status: 403, json: { message: 'Fixture path denied.' } });
        if (req.method() === 'POST') {
          videoFixture.signs += 1;
          return await route.fulfill({ json: { url: `/object/upload/sign/course-media/${mediaPath}?token=fixture` } });
        }
        if (req.method() === 'PUT') {
          videoFixture.puts += 1;
          if (videoFixture.puts === 1) {
            await new Promise((resolve) => {
              const finish = (request) => {
                if (request === req) { videoFixture.cancelled += 1; context.off('requestfailed', finish); resolve(); }
              };
              context.on('requestfailed', finish);
              setTimeout(() => { context.off('requestfailed', finish); resolve(); }, 10000);
            });
            return await route.abort().catch(() => undefined);
          }
          const body = req.postDataBuffer();
          if (!body?.length) return await route.fulfill({ status: 400, json: { message: 'Fixture upload empty.' } });
          videoBytes.set(mediaPath, body);
          videoFixture.uploadedBytes = body.length;
          videoFixture.completed += 1;
          return await route.fulfill({ status: 200, json: { Key: `course-media/${mediaPath}` } }).catch(() => undefined);
        }
      }
    }
    if (coverFixtureEnabled && mode === 'admin') {
      if (pathname === '/rest/v1/courses' && url.searchParams.get('id') === `eq.${course}`) {
        try {
          if (req.method() === 'GET') {
            if (courseFixture) return await route.fulfill({ json: [courseFixture] });
            const response = await route.fetch({ maxRedirects: 0 });
            if (response.ok()) {
              const data = await response.json();
              const row = Array.isArray(data) ? data[0] : data;
              if (row) {
                courseFixture = { ...row, published: false, review_status: 'draft', cover_key: null };
                return await route.fulfill({ response, json: Array.isArray(data) ? [courseFixture] : courseFixture });
              }
            }
            return await route.fulfill({ response });
          }
          if (req.method() === 'PATCH' && courseFixture && fixtureCoverPath &&
              req.postDataJSON()?.cover_key === fixtureCoverPath) {
            courseFixture = { ...courseFixture, ...req.postDataJSON() };
            return await route.fulfill({ json: courseFixture });
          }
        } catch {
          return await route.abort().catch(() => undefined);
        }
      }
      const coverPrefix = `/storage/v1/object/course-covers/courses/${course}/covers/`;
      if (req.method() === 'POST' && pathname.startsWith(coverPrefix)) {
        fixtureCoverPath = pathname.slice('/storage/v1/object/course-covers/'.length);
        return await route.fulfill({ json: { Key: `course-covers/${fixtureCoverPath}` } }).catch(() => undefined);
      }
    }
    const rpc = pathname.startsWith('/rest/v1/rpc/') ? pathname.split('/').at(-1) : null;
    if (revisionFixture && req.method() === 'POST' && rpc?.includes('course_revision')) {
      const response = revisionFixture(rpc, req.postDataJSON() ?? {}, mode);
      if (response) {
        await route.fulfill(response).catch(() => undefined);
        return;
      }
    }
    const settingsRead = pathname === '/rest/v1/user_settings' && url.searchParams.has('profile_id');
    const instructorProfile = mode === 'instructor' && pathname === '/rest/v1/profiles' &&
      url.searchParams.has('id') && url.searchParams.get('select')?.split(',').includes('role');
    if (req.method() === 'GET' && (settingsRead || instructorProfile)) {
      try {
        const response = await route.fetch({ maxRedirects: 0 });
        if (!response.ok()) {
          await route.fulfill({ response });
          return;
        }
        const data = await response.json();
        const patch = (row) => settingsRead ? { ...row, theme_preference: theme } : { ...row, role: 'instructor' };
        await route.fulfill({ response, json: Array.isArray(data) ? data.map(patch) : data ? patch(data) : data });
      } catch {
        // Playwright includes authentication headers in raw request errors.
        // A context closed while a request was in flight may also reject abort.
        await route.abort().catch(() => undefined);
      }
      return;
    }
    const readable = ['GET', 'HEAD', 'OPTIONS'].includes(req.method());
    const tokenExchange = req.method() === 'POST' && pathname === '/auth/v1/token';
    const rpcRead = req.method() === 'POST' && pathname.startsWith('/rest/v1/rpc/') &&
      safeReadRpc.has(pathname.split('/').at(-1));
    const storageSign = req.method() === 'POST' && pathname.startsWith('/storage/v1/object/sign/');
    if (readable || tokenExchange || rpcRead || storageSign) {
      await route.continue().catch(() => undefined);
      return;
    }
    held.add(pathname.startsWith('/rest/v1/rpc/') ? pathname.split('/').at(-1) : pathname.split('/').slice(0, 4).join('/'));
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Hosted writes are disabled for this screen audit.' }),
    }).catch(() => undefined);
  });
}

async function signIn(page, mode) {
  if (mode === 'public') return;
  const account = mode === 'admin' ? 'ADMIN' : 'STUDENT';
  const email = env[`BEUN_QA_${account}_EMAIL`];
  const password = env[`BEUN_QA_${account}_PASSWORD`];
  if (!email || !password) throw new Error(`Missing QA credentials for ${mode}`);
  await page.goto(new URL('/login', web).href, { timeout: 120000, waitUntil: 'domcontentloaded' });
  await page.getByLabel('E-posta', { exact: true }).fill(email, { timeout: 90000 });
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 20000 });
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click();
  await page.waitForURL(/\/(home|studio|complete-name)(?:[/?#]|$)/, { timeout: 40000 });
  return new URL(page.url()).pathname;
}

async function inspect(page, item, mode, theme, guard, issues) {
  issues.clear();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL(item.href, web).href, { timeout: 120000, waitUntil: 'domcontentloaded' });
  await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 15000 });
  await page.waitForFunction(() => document.body.innerText.trim().length > 10 &&
    !/^(Oturum|Hesap) denetleniyor/.test(document.body.innerText.trim()), undefined, { timeout: 20000 });
  await page.waitForTimeout(900);
  const skeletonIds = ['home-loading-skeleton', 'course-loading-skeleton', 'lesson-loading-skeleton',
    'explore-loading-skeleton', 'my-learning-loading-skeleton', 'profile-loading-skeleton',
    'notifications-loading-skeleton', 'stats-loading-skeleton', 'admin-analytics-loading-skeleton',
    'editor-loading-skeleton', 'list-loading-skeleton', 'studio-course-loading-skeleton',
    'saved-loading-skeleton', 'search-loading-skeleton', 'curriculum-loading-skeleton',
    'home-bootstrap-skeleton', 'course-preview-loading'];
  if (waitSkeleton) {
    await page.waitForFunction((ids) => !ids.some((id) => [...document.querySelectorAll('[data-testid]')]
      .some((element) => element.getAttribute('data-testid') === id && element.getClientRects().length > 0)),
    skeletonIds, { timeout: 8000 }).catch(() => undefined);
  }
  const skeletonVisible = await page.evaluate((ids) => ids.filter((id) => [...document.querySelectorAll('[data-testid]')]
    .some((element) => element.getAttribute('data-testid') === id && element.getClientRects().length > 0)), skeletonIds);
  const content = await page.locator('body').innerText();
  const result = {
    ...item, mode, theme, actual: new URL(page.url()).pathname,
    status: 'RENDERED',
    headingCount: await page.getByRole('heading').count(),
    bodyLength: content.length,
    skeletonVisible,
    navigationTiming: await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      return navigation ? { domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd) } : null;
    }),
    overflow: [],
  };
  if (guard) {
    result.status = /yalnızca (?:yetkili yöneticilere|eğitmen ve yönetici|eğitmen hesaplarına)|Giriş gerekli/.test(content)
      ? 'GUARD_PASS' : 'GUARD_FAILED';
  } else if (await page.getByTestId('protected-scene-boundary').count()) {
    result.status = 'AUTH_BLOCKED';
  } else if (result.actual !== new URL(item.href, web).pathname) {
    result.status = redirects.has(item.route) ? 'REDIRECT' : 'UNEXPECTED_REDIRECT';
  } else if (/^Bir hata oluştu\b/.test(content.trim())) {
    result.status = 'FAILED';
  } else if (item.route === 'studio' && !(await page.getByTestId(`${mode}-workspace-screen`).count())) {
    result.status = 'FAILED';
  } else if (item.missingFixture || /bulunamadı|yapılandırılmadı|erişilemiyor|Henüz yayımlanmış belge yok|gerekli veriler yüklenemedi/i.test(content)) {
    result.status = 'EMPTY_OR_FIXTURE_NEEDED';
  }
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(80);
    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
    if (overflow > 1) result.overflow.push({ width, overflow });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const includeTargets = axeTargets && ['dev/gallery', 'dev/glass-lab'].includes(item.route);
  if (captureAll || axeAll || includeTargets || (capture.has(item.route) && !guard)) {
    const name = `${mode}-${theme}-${item.route.replace(/[^a-z0-9]+/gi, '-')}.png`;
    await page.screenshot({ path: path.join(out, namedOutput(name)), fullPage, timeout: 15000 });
    result.screenshot = namedOutput(name);
    if (axePath && (axeAll || includeTargets || (capture.has(item.route) && !guard))) {
      await page.addScriptTag({ path: axePath });
      result.axe = await page.evaluate(async (withTargets) => {
        const tags = ['wcag2a', 'wcag2aa', 'wcag21aa'];
        if (window.axe.getRules().some((rule) => rule.tags.includes('wcag22aa'))) tags.push('wcag22aa');
        const { violations } = await window.axe.run({ runOnly: tags });
        const knownTestIds = new Set(['glass-lab-screen', 'glass-lab-status-badge', 'glass-lab-stage',
          'glass-lab-pattern', 'glass-lab-lens', 'glass-lab-toggle-fallback']);
        const knownChecks = new Set(['aria-required-attr', 'aria-valid-attr-value', 'aria-allowed-attr',
          'aria-required-children', 'aria-required-parent', 'aria-valid-attr', 'aria-roles']);
        return violations.map(({ id, impact, nodes }) => ({
          id, impact, nodes: nodes.length,
          ...(withTargets ? { targets: nodes.slice(0, 10).map((node) => {
            const selector = node.target.find((part) => typeof part === 'string');
            let element = null;
            try { if (selector) element = document.querySelector(selector); } catch { /* Unsupported selector. */ }
            const role = element?.getAttribute('role');
            const ancestor = element?.closest('[data-testid]');
            const testId = ancestor?.getAttribute('data-testid');
            return {
              path: node.target.filter((part) => typeof part === 'string')
                .map((part) => part.replace(/\[[^\]]*\]/g, '').replace(/[^a-zA-Z0-9_#.:>+~ -]/g, '').slice(0, 200))
                .filter(Boolean),
              role: role && /^[a-z-]{1,40}$/.test(role) ? role : null,
              testId: testId && /^[A-Za-z0-9-]{1,60}$/.test(testId) && knownTestIds.has(testId) ? testId : null,
              checks: [...node.any, ...node.all, ...node.none].map((check) => check.id).filter((check) => knownChecks.has(check)),
            };
          }) } : {}),
        }));
      }, includeTargets);
    }
  }
  result.browserIssues = [...issues];
  return result;
}

async function interactions(page, mode) {
  const steps = [];
  let stage = null;
  async function visit(pathname, screen) {
    await page.goto(new URL(pathname, web).href, { waitUntil: 'domcontentloaded' });
    await page.getByTestId(screen).waitFor({ timeout: 20000 });
    await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 15000 });
  }
  async function step(name, run) {
    try {
      await run();
      steps.push({ name, status: 'PASS' });
    } catch (error) {
      const failure = { name, status: 'FAILED', ...(stage ? { stage } : {}), error: diagnosticError(error) };
      if (stage?.startsWith('video-preview-')) {
        failure.mediaDiagnostic = await page.locator('video').evaluateAll((videos) => videos.map((video) => ({
          readyState: video.readyState, networkState: video.networkState, errorCode: video.error?.code ?? null,
          currentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
          duration: Number.isFinite(video.duration) ? video.duration : null, paused: video.paused,
        }))).catch(() => []);
      }
      if (name === 'unauthenticated-home-guard') {
        failure.guardDiagnostic = {
          pathname: new URL(page.url()).pathname,
          guardVisible: await page.getByTestId('protected-scene-boundary').isVisible().catch(() => false),
          buttonCount: await page.getByRole('button').count().catch(() => -1),
        };
      }
      steps.push(failure);
    }
  }

  if (mode === 'public') {
    await step('login-to-registration', async () => {
      await visit('/login', 'login-screen');
      await page.getByText('Hesap oluştur', { exact: true }).click();
      await page.waitForURL(/\/register$/, { timeout: 10000 });
      await page.getByLabel('Ad', { exact: true }).waitFor();
      await page.getByLabel('Soyad', { exact: true }).waitFor();
    });
    await step('unauthenticated-home-guard', async () => {
      stage = 'guard-navigate';
      await visit('/home', 'protected-scene-boundary');
      stage = 'guard-login-button';
      await page.getByRole('button', { name: 'Giriş ekranına git' }).click();
      stage = 'guard-login-route';
      await page.waitForURL(/\/login$/, { timeout: 10000 });
    });
  } else if (mode === 'user') {
    await step('five-tabs-search-and-open-course', async () => {
      await visit('/home', 'beun-tab-bar');
      for (const name of ['home', 'explore', 'my-learning', 'saved', 'search']) {
        await page.getByTestId(`tab-item-${name}`).waitFor();
      }
      await page.getByTestId('tab-item-search').click();
      await page.getByTestId('search-input').fill('Linux');
      await page.getByTestId(`search-result-${course}`).click({ timeout: 15000 });
      await page.getByTestId('course-detail-screen').waitFor({ timeout: 10000 });
    });
    await step('quiz-history-and-direct-result', async () => {
      await visit('/quiz-history', 'quiz-history-screen');
      await page.getByTestId(/^quiz-history-item-/).first().click({ timeout: 15000 });
      await page.getByTestId('quiz-result-verified').waitFor({ timeout: 15000 });
      const history = new URL(page.url());
      const quizId = history.searchParams.get('quizId');
      const attemptId = history.pathname.split('/').at(-1);
      if (!quizId || !attemptId) throw new Error('Quiz history is missing receipt parameters.');
      const result = new URL(`/quiz/${encodeURIComponent(quizId)}/result`, web);
      result.searchParams.set('clientAttemptId', decodeURIComponent(attemptId));
      await page.goto(result.href, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('quiz-result-verified').waitFor({ timeout: 15000 });
    });
  } else if (mode === 'admin') {
    await step('admin-dashboard-opens-review', async () => {
      await visit('/studio', 'admin-workspace-screen');
      await page.getByTestId('studio-open-review').click();
      await page.waitForURL(/\/studio\/review$/, { timeout: 10000 });
    });
    if (revisionFixture) await step('approve-and-publish-revision-fixture', async () => {
      stage = 'open-review-queue';
      await visit('/studio/revision-reviews', 'studio-revision-review-queue');
      stage = 'open-submitted-revision';
      await page.getByText('Revised curriculum', { exact: true }).click({ timeout: 10000 });
      stage = 'approve-and-publish';
      await page.getByRole('button', { name: 'Onayla', exact: true }).waitFor({ timeout: 10000 });
      await page.screenshot({ path: path.join(out, namedOutput('admin-revision-review.png')), fullPage });
      await page.getByRole('button', { name: 'Onayla', exact: true }).click();
      await page.getByRole('button', { name: 'Revizyonu Yayınla' }).click();
      await page.getByTestId('confirm-publish-course-revision').click();
      stage = 'verify-published';
      await page.getByText('Yayında', { exact: true }).waitFor();
    });
    if (coverFixtureEnabled) await step('select-upload-and-save-cover-fixture', async () => {
      await visit(`/studio/${course}`, 'studio-course-editor');
      const chooser = page.waitForEvent('filechooser', { timeout: 10000 });
      await page.getByTestId('studio-course-cover-pick').click();
      await (await chooser).setFiles({
        name: 'cover-audit.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jNTsAAAAASUVORK5CYII=', 'base64'),
      });
      await page.getByRole('button', { name: 'Kapağı değiştir', exact: true }).waitFor({ timeout: 10000 });
      const saved = page.waitForResponse((res) => res.request().method() === 'PATCH' &&
        new URL(res.url()).pathname === '/rest/v1/courses' && res.ok(), { timeout: 10000 });
      await page.getByRole('button', { name: 'Değişiklikleri Kaydet', exact: true }).click();
      await saved;
    });
  } else if (mode === 'instructor') {
    await step('instructor-dashboard-opens-content', async () => {
      await visit('/studio', 'instructor-workspace-screen');
      await page.getByText('İçerik', { exact: true }).click();
      await page.getByTestId('instructor-content-screen').waitFor({ timeout: 10000 });
    });
    if (revisionFixture) await step('edit-save-submit-revision-fixture', async () => {
      stage = 'open-revision-draft';
      await visit(`/studio/${course}/revision`, 'studio-course-revision');
      await page.getByTestId('open-revision-draft').click();
      await page.getByTestId('course-revision-title').waitFor({ timeout: 10000 });
      await page.screenshot({ path: path.join(out, namedOutput('instructor-revision-editor.png')), fullPage });
      stage = 'add-module-and-lesson';
      await page.getByText('Müfredat', { exact: true }).click();
      await page.getByTestId('revision-add-module').waitFor({ timeout: 10000 });
      await page.screenshot({ path: path.join(out, namedOutput('instructor-revision-curriculum.png')), fullPage });
      const assertRevisionTabsFit = async (width) => {
        await page.setViewportSize({ width, height: 844 });
        await page.getByTestId('revision-editor-tabs').waitFor({ timeout: 10000 });
        for (const label of ['Eğitim', 'Müfredat', 'Sınavlar', 'Projeler']) {
          const text = page.getByText(label, { exact: true });
          const lineCount = await text.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).length;
          });
          if (lineCount !== 1) throw new Error(`Revision tab label layout failed at ${width}px.`);
        }
        await page.screenshot({ path: path.join(out, namedOutput(`instructor-revision-tabs-${width}.png`)), fullPage });
      };
      stage = 'verify-compact-tab-labels';
      await assertRevisionTabsFit(320);
      await assertRevisionTabsFit(390);
      await page.setViewportSize({ width: 390, height: 844 });
      const moduleCount = await page.getByText(/^Modül \d+$/).count();
      await page.getByTestId('revision-add-module').click();
      await page.getByText(/^Modül \d+$/).nth(moduleCount).waitFor({ timeout: 10000 });
      const lessonAddButtons = page.locator('[data-testid^="revision-add-lesson-"]');
      const lessonAddCount = await lessonAddButtons.count();
      if (!lessonAddCount) throw new Error('Revision editor has no module lesson controls after adding a module.');
      const lessonCount = await page.getByText('Yeni ders', { exact: true }).count();
      await lessonAddButtons.last().click();
      await page.getByText(/Yeni ders/).nth(lessonCount).waitFor({ timeout: 10000 });
      await page.getByText('Ders düzenle', { exact: true }).waitFor({ timeout: 10000 });
      await page.getByText('Video yüklemek için önce “Taslağı Kaydet” seçeneğini kullanın.', { exact: true }).waitFor({ timeout: 10000 });
      const uploadButton = page.getByRole('button', { name: 'Video yükle', exact: true });
      if (!(await uploadButton.isDisabled())) throw new Error('New lesson upload control should be disabled until draft save.');

      stage = 'add-quiz-and-final';
      await page.getByText('Sınavlar', { exact: true }).click();
      await page.getByTestId('revision-add-quiz').waitFor({ timeout: 10000 });
      const quizCount = await page.getByText('Quiz adı', { exact: true }).count();
      await page.getByTestId('revision-add-quiz').click();
      await page.getByText('Quiz adı', { exact: true }).nth(quizCount).waitFor({ timeout: 10000 });
      await page.getByTestId('revision-add-final').waitFor({ timeout: 10000 });
      await page.getByTestId('revision-add-final').click();
      await page.getByText('Final adı', { exact: true }).waitFor({ timeout: 10000 });

      stage = 'add-project';
      await page.getByText('Projeler', { exact: true }).click();
      const projectCount = await page.getByText('Mini proje', { exact: true }).count();
      await page.getByTestId('revision-add-project').click();
      await page.getByText('Mini proje', { exact: true }).nth(projectCount).waitFor({ timeout: 10000 });
      stage = 'save-and-submit-revision';
      await page.getByText('Eğitim', { exact: true }).click();
      await page.getByTestId('course-revision-title').fill('Revised curriculum', { timeout: 10000 });
      await page.getByTestId('save-revision-draft').click();
      stage = 'verify-saved-lesson-upload-control';
      await page.getByText('Müfredat', { exact: true }).click();
      await page.getByRole('button', { name: 'Video yükle', exact: true }).waitFor({ timeout: 10000 });
      if (await page.getByRole('button', { name: 'Video yükle', exact: true }).isDisabled()) {
        throw new Error('Saved lesson upload control should be enabled.');
      }
      if (videoFixtureEnabled) {
        stage = 'video-upload-cancel-and-retry';
        // Original 64x64, eight-frame VP9 fixture, generated locally for this isolated audit.
        const encodedVideo = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHLTbuMU6uEElTDZ1OsggEc7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpSrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDAWVK5rzK4BAAAAAAAAQ9eBAXPFiKu+9NauXSXunIEAIrWcg3VuZIiBAIaFVl9WUDmDgQEj44OEB3NZQOCUsIFAuoFAmoECVbCIVbeBAlW4gQISVMNn2nNzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjEuMS4xMDBzc7VjwItjxYirvvTWrl0l7mfIpEWjh0VOQ09ERVJEh5dMYXZjNjEuMy4xMDAgbGlidnB4LXZwOR9DtnVElueBAKNA5YEAAICCSYNCAAPwA/YAOCQcGEoAAJB2qSvtnDxQgAB+TX//+Fxf67P7bkEaRVCf/ynPlIjeWL/WpQVe/c/r3TgMc9V52f//boOMeY0rLB8qfoKMZwjIQMDMSC+J+4Z///8r/r7Ak4Ox2pyIt///5gmtKNvFO41e/tz/qvxbI82xVfHhvVVuHVT82DVCFNri5H4r7I6lTNTNjGLr///ecoQO4DRUovSkvyWSSg1vYAiV9QfhZmhwZ6604R+uKxYRDE5SceRZ/LBCUVomQhzsaz8zfPgx6PMLXmoHpuIq21V/jgVc+ACjQJyBAH0AhgBAkvCRQAAAFHBx4AAAf9GBE/tSX/kvq+scoTD+095lhTZBURv2HyCFZ9S6G/yuG5Q6+xReooJF27gLspTeVOyNtgduxV9Z9l7K3cisVu9mxfYdAgN33Ym1dZtLzSs+UAOy0jCNxQoSxd85br2/9qs27Bpux2/hz7/RKJE19U64iXj6tAAMgJ3GyfR+1gNwgJEKjBULwACjQKeBAPoAhgBAkvEBO4AADHAAAH+mf7TD3NFPmPgziTDYhwUZcrli8JIdxCzDF3rj8Wic2O5PS3F5ClXey1weuu08qxh2Mn9R9JFBuBSmqEMJE6X3bY35LYkhDiA1sCglYWNZ88c6sGQ6oZ09EL0SGetIvjSIUF8wcOH9fdd94DtTtxGdIhB33EyGOrmXq6fZCALD3Yzwd86XhTCYivitWyoiyQ7kjwfAAKPigQF3AIYAQJLxAUAAAAxwAAB/dj/PwPhQJiEz/vdR/B0n40ugQIIxiTbn9ntFex/IbiDJoUMP8VifZ//nPJDW/TSKMrP9+n/4CvrB+y+vp/isE8SNnKU5kSwCxN0cBQiwAACjQJqBAfQAhgBAkvARNQAADHAAAH5MH8m7ghvRA/W91b+tVcb9cERgT0f4bgDsc2kFNnVVUggBVcchxLvFzE771sooRc0tScPFn0KSqwcgZ/LjjHSleV5h5OV73f8e86Qzm23nrAgCeEU9Tvf6y6rcUra/LimS7tJT/GXG1iuOL4zJBDjsTqmn1I01Ys+wEwDPszZSBLeFAZX/7zwAo+2BAnEAhgBAkvERQAAADHAAAH4r+kD/If/ULTmGOgDBcpP4ooEO9JrnkksdvZuXyd0PqwD/LmG+QQCn5nv5jj05QMRSQ6yG/Z8S6rIlglEl8xj2Nxc7nWt5pAHn4Ahsw7p30aldVwnw4K4ig7AAo0CIgQLuAIYAQJLwcTuAACR2qQ4T0k0AAAB+sH8BcYd2d5m4Bfokfk6ielp1k6SqrKh1whk4Maw2tgcBL+fu2+icPHGnWv1drfymKkGmZf7Qp2aHgOev8ko0BesrjeFTL8eGCNACnQ521v/pLhqKwkrgEqDu5eHmWSeTKeST+F3AejZfrMTlGD7AAKPlgQNrAIYAQJLxMUAAAAxgAAB2nXAf//+rw////EAfo0iTCw1HJML/3DBoux01WYGbuMFpOx7IzxZY1mh9igGfwPWJojCYbF+8GsFbPyMakxD7l9cLTaOtt6/PnQCLaJ9hlgNj9AA=';
        const selectVideo = async () => {
          const chooser = page.waitForEvent('filechooser', { timeout: 10000 });
          await page.getByRole('button', { name: 'Video yükle', exact: true }).click();
          await (await chooser).setFiles({ name: 'fixture.webm', mimeType: 'video/webm', buffer: Buffer.from(encodedVideo, 'base64') });
        };
        stage = 'video-first-picker';
        const firstPut = page.waitForRequest((request) => request.method() === 'PUT' && new URL(request.url()).pathname.includes('/object/upload/sign/course-media/'));
        await selectVideo();
        await firstPut;
        stage = 'video-first-put-cancel';
        const aborted = page.waitForEvent('requestfailed', { predicate: (request) => request.method() === 'PUT' &&
          new URL(request.url()).pathname.includes('/object/upload/sign/course-media/'), timeout: 10000 });
        await page.getByRole('button', { name: 'İptal', exact: true }).click();
        await aborted;
        stage = 'video-retry-picker';
        const uploaded = page.waitForResponse((response) => response.request().method() === 'PUT' &&
          new URL(response.url()).pathname.includes('/object/upload/sign/course-media/') && response.ok(), { timeout: 10000 });
        await selectVideo();
        await uploaded;
        stage = 'video-retry-render';
        try {
          await page.waitForFunction(() => [...document.querySelectorAll('input')].some((input) =>
            input.value.startsWith('storage://course-media/')), null, { timeout: 10000 });
        } catch (error) {
          const inputCount = await page.locator('input').count().catch(() => -1);
          const mediaCount = await page.locator('input').evaluateAll((inputs) => inputs.filter((input) =>
            input.value.startsWith('storage://course-media/')).length).catch(() => -1);
          stage = `video-retry-render-inputs-${inputCount}-media-${mediaCount}`;
          throw error;
        }
        stage = 'video-preview-playback';
        if (videoFixture.readSigns || videoFixture.reads) throw new Error('Preview loaded before request.');
        await page.getByRole('button', { name: 'Videoyu önizle', exact: true }).click();
        stage = 'video-preview-element';
        const video = page.getByTestId('revision-video-preview').locator('video');
        await video.waitFor({ timeout: 10000 });
        stage = 'video-preview-play-button';
        await page.getByTestId('video-play-pause-btn').click();
        stage = 'video-preview-time-advance';
        await page.waitForFunction(() => [...document.querySelectorAll('video')].some((element) =>
          element.currentTime > 0), null, { timeout: 10000 });
        if (videoFixture.readSigns !== 1 || videoFixture.reads < 1 || videoFixture.lastReadStatus !== 206) throw new Error('Fixture preview did not read uploaded media.');
        await page.getByRole('button', { name: 'Video önizlemesini kapat', exact: true }).click();
        stage = 'video-draft-save';
        const savedVideo = page.waitForResponse((response) => response.request().method() === 'POST' &&
          new URL(response.url()).pathname.endsWith('/api_save_course_revision_draft') && response.ok(), { timeout: 10000 });
        await page.getByTestId('save-revision-draft').click();
        await savedVideo;
        stage = 'video-persisted-check';
        const blocks = revisionFixture.snapshot().blocks.filter((block) => block.type === 'video');
        if (blocks.length !== 1 || blocks[0].payload_json?.uri !== blocks[0].payload_json?.url ||
            !blocks[0].payload_json?.uri?.startsWith('storage://course-media/') || videoFixture.completed !== 1 || videoFixture.signs !== 2 || videoFixture.puts !== 2 || videoFixture.cancelled !== 1) {
          stage = `video-persisted-check-count-${blocks.length}-matched-${Boolean(blocks[0]?.payload_json?.uri && blocks[0].payload_json.uri === blocks[0].payload_json.url)}-stored-${Boolean(blocks[0]?.payload_json?.uri?.startsWith('storage://course-media/'))}`;
          throw new Error('Video fixture saved reference mismatch.');
        }
      }
      await page.getByText('Eğitim', { exact: true }).click();
      await page.getByTestId('submit-revision-draft').click();
      stage = 'verify-submitted';
      await page.getByText('İnceleme bekliyor', { exact: true }).waitFor({ timeout: 10000 });
    });
  }
  return steps;
}

async function audit(browser, mode, theme, routes) {
  const context = await browser.newContext({ colorScheme: theme, reducedMotion, serviceWorkers: 'block' });
  const held = new Set();
  const issues = new Set();
  const report = { mode, theme, routes: [], blockedWrites: [], revisionFixture: Boolean(revisionFixture), coverFixture: coverFixtureEnabled, videoFixture: videoFixtureEnabled, browser: browserName, reducedMotion, fullPage, captureAll, axeAll, axeTargets, waitSkeleton };
  await context.addInitScript((value) => localStorage.setItem('beun.theme.preference.v1', value), theme);
  await protectHosted(context, mode, theme, held);
  const page = await context.newPage();
  page.on('pageerror', (error) => issues.add(`pageerror:${diagnosticError(error)}`));
  page.on('console', (event) => {
    if (event.type() === 'error') issues.add(`console-error:${event.location().lineNumber ?? 'unknown'}`);
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === backendOrigin && response.status() >= 400) {
      issues.add(`backend:${url.pathname.split('/').at(-1)}:${response.status()}`);
    }
  });
  try {
    report.landing = await signIn(page, mode);
    for (const { item, guard } of routes) {
      try {
        let target = item;
        if (item.route === 'quiz-history/[attemptId]' && item.missingFixture) {
          await page.goto(new URL('/quiz-history', web).href, { waitUntil: 'domcontentloaded' });
          const row = page.getByTestId(/^quiz-history-item-/).first();
          if (await row.waitFor({ timeout: 7500 }).then(() => true, () => false)) {
            await page.getByTestId('brand-intro').waitFor({ state: 'hidden', timeout: 10000 });
            await row.click();
            await page.waitForURL(/\/quiz-history\/[^/]+$/, { timeout: 10000 });
            const url = new URL(page.url());
            target = { ...item, href: url.pathname + url.search, missingFixture: false };
          }
        }
        const result = await inspect(page, target, mode, theme, guard, issues);
        report.routes.push(result);
        console.log(mode, theme, result.status, item.route || '/', result.overflow.length || '');
      } catch (error) {
        const diagnostic = diagnosticError(error);
        const failed = { ...item, mode, theme, status: 'FAILED', error: diagnostic, browserIssues: [...issues] };
        if (captureAll) {
          const name = namedOutput(`${mode}-${theme}-${item.route.replace(/[^a-z0-9]+/gi, '-')}.png`);
          try { await page.screenshot({ path: path.join(out, name), fullPage, timeout: 15000 }); failed.screenshot = name; } catch { /* Preserve the route failure if capture also fails. */ }
        }
        report.routes.push(failed);
        console.log(mode, theme, 'FAILED', item.route || '/', diagnostic);
      }
    }
    if (process.env.BEUN_AUDIT_INTERACTIONS === '1') report.interactions = await interactions(page, mode);
  } catch (error) {
    report.loginFailed = diagnosticError(error);
    console.log(mode, theme, 'LOGIN_FAILED', report.loginFailed);
  } finally {
    report.blockedWrites = [...held];
    if (videoFixtureEnabled) report.videoFixtureCounts = { ...videoFixture };
    fs.writeFileSync(path.join(out, namedOutput(`${mode}-${theme}.json`)), JSON.stringify(report, null, 2));
    await context.close();
  }
  return report;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await resolvePlaywright()[browserName].launch(browserName === 'chromium' ? { channel: 'chrome', headless: true } : { headless: true });
  try {
    const all = inventory();
    const selected = modes.length ? modes : ['public', 'user', 'admin', 'instructor'];
    const jobs = selected.flatMap((mode) => themes.map((theme) => {
      const routes = all.flatMap((item) => {
        if (routeFilter.size && !routeFilter.has(item.route)) return [];
        const guard = (mode === 'user' || mode === 'instructor') && ['studio/users', 'studio/revision-reviews'].includes(item.route) ||
          mode === 'admin' && item.route === 'studio/content';
        if (guard || item.role === mode || (mode === 'instructor' && instructorScreens.has(item.route))) {
          return [{ item, guard }];
        }
        return [];
      });
      return () => audit(browser, mode, theme, routes);
    }));
    const results = [];
    // The revision fixture shares one in-memory draft between the instructor and admin sessions.
    if (revisionFixture) {
      for (const job of jobs) results.push(await job());
    } else {
      results.push(...await Promise.all(jobs.map((job) => job())));
    }
    if (results.some((result) => result.loginFailed || result.interactions?.some((step) => step.status === 'FAILED') ||
      result.routes.some((route) => ['FAILED', 'GUARD_FAILED', 'AUTH_BLOCKED', 'UNEXPECTED_REDIRECT'].includes(route.status) || route.overflow.length))) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

void main().catch((error) => { console.error(diagnosticError(error)); process.exitCode = 1; });
