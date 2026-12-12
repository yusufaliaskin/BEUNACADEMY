'use strict';

const path = require('path');

const PW_PATH = process.env.PW_PATH || 'C:\\Users\\yusuf\\Desktop\\BEUN Academy Web\\node_modules\\playwright';
const ORIGIN = process.env.EXPO_WEB_ORIGIN || 'http://localhost:18082';

let pw;
try {
  pw = require(PW_PATH);
} catch (e) {
  console.error(`FATAL: Cannot load Playwright from PW_PATH=${PW_PATH}: ${e.message}`);
  process.exit(2);
}

const { chromium, firefox, webkit } = pw;

const AXE_PATH = 'C:\\Users\\yusuf\\Desktop\\BEUN Academy Web\\node_modules\\@axe-core\\playwright';
let AxeBuilder;
try {
  AxeBuilder = require(AXE_PATH);
} catch (e) {
  console.error(`WARN: Cannot load axe-core from ${AXE_PATH}: ${e.message}`);
  AxeBuilder = null;
}

const GUEST_ROUTES = [
  '/login',
  '/register',
  '/reset-password',
  '/explore',
  '/',
  '/legal/privacy',
  '/legal/terms',
];

const AUTH_ROUTES = [
  '/',
  '/explore',
  '/course/linux-101',
  '/course/linux-101/lesson/1',
  '/my-learning',
  '/profile',
  '/settings',
  '/notifications',
  '/saved',
  '/quiz/practice/linux-101',
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 834, height: 1112 },
];

const results = {
  browsers: {},
  accessibility: [],
  coursePreview: null,
};

async function runBrowserSuite(browserType, browserName) {
  console.log(`\n${'='.repeat(50)}`);
  console.log(`BROWSER: ${browserName.toUpperCase()}`);
  console.log('='.repeat(50));

  const browser = await browserType.launch();
  const browserResult = { routes: [], viewport: [], checks: 0, pass: 0, warn: 0, fail: 0 };

  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      for (const route of GUEST_ROUTES) {
        const check = await testRoute(page, route, vp.name);
        browserResult.routes.push(check);
        browserResult.checks++;
        if (check.status === 'PASS') browserResult.pass++;
        else if (check.status === 'WARN') browserResult.warn++;
        else browserResult.fail++;
      }

      await ctx.close();
    }

    const consoleErrors = [];
    const errorCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const errorPage = await errorCtx.newPage();
    errorPage.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    errorPage.on('pageerror', err => consoleErrors.push(err.message));

    await errorPage.goto(`${ORIGIN}/explore`, { waitUntil: 'networkidle', timeout: 60000 });
    await errorPage.waitForTimeout(3000);

    browserResult.checks++;
    if (consoleErrors.length === 0) {
      browserResult.pass++;
      console.log(`  [${browserName}] Console errors: 0 (PASS)`);
    } else {
      browserResult.warn++;
      console.log(`  [${browserName}] Console errors: ${consoleErrors.length} (WARN)`);
      consoleErrors.slice(0, 3).forEach(e => console.log(`    - ${e.substring(0, 120)}`));
    }

    await errorCtx.close();
  } finally {
    await browser.close();
  }

  console.log(`\n  ${browserName}: ${browserResult.pass}/${browserResult.checks} pass, ${browserResult.warn} warn, ${browserResult.fail} fail`);
  results.browsers[browserName] = browserResult;
  return browserResult;
}

async function testRoute(page, route, viewportName) {
  const url = `${ORIGIN}${route}`;
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(4000);

    const httpStatus = response ? response.status() : 0;
    const bodyText = await page.evaluate(() => document.body.innerText.length);
    const rootEmpty = await page.evaluate(() => {
      const root = document.getElementById('root');
      return root ? root.children.length === 0 : true;
    });

    let status = 'PASS';
    const details = [];

    if (httpStatus !== 200) {
      status = 'FAIL';
      details.push(`http=${httpStatus}`);
    }
    if (rootEmpty) {
      status = 'FAIL';
      details.push('root-empty');
    }
    if (bodyText < 10 && !route.startsWith('/legal')) {
      if (status === 'PASS') status = 'WARN';
      details.push(`bodyText=${bodyText}`);
    }

    const result = {
      route,
      viewport: viewportName,
      status,
      httpStatus,
      bodyText,
      rootEmpty,
      details: details.join(', '),
    };

    const icon = status === 'PASS' ? '✓' : status === 'WARN' ? '⚠' : '✗';
    console.log(`  ${icon} [${viewportName}] ${route} - ${status} (http=${httpStatus}, text=${bodyText}${details.length ? ', ' + details : ''})`);
    return result;
  } catch (err) {
    console.log(`  ✗ [${viewportName}] ${route} - FAIL (${err.message.substring(0, 80)})`);
    return { route, viewport: viewportName, status: 'FAIL', details: err.message.substring(0, 120) };
  }
}

async function runAccessibilityAudit() {
  if (!AxeBuilder) {
    console.log('\naxe-core not available, skipping formal WCAG audit');
    results.accessibility.push({ route: 'axe-core unavailable', status: 'FAIL' });
    return;
  }

  console.log(`\n${'='.repeat(50)}`);
  console.log('ACCESSIBILITY AUDIT (axe-core WCAG 2.0 AA + 2.1 AA)');
  console.log('='.repeat(50));

  const browser = await chromium.launch();
  const routes = [
    '/login', '/register', '/reset-password', '/explore', '/',
    '/legal/privacy', '/legal/terms',
    '/my-learning', '/profile', '/settings', '/notifications',
  ];

  for (const route of routes) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    try {
      await page.goto(`${ORIGIN}${route}`, { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(3000);

      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const violations = axeResults.violations || [];
      const criticalCount = violations
        .filter(v => v.impact === 'critical' || v.impact === 'serious')
        .reduce((sum, v) => sum + v.nodes.length, 0);
      const totalCount = violations.reduce((sum, v) => sum + v.nodes.length, 0);

      const entry = {
        route,
        totalViolations: totalCount,
        criticalSerious: criticalCount,
        passes: axeResults.passes?.length || 0,
        violations: violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
        status: totalCount === 0 ? 'PASS' : 'FAIL',
      };

      results.accessibility.push(entry);

      const icon = entry.status === 'PASS' ? '✓' : '✗';
      console.log(`  ${icon} ${route}: ${totalCount} violations (${criticalCount} critical/serious), ${entry.passes} passes`);

      if (criticalCount > 0) {
        violations
          .filter(v => v.impact === 'critical' || v.impact === 'serious')
          .forEach(v => {
            console.log(`    [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes)`);
          });
      }
    } catch (err) {
      console.log(`  ✗ ${route}: ERROR (${err.message.substring(0, 80)})`);
      results.accessibility.push({ route, status: 'ERROR', detail: err.message.substring(0, 120) });
    }

    await ctx.close();
  }

  await browser.close();
}

async function runAuthenticatedTests() {
  console.log(`\n${'='.repeat(50)}`);
  console.log('AUTHENTICATED FLOW TESTS');
  console.log('='.repeat(50));

  if (process.env.QA_SKIP_AUTH === '1') {
    console.log('  Authenticated tests skipped by QA_SKIP_AUTH');
    return;
  }

  const qaEnv = {};
  try {
    const envContent = require('fs').readFileSync(path.join(__dirname, '..', '..', '.env.qa.local'), 'utf-8');
    for (const line of envContent.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        qaEnv[trimmed.substring(0, eqIdx)] = trimmed.substring(eqIdx + 1).replace(/^["']|["']$/g, '');
      }
    }
  } catch (_e) {
    console.log('  No .env.qa.local found, skipping authenticated tests');
    return;
  }

  const email = qaEnv.EXPO_PUBLIC_QA_EMAIL || qaEnv.QA_EMAIL;
  const password = qaEnv.EXPO_PUBLIC_QA_PASSWORD || qaEnv.QA_PASSWORD;

  if (!email || !password) {
    console.log('  No QA credentials in .env.qa.local, skipping authenticated tests');
    return;
  }

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();

  try {
    console.log('  Logging in with configured QA account...');
    await page.goto(`${ORIGIN}/login`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(2000);

    const emailInput = await page.$('input[type="email"], input[placeholder*="e-posta"], input[placeholder*="email"]');
    const passwordInput = await page.$('input[type="password"]');

    if (!emailInput || !passwordInput) {
      console.log('  ✗ Login form not found');
      results.coursePreview = { status: 'FAIL', detail: 'login form not found' };
      return;
    }

    await emailInput.fill(email);
    await passwordInput.fill(password);

    const submitBtn = await page.$('button[type="submit"]');
    if (submitBtn) await submitBtn.click();

    await page.waitForTimeout(8000);

    const currentUrl = page.url();
    const isLoggedIn = !currentUrl.includes('/login');
    console.log(`  Login result: ${isLoggedIn ? 'SUCCESS' : 'FAILED'} (url=${currentUrl})`);

    if (!isLoggedIn) {
      results.coursePreview = { status: 'FAIL', detail: 'login failed' };
      return;
    }

    for (const route of AUTH_ROUTES) {
      const check = await testRoute(page, route, 'auth-mobile');
      if (route === '/course/linux-101') {
        results.coursePreview = check;
      }
    }

    const coursePreviewCheck = await testCoursePreview(page);
    results.coursePreview = coursePreviewCheck;

  } catch (err) {
    console.log(`  Auth test error: ${err.message.substring(0, 120)}`);
    results.coursePreview = { status: 'ERROR', detail: err.message.substring(0, 120) };
  }

  await ctx.close();
  await browser.close();
}

async function testCoursePreview(page) {
  console.log('\n  --- Course Preview Test ---');
  try {
    await page.goto(`${ORIGIN}/course/linux-101`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(5000);

    const courseData = await page.evaluate(() => {
      const title = document.querySelector('[data-testid="course-detail-title"]');
      const enrollBtn = document.querySelector('[data-testid*="enroll"]');
      const lessons = document.querySelectorAll('[data-testid*="lesson"]');
      const bodyText = document.body.innerText;
      return {
        hasTitle: !!title,
        titleText: title ? title.textContent : null,
        hasEnrollBtn: !!enrollBtn,
        lessonCount: lessons.length,
        bodyLength: bodyText.length,
        containsLinux: bodyText.toLowerCase().includes('linux'),
      };
    });

    const status = courseData.bodyLength > 50 && courseData.containsLinux ? 'PASS' : 'WARN';
    console.log(`  Course preview: ${status} (title=${courseData.hasTitle}, enroll=${courseData.hasEnrollBtn}, lessons=${courseData.lessonCount}, body=${courseData.bodyLength})`);

    return { status, ...courseData };
  } catch (err) {
    console.log(`  Course preview: FAIL (${err.message.substring(0, 80)})`);
    return { status: 'FAIL', detail: err.message.substring(0, 120) };
  }
}

function printSummary() {
  console.log(`\n${'='.repeat(50)}`);
  console.log('FINAL QA SUMMARY');
  console.log('='.repeat(50));

  let totalChecks = 0;
  let totalPass = 0;
  let totalWarn = 0;
  let totalFail = 0;

  for (const [name, br] of Object.entries(results.browsers)) {
    totalChecks += br.checks;
    totalPass += br.pass;
    totalWarn += br.warn;
    totalFail += br.fail;
    console.log(`  ${name}: ${br.pass}/${br.checks} pass`);
  }

  const a11yPass = results.accessibility.filter(a => a.status === 'PASS').length;
  const a11yFail = results.accessibility.filter(a => a.status !== 'PASS').length;
  totalChecks += results.accessibility.length;
  totalPass += a11yPass;
  totalFail += a11yFail;
  console.log(`  accessibility: ${a11yPass}/${results.accessibility.length} routes clean`);

  if (results.coursePreview) {
    totalChecks++;
    if (results.coursePreview.status === 'PASS') totalPass++;
    else if (results.coursePreview.status === 'WARN') totalWarn++;
    else totalFail++;
    console.log(`  course-preview: ${results.coursePreview.status}`);
  }

  console.log(`\n  TOTAL: ${totalPass}/${totalChecks} pass, ${totalWarn} warn, ${totalFail} fail`);

  const fs = require('fs');
  const outDir = process.env.QA_OUTPUT_DIR
    ? path.resolve(process.env.QA_OUTPUT_DIR)
    : path.join(__dirname, '..', '..', 'artifacts', 'v12-final-a04');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'qa-results.json');
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2), process.env.QA_OUTPUT_DIR ? { flag: 'wx' } : undefined);
  console.log(`\n  Results saved to ${outFile}`);

  return { totalChecks, totalPass, totalWarn, totalFail };
}

(async () => {
  const startTime = Date.now();

  try {
    await runBrowserSuite(chromium, 'chromium');
    await runBrowserSuite(firefox, 'firefox');
    await runBrowserSuite(webkit, 'webkit');
    await runAccessibilityAudit();
    await runAuthenticatedTests();
    const summary = printSummary();

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n  Completed in ${elapsed}s`);

    process.exit(summary.totalFail > 0 ? 1 : 0);
  } catch (err) {
    console.error(`FATAL: ${err.message}`);
    process.exit(2);
  }
})();
