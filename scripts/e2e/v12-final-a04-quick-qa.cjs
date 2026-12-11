'use strict';

const PW_PATH = process.env.PW_PATH || 'C:\\Users\\yusuf\\Desktop\\BEUN Academy Web\\node_modules\\playwright';
const ORIGIN = process.env.EXPO_WEB_ORIGIN || 'http://localhost:18082';
const AXE_PATH = 'C:\\Users\\yusuf\\Desktop\\BEUN Academy Web\\node_modules\\@axe-core\\playwright';

let pw;
try { pw = require(PW_PATH); } catch (e) { console.error(`FATAL: ${e.message}`); process.exit(2); }

let AxeBuilder;
try { AxeBuilder = require(AXE_PATH); } catch { AxeBuilder = null; }

const fs = require('fs');
const path = require('path');

const ROUTES = ['/login', '/register', '/explore', '/', '/legal/privacy'];
const SETTLE_MS = 4000;
const TIMEOUT_MS = 30000;

const summary = { chromium: { pass: 0, warn: 0, fail: 0, total: 0 }, firefox: { pass: 0, warn: 0, fail: 0, total: 0 }, webkit: { pass: 0, warn: 0, fail: 0, total: 0 }, accessibility: [], coursePreview: null };

async function testBrowser(browserType, name) {
  console.log(`\n=== ${name.toUpperCase()} ===`);
  const browser = await browserType.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const s = summary[name];

  for (const route of ROUTES) {
    s.total++;
    try {
      const resp = await page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
      await page.waitForTimeout(SETTLE_MS);
      const status = resp?.status();
      const textLen = await page.evaluate(() => document.body.innerText.length);
      const rootEmpty = await page.evaluate(() => { const r = document.getElementById('root'); return r ? r.children.length === 0 : true; });

      if (status !== 200 || rootEmpty) {
        s.fail++;
        console.log(`  FAIL ${route} (http=${status}, rootEmpty=${rootEmpty}, text=${textLen})`);
      } else if (textLen < 10 && route !== '/legal/privacy') {
        s.warn++;
        console.log(`  WARN ${route} (text=${textLen})`);
      } else {
        s.pass++;
        console.log(`  PASS ${route} (text=${textLen})`);
      }
    } catch (err) {
      s.fail++;
      console.log(`  FAIL ${route} (${err.message.substring(0, 60)})`);
    }
  }

  const consoleErrors = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', e => consoleErrors.push(e.message));
  try {
    await page.goto(`${ORIGIN}/explore`, { waitUntil: 'networkidle', timeout: TIMEOUT_MS });
    await page.waitForTimeout(3000);
  } catch {}
  s.total++;
  if (consoleErrors.length === 0) { s.pass++; console.log(`  PASS console-errors=0`); }
  else { s.warn++; console.log(`  WARN console-errors=${consoleErrors.length}`); }

  await ctx.close();
  await browser.close();
  console.log(`  ${name}: ${s.pass}/${s.total} pass, ${s.warn} warn, ${s.fail} fail`);
}

async function axeAudit() {
  if (!AxeBuilder) { console.log('\naxe-core not available'); return; }
  console.log('\n=== ACCESSIBILITY (axe-core WCAG 2.0/2.1 AA) ===');
  const browser = await pw.chromium.launch();
  const routes = ['/login', '/register', '/explore', '/', '/legal/privacy', '/legal/terms', '/my-learning', '/profile', '/settings', '/notifications', '/saved'];

  for (const route of routes) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`${ORIGIN}${route}`, { waitUntil: 'networkidle', timeout: TIMEOUT_MS });
      await page.waitForTimeout(3000);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const violations = axe.violations || [];
      const critical = violations.filter(v => v.impact === 'critical' || v.impact === 'serious').reduce((s, v) => s + v.nodes.length, 0);
      const total = violations.reduce((s, v) => s + v.nodes.length, 0);
      summary.accessibility.push({ route, total, critical, passes: axe.passes?.length || 0, status: critical === 0 ? 'PASS' : 'FAIL' });
      const icon = critical === 0 ? '✓' : '✗';
      console.log(`  ${icon} ${route}: ${total} violations (${critical} critical), ${axe.passes?.length || 0} passes`);
      if (critical > 0) {
        violations.filter(v => v.impact === 'critical' || v.impact === 'serious').forEach(v => {
          console.log(`    [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes)`);
        });
      }
    } catch (err) {
      console.log(`  ✗ ${route}: ERROR (${err.message.substring(0, 60)})`);
      summary.accessibility.push({ route, status: 'ERROR' });
    }
    await ctx.close();
  }
  await browser.close();
}

(async () => {
  const t0 = Date.now();
  try {
    await testBrowser(pw.chromium, 'chromium');
    await testBrowser(pw.firefox, 'firefox');
    await testBrowser(pw.webkit, 'webkit');
    await axeAudit();

    const totals = Object.entries(summary).filter(([k]) => ['chromium','firefox','webkit'].includes(k));
    let allPass = 0, allTotal = 0, allFail = 0;
    for (const [, s] of totals) { allPass += s.pass; allTotal += s.total; allFail += s.fail; }
    const a11yPass = summary.accessibility.filter(a => a.status === 'PASS').length;

    console.log(`\n========== SUMMARY ==========`);
    for (const [name, s] of totals) console.log(`  ${name}: ${s.pass}/${s.total}`);
    console.log(`  accessibility: ${a11yPass}/${summary.accessibility.length} routes clean`);
    console.log(`  TOTAL: ${allPass + a11yPass}/${allTotal + summary.accessibility.length} pass, ${allFail} fail`);
    console.log(`  Time: ${((Date.now() - t0) / 1000).toFixed(1)}s`);

    const outDir = path.join(__dirname, '..', '..', 'artifacts', 'v12-final-a04');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'qa-results.json'), JSON.stringify(summary, null, 2));
    console.log(`  Saved: artifacts/v12-final-a04/qa-results.json`);

    process.exit(allFail > 0 ? 1 : 0);
  } catch (err) {
    console.error(`FATAL: ${err.message}`);
    process.exit(2);
  }
})();
