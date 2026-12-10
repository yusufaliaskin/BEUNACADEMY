const { chromium } = require(process.env.PW_PATH || 'playwright');

const ORIGIN = process.env.EXPO_ORIGIN || 'http://localhost:18082';
const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 834, height: 1112 },
];
const ROUTES = ['/login', '/register', '/explore'];

// Wait for React app to actually render (not just networkidle)
async function waitForAppRender(page, route) {
  // Wait for either the app content or a timeout
  try {
    // Wait for the root div to have children (React mounted)
    await page.waitForFunction(() => {
      const root = document.getElementById('root') || document.getElementById('__next');
      if (!root) return false;
      // Check if there's actual content beyond just the background
      const hasContent = root.children.length > 0 && root.innerText.trim().length > 0;
      return hasContent;
    }, { timeout: 30000 });
  } catch {
    // Timeout - app didn't render, that's a failure
    throw new Error(`App did not render content within 30s for ${route}`);
  }
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  let totalChecks = 0;
  let passCount = 0;
  let failCount = 0;

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: 'light',
    });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    for (const route of ROUTES) {
      const tag = `${vp.name} ${route}`;
      try {
        await page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
        // Wait for React to actually render
        await waitForAppRender(page, route);
        // Additional settle time for animations
        await page.waitForTimeout(3000);

        // Screenshot
        const shotPath = `artifacts/verification/v102-${vp.name}-${route.replace('/', '')}.png`;
        await page.screenshot({ path: shotPath, fullPage: false });

        // Check for actual content
        const bodyText = await page.evaluate(() => document.body.innerText.trim());
        const hasContent = bodyText.length > 50;

        // Overflow check
        const overflow = await page.evaluate(() => {
          const docW = document.documentElement.scrollWidth;
          const vpW = document.documentElement.clientWidth;
          return { docW, vpW, overflows: docW > vpW };
        });

        totalChecks += 3;

        // Content check
        if (hasContent) {
          passCount++;
          results.push({ check: `${tag} content`, status: 'PASS', detail: `${bodyText.length} chars` });
        } else {
          failCount++;
          results.push({ check: `${tag} content`, status: 'FAIL', detail: `Only ${bodyText.length} chars rendered` });
        }

        // Screenshot check
        passCount++;
        results.push({ check: `${tag} screenshot`, status: 'PASS', path: shotPath });

        // Overflow check
        if (overflow.overflows) {
          failCount++;
          results.push({ check: `${tag} overflow`, status: 'FAIL', detail: `docWidth=${overflow.docW} > vpWidth=${overflow.vpW}` });
        } else {
          passCount++;
          results.push({ check: `${tag} overflow`, status: 'PASS', detail: `docWidth=${overflow.docW} vpWidth=${overflow.vpW}` });
        }
      } catch (e) {
        failCount++;
        totalChecks++;
        results.push({ check: `${tag} navigation`, status: 'FAIL', detail: e.message.slice(0, 200) });
      }
    }

    // Report console errors for this viewport
    if (consoleErrors.length > 0) {
      results.push({ check: `${vp.name} console errors`, status: consoleErrors.length > 5 ? 'FAIL' : 'PASS', detail: `${consoleErrors.length} errors` });
    }

    await context.close();
  }

  // Dark mode pass
  const darkCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  const darkPage = await darkCtx.newPage();
  for (const route of ROUTES) {
    try {
      await darkPage.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await waitForAppRender(darkPage, route);
      await darkPage.waitForTimeout(3000);
      const shotPath = `artifacts/verification/v102-dark-${route.replace('/', '')}.png`;
      await darkPage.screenshot({ path: shotPath, fullPage: false });
      totalChecks++;
      passCount++;
      results.push({ check: `dark mobile ${route} screenshot`, status: 'PASS', path: shotPath });
    } catch (e) {
      totalChecks++;
      failCount++;
      results.push({ check: `dark mobile ${route}`, status: 'FAIL', detail: e.message.slice(0, 200) });
    }
  }
  await darkCtx.close();

  await browser.close();

  // Summary
  console.log('\n=== V102 Browser QA Results ===');
  for (const r of results) {
    console.log(`${r.status === 'PASS' ? '✓' : '✗'} ${r.check}: ${r.status}${r.detail ? ' — ' + r.detail : ''}`);
  }
  console.log(`\nTotal: ${totalChecks} checks, ${passCount} PASS, ${failCount} FAIL`);
  console.log(failCount === 0 ? 'VERDICT: PASS' : 'VERDICT: FAIL');

  // Write JSON
  const fs = require('fs');
  fs.mkdirSync('artifacts/verification', { recursive: true });
  fs.writeFileSync('artifacts/verification/v102-browser-qa.json', JSON.stringify({ results, total: totalChecks, pass: passCount, fail: failCount }, null, 2));

  process.exit(failCount > 0 ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(2); });
