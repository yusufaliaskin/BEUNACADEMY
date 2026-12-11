/* Throwaway axe audit for public routes: WCAG 2.0/2.1 A/AA, mobile + dark. */
const path = require('node:path');
const fs = require('node:fs');
const PW = 'C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/playwright';
const AXE = 'C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/axe-core/axe.min.js';
const { chromium } = require(PW);
const ORIGIN = process.env.APP_ORIGIN || 'http://localhost:18082';
const OUT = path.resolve(__dirname, '../../artifacts/design/v85/axe');
fs.mkdirSync(OUT, { recursive: true });
const ROUTES = process.env.ROUTES ? process.env.ROUTES.split(',') : ['/login', '/register', '/reset-password', '/explore', '/legal/privacy', '/onboarding', '/verify-email', '/session-expired', '/legal'];

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const page = await context.newPage();
    for (const route of ROUTES) {
      await page.goto(ORIGIN + route, { waitUntil: 'networkidle', timeout: 120000 });
      await page.waitForTimeout(1500);
      await page.addScriptTag({ path: AXE });
      const res = await page.evaluate(async () => {
        // eslint-disable-next-line no-undef
        return await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
      });
      const violations = res.violations.map((v) => ({
        id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
        targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
      }));
      results.push({ route, scheme, violationCount: violations.length, violations });
    }
    await context.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'axe.json'), JSON.stringify(results, null, 2));
  for (const r of results) {
    console.log(`${r.route} ${r.scheme}: ${r.violationCount} violation(s)`);
    for (const v of r.violations) console.log(`   - ${v.id} (${v.impact}, ${v.nodes} nodes) ${v.targets[0] || ''}`);
  }
  const total = results.reduce((s, r) => s + r.violationCount, 0);
  console.log('TOTAL=' + total);
})().catch((e) => { console.error(e); process.exit(1); });
