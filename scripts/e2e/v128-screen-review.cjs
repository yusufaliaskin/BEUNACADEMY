#!/usr/bin/env node
'use strict';

// Screen review capture: renders real app routes on Expo Web in light/dark,
// records console errors and WCAG A/AA violations. Web is a helper surface,
// never native Android proof.

const fs = require('node:fs');
const path = require('node:path');

function resolvePlaywright() {
  if (process.env.PW_PATH) return require(process.env.PW_PATH);
  const candidates = [
    path.join(process.env.USERPROFILE || '', 'Desktop', 'BEUN Academy Web', 'node_modules', 'playwright'),
    path.join(process.cwd(), 'node_modules', 'playwright'),
  ];
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (_) {
      /* keep looking */
    }
  }
  throw new Error('Playwright unavailable; set PW_PATH');
}

function resolveAxe() {
  const candidates = [
    path.join(process.env.USERPROFILE || '', 'Desktop', 'BEUN Academy Web', 'node_modules', 'axe-core', 'axe.min.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return fs.readFileSync(candidate, 'utf8');
  }
  return null;
}

const ORIGIN = (process.env.QA_WEB_ORIGIN || 'http://localhost:18085').replace(/\/$/, '');
const OUT = path.join(process.cwd(), 'artifacts', 'verification', 'screen-review');
const THEME_KEY = 'beun.theme.preference.v1';
const ROUTES = ['/login', '/home', '/explore', '/search', '/categories', '/settings', '/profile'];
const THEMES = ['light', 'dark'];

async function settle(page) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page
    .waitForFunction(() => !document.querySelector('[data-testid="brand-intro"]'), { timeout: 45000 })
    .catch(() => {});
  await page.waitForFunction(() => (document.body?.innerText || '').trim().length > 40, { timeout: 45000 }).catch(() => {});
  // Prefer the loaded state: wait for the screen skeleton to clear when one is shown.
  await page
    .waitForFunction(() => !document.querySelector('[data-testid$="loading-skeleton"]'), { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(1200);
}

async function main() {
  const { chromium } = resolvePlaywright();
  const axeSource = resolveAxe();
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const report = { generatedAt: new Date().toISOString(), origin: ORIGIN, pages: [] };

  for (const theme of THEMES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await context.addInitScript(
      ([key, value]) => {
        try {
          localStorage.setItem(key, value);
        } catch (_) {
          /* ignore */
        }
      },
      [THEME_KEY, theme],
    );
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
    });

    for (const route of ROUTES) {
      consoleErrors.length = 0;
      const name = route.replace(/\//g, '_').replace(/^_/, '') || 'root';
      const entry = { theme, route, screenshot: null, consoleErrors: [], axeViolations: null };
      try {
        await page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await settle(page);
        const file = path.join(OUT, `${theme}-${name}.png`);
        await page.screenshot({ path: file, fullPage: false });
        entry.screenshot = path.relative(process.cwd(), file).split(path.sep).join('/');

        if (axeSource) {
          await page.addScriptTag({ content: axeSource });
          entry.axeViolations = await page.evaluate(async () => {
            const results = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] });
            return results.violations.map((violation) => ({
              id: violation.id,
              impact: violation.impact,
              nodes: violation.nodes.length,
            }));
          });
        }
        entry.consoleErrors = [...consoleErrors];
      } catch (error) {
        entry.error = String(error && error.message ? error.message : error).slice(0, 300);
      }
      report.pages.push(entry);
      console.log(`${theme} ${route} -> ${entry.screenshot || entry.error}`);
    }
    await context.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'screen-review.json'), JSON.stringify(report, null, 2));
  const failed = report.pages.filter((page) => page.error);
  const violations = report.pages.reduce((sum, page) => sum + (page.axeViolations?.length ?? 0), 0);
  const consoleErrors = report.pages.reduce((sum, page) => sum + page.consoleErrors.length, 0);
  console.log(`pages=${report.pages.length} failed=${failed.length} axeGroups=${violations} consoleErrors=${consoleErrors}`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
