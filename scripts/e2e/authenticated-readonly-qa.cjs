#!/usr/bin/env node
'use strict';

// Explicitly isolated accounts only. This runner never submits content or changes data.
// Configure BEUN_QA_VERIFIED_ROLES, BEUN_QA_<ROLE>_EMAIL/PASSWORD,
// QA_WEB_ORIGIN (loopback), QA_AUTH_ORIGIN (exact HTTPS origin), and QA_OUTPUT_DIR.
// Verification of account isolation and role is an operator prerequisite, not inferred here.
const fs = require('node:fs');
const path = require('node:path');
const { resolvePlaywright } = require('./playwright-resolver.cjs');

const roles = ['student', 'instructor', 'admin'];
const engines = ['chromium', 'firefox', 'webkit'];
const scenarios = {
  student: ['login', 'support-form-edit', 'help-search'],
  instructor: ['login', 'studio-navigation', 'assigned-course-navigation'],
  admin: ['login', 'invitation-form-toggle', 'user-search-edit', 'review-queue-navigation'],
};
const omitted = {
  student: ['home', 'explore', 'course detail', 'enrollment', 'lesson', 'video', 'progress', 'quiz', 'final', 'wrong answers practice', 'learning paths', 'mini projects', 'profile', 'settings', 'notifications'],
  instructor: ['assigned courses', 'course draft', 'module editor', 'lesson editor', 'block editor', 'cover upload', 'video upload', 'quiz editor', 'final editor', 'mini project editor', 'revision submission'],
  admin: ['user management', 'instructor invitation', 'instructor assignment', 'content review', 'revision approval', 'course publishing', 'announcements', 'support', 'content error reports', 'audit'],
};

function config(env) {
  const verified = new Set((env.BEUN_QA_VERIFIED_ROLES || '').split(',').map((x) => x.trim().toLowerCase()));
  return roles.map((role) => ({
    role,
    verified: verified.has(role),
    email: env[`BEUN_QA_${role.toUpperCase()}_EMAIL`],
    password: env[`BEUN_QA_${role.toUpperCase()}_PASSWORD`],
  }));
}

function allowsRequest(method, urlString, authOrigin, webOrigin, loggingIn) {
  const url = new URL(urlString);
  if (url.origin !== authOrigin && url.origin !== webOrigin) return false;
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  return loggingIn && method === 'POST' && url.origin === authOrigin &&
    url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password';
}

function validateProjectOrigin(authValue, appValue) {
  const parse = (value) => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.origin !== value) throw new Error('invalid origin');
    return url.origin;
  };
  return parse(authValue) === parse(appValue);
}

function appProjectOrigin() {
  const file = path.resolve(__dirname, '..', '..', '.env.local');
  const entries = fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter((line) => /^\s*EXPO_PUBLIC_SUPABASE_URL\s*=/.test(line));
  if (entries.length !== 1) throw new Error('missing or ambiguous project origin');
  const fromFile = entries[0].split('=', 2)[1].trim().replace(/^(["'])(.*)\1$/, '$2');
  if (process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_URL !== fromFile) throw new Error('conflicting project origin');
  return fromFile;
}

async function main() {
  const accounts = config(process.env);
  const results = [];
  const add = (engine, role, scenario, status, detail) => {
    results.push({ engine, role, scenario, status, detail });
    console.log(`${status} ${engine} ${role} ${scenario}: ${detail}`);
  };
  const eligible = accounts.filter((a) => a.verified && a.email && a.password);
  for (const account of accounts) {
    for (const engine of engines) {
      if (!eligible.includes(account)) {
        for (const scenario of scenarios[account.role]) add(engine, account.role, scenario, 'SKIP', 'verified isolated account credentials unavailable');
      }
      for (const scenario of omitted[account.role]) add(engine, account.role, scenario, 'SKIP', 'not exercised; isolated targets or implementation required');
    }
  }
  if (!eligible.length) return { results, status: 'BLOCKED_CREDENTIAL' };

  const web = new URL(process.env.QA_WEB_ORIGIN || '');
  const auth = new URL(process.env.QA_AUTH_ORIGIN || '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(web.hostname) || web.protocol !== 'http:' || web.origin !== process.env.QA_WEB_ORIGIN) throw new Error('QA_WEB_ORIGIN must be an exact loopback HTTP origin');
  if (auth.protocol !== 'https:' || auth.origin !== process.env.QA_AUTH_ORIGIN) throw new Error('QA_AUTH_ORIGIN must be an exact HTTPS origin');
  if (!validateProjectOrigin(process.env.QA_AUTH_ORIGIN, appProjectOrigin())) throw new Error('configured project mismatch');
  const pw = resolvePlaywright();
  for (const engine of engines) {
    const browser = await pw[engine].launch();
    try {
      for (const account of eligible) {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        const blocked = [];
        let loggingIn = true;
        await context.route('**/*', async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const method = request.method();
          if (allowsRequest(method, request.url(), auth.origin, web.origin, loggingIn)) return route.continue();
          blocked.push(`${method} ${url.origin}${url.pathname}`);
          return route.abort();
        });
        const page = await context.newPage();
        try {
          await page.goto(`${web.origin}/login`, { waitUntil: 'domcontentloaded' });
          await page.getByLabel('E-posta', { exact: true }).fill(account.email);
          await page.getByLabel('Parola', { exact: true }).fill(account.password);
          const loginResponse = page.waitForResponse((response) => {
            const url = new URL(response.url());
            return response.request().method() === 'POST' && url.origin === auth.origin && url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password';
          }, { timeout: 45000 });
          await page.getByRole('button', { name: 'Giriş Yap' }).click();
          const response = await loginResponse;
          loggingIn = false;
          if (!response.ok()) throw new Error('authentication rejected');
          const session = await response.json();
          const apiKey = response.request().headers().apikey;
          if (!session.access_token || !session.user?.id || !apiKey) throw new Error('session identity unavailable');
          const profileUrl = new URL('/rest/v1/profiles', auth.origin);
          profileUrl.searchParams.set('id', `eq.${session.user.id}`);
          profileUrl.searchParams.set('select', 'role');
          const profileResponse = await page.request.get(profileUrl.toString(), {
            headers: { apikey: apiKey, authorization: `Bearer ${session.access_token}` },
          });
          const profiles = profileResponse.ok() ? await profileResponse.json() : [];
          const expectedRole = account.role === 'student' ? 'user' : account.role;
          if (!Array.isArray(profiles) || profiles.length !== 1 || profiles[0].role !== expectedRole) throw new Error('server role does not match designated role');
          await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 45000 });
          add(engine, account.role, 'login', 'PASS', 'login succeeded, profile role verified, and navigation left login');
          if (account.role === 'student') {
            await page.goto(`${web.origin}/settings/support`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('support-screen').waitFor();
            const subject = page.getByLabel('Konu');
            await subject.fill('Local QA text');
            if (await subject.inputValue() !== 'Local QA text') throw new Error('support text did not update');
            await subject.fill('');
            add(engine, account.role, 'support-form-edit', 'PASS', 'typed and cleared subject without submitting');
            await page.goto(`${web.origin}/settings/help`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('help-center-screen').waitFor();
            const search = page.getByPlaceholder('Yardım merkezinde ara');
            await search.fill('zzzz-no-match-qa');
            await page.getByText('Sonuç bulunamadı', { exact: true }).waitFor({ state: 'visible' });
            await search.fill('');
            await page.getByText('Sonuç bulunamadı', { exact: true }).waitFor({ state: 'hidden' });
            add(engine, account.role, 'help-search', 'PASS', 'search displayed and cleared the empty result state');
          } else if (account.role === 'admin') {
            await page.goto(`${web.origin}/studio/instructors`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('instructor-invite-toggle').click();
            await page.getByTestId('instructor-invite-form').waitFor({ state: 'visible' });
            await page.getByTestId('instructor-invite-toggle').click();
            await page.getByTestId('instructor-invite-form').waitFor({ state: 'hidden' });
            add(engine, account.role, 'invitation-form-toggle', 'PASS', 'opened and closed form without sending');
            await page.goto(`${web.origin}/studio/users`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('user-management-screen').waitFor();
            const search = page.getByLabel('Kullanıcı ara');
            await search.fill('Local QA text');
            if (await search.inputValue() !== 'Local QA text') throw new Error('user search text did not update');
            await search.fill('');
            add(engine, account.role, 'user-search-edit', 'PASS', 'typed and cleared search without applying it');
            await page.goto(`${web.origin}/studio/review`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('content-review-screen').waitFor();
            await page.getByRole('button', { name: 'Revizyon İncelemeleri' }).click();
            await page.getByTestId('studio-revision-review-queue').waitFor();
            add(engine, account.role, 'review-queue-navigation', 'PASS', 'review button opened the revision queue');
          } else {
            await page.goto(`${web.origin}/studio`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('instructor-workspace-screen').waitFor();
            add(engine, account.role, 'studio-navigation', 'PASS', 'authenticated studio rendered');
            await page.getByLabel('Eğitimlerim', { exact: true }).click();
            await page.getByTestId('studio-screen').waitFor();
            add(engine, account.role, 'assigned-course-navigation', 'PASS', 'workspace link opened the course management screen');
          }
        } catch {
          const done = new Set(results.filter((r) => r.engine === engine && r.role === account.role).map((r) => r.scenario));
          const pending = scenarios[account.role].filter((s) => !done.has(s));
          if (pending.length) add(engine, account.role, pending[0], 'FAIL', 'interaction or expected authenticated state unavailable');
          for (const scenario of pending.slice(1)) add(engine, account.role, scenario, 'SKIP', 'preceding interaction failed');
        } finally {
          if (blocked.length) add(engine, account.role, 'network-write-guard', 'BLOCKED', `${blocked.length} non-read requests prevented`);
          await context.close();
        }
      }
    } finally { await browser.close(); }
  }
  return { results, status: results.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PARTIAL' };
}

if (require.main === module) main().then((report) => {
  if (process.env.QA_OUTPUT_DIR) {
    const out = path.resolve(process.env.QA_OUTPUT_DIR);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'authenticated-readonly-results.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  }
  console.log(`OVERALL ${report.status}`);
  if (report.status === 'FAIL') process.exitCode = 1;
  else if (report.status === 'BLOCKED_CREDENTIAL') process.exitCode = 3;
}).catch(() => { console.error('FATAL invalid configuration or browser launch'); process.exitCode = 2; });

module.exports = { allowsRequest, config, validateProjectOrigin };
