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
  const content = await page.locator('body').innerText();
  const result = {
    ...item, mode, theme, actual: new URL(page.url()).pathname,
    status: 'RENDERED',
    headingCount: await page.getByRole('heading').count(),
    bodyLength: content.length,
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
  if (capture.has(item.route) && !guard) {
    const name = `${mode}-${theme}-${item.route.replace(/[^a-z0-9]+/gi, '-')}.png`;
    await page.screenshot({ path: path.join(out, name), timeout: 15000 });
    result.screenshot = name;
    if (axePath) {
      await page.addScriptTag({ path: axePath });
      result.axe = await page.evaluate(async () => {
        const { violations } = await window.axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
        return violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.length }));
      });
    }
  }
  result.browserIssues = [...issues];
  return result;
}

async function interactions(page, mode) {
  const steps = [];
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
    steps.push({ name, status: 'FAILED', error: diagnosticError(error) });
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
      await visit('/home', 'protected-scene-boundary');
      await page.getByRole('button', { name: 'Giriş ekranına git' }).click();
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
      await visit('/studio/revision-reviews', 'studio-revision-review-queue');
      await page.getByText('Revised curriculum', { exact: true }).click({ timeout: 10000 });
      await page.getByRole('button', { name: 'Onayla', exact: true }).click();
      await page.getByRole('button', { name: 'Revizyonu Yayınla' }).click();
      await page.getByTestId('confirm-publish-course-revision').click();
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
      await visit(`/studio/${course}/revision`, 'studio-course-revision');
      await page.getByTestId('open-revision-draft').click();
      await page.getByTestId('course-revision-title').fill('Revised curriculum', { timeout: 10000 });
      await page.getByTestId('save-revision-draft').click();
      await page.getByTestId('submit-revision-draft').click();
      await page.getByText('İnceleme bekliyor', { exact: true }).waitFor({ timeout: 10000 });
    });
  }
  return steps;
}

async function audit(browser, mode, theme, routes) {
  const context = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const held = new Set();
  const issues = new Set();
  const report = { mode, theme, routes: [], blockedWrites: [], revisionFixture: Boolean(revisionFixture), coverFixture: coverFixtureEnabled };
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
        report.routes.push({ ...item, mode, theme, status: 'FAILED', error: diagnostic, browserIssues: [...issues] });
        console.log(mode, theme, 'FAILED', item.route || '/', diagnostic);
      }
    }
    if (process.env.BEUN_AUDIT_INTERACTIONS === '1') report.interactions = await interactions(page, mode);
  } catch (error) {
    report.loginFailed = diagnosticError(error);
    console.log(mode, theme, 'LOGIN_FAILED', report.loginFailed);
  } finally {
    report.blockedWrites = [...held];
    fs.writeFileSync(path.join(out, `${mode}-${theme}.json`), JSON.stringify(report, null, 2));
    await context.close();
  }
  return report;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await resolvePlaywright().chromium.launch({ channel: 'chrome', headless: true });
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
