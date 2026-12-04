#!/usr/bin/env node
'use strict';
/**
 * V11.1 delivery package builder.
 * Reads artifacts/frontend-visual-review and produces:
 *   00-index/SCREEN_INDEX.md, SCREEN_MANIFEST.json, contact sheets,
 *   before/after comparison sheets, 07-admin-studio copies,
 *   08-delivery/BEUN-Academy-Screenshots.zip, BEUN-Academy-Animations.zip
 * Original PNG/WebM files stay untouched.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review');
const INDEX = path.join(ROOT, '00-index');

function files(dir, ext) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter((f) => f.toLowerCase().endsWith(ext)).sort();
}
function readResults() {
  try {
    return JSON.parse(fs.readFileSync(path.join(INDEX, 'raw-results.json'), 'utf8'));
  } catch {
    return { results: [], guestErrors: [], appErrors: [] };
  }
}
function dataUri(file) {
  const body = fs.readFileSync(file).toString('base64');
  return `data:image/png;base64,${body}`;
}
function esc(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sheetHtml(title, tiles, columns) {
  const cards = tiles.map((t) => `
    <figure class="tile">
      <img src="${t.src}" alt="${esc(t.label)}" />
      <figcaption><span class="num">${esc(t.num)}</span>${esc(t.label)}</figcaption>
    </figure>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; background: #eef1f6; font-family: -apple-system, 'Segoe UI', Arial, sans-serif; }
    h1 { font-size: 22px; margin: 0 0 4px; color: #101828; }
    p.sub { margin: 0 0 20px; color: #5b6b83; font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(${columns}, 1fr); gap: 18px; }
    .tile { margin: 0; background: #fff; border-radius: 14px; padding: 10px; box-shadow: 0 2px 10px rgba(16,24,40,.08); }
    .tile img { width: 100%; display: block; border-radius: 8px; border: 1px solid #e4e9f2; }
    figcaption { margin-top: 8px; font-size: 12px; color: #172236; line-height: 1.35; }
    .num { display: inline-block; min-width: 26px; margin-right: 6px; padding: 1px 5px; border-radius: 6px; background: #B51224; color: #fff; font-weight: 700; font-size: 11px; text-align: center; }
  </style></head><body><h1>${esc(title)}</h1><p class="sub">BEÜN Academy • V11.1 frontend visual review • 390×844 (responsive sheets note viewport in label)</p><div class="grid">${cards}</div></body></html>`;
}

async function renderSheet(browser, name, title, tiles, columns) {
  if (tiles.length === 0) return null;
  const file = path.join(INDEX, `${name}.png`);
  const htmlPath = path.join(INDEX, `_${name}.html`);
  fs.writeFileSync(htmlPath, sheetHtml(title, tiles, columns), 'utf8');
  const page = await (await browser.newContext({ viewport: { width: 1680, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`file:///${htmlPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: file, fullPage: true });
  fs.unlinkSync(htmlPath);
  console.log(`sheet ${path.basename(file)} (${tiles.length})`);
  return file;
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

(async () => {
  fs.mkdirSync(INDEX, { recursive: true });
  const results = readResults();
  const light = files('02-final-light', '.png');
  const dark = files('03-final-dark', '.png');
  const responsive = files('04-responsive', '.png');
  const states = files('05-interactive-states', '.png');
  const animations = files('06-animations', '.webm');
  const before = files('01-before', '.png');

  // 07-admin-studio: admin surfaces only.
  const adminDir = path.join(ROOT, '07-admin-studio');
  fs.mkdirSync(adminDir, { recursive: true });
  const adminScreens = [...light.filter((f) => /-3[67]-/.test(f)), ...dark.filter((f) => /-3[67]-/.test(f))];
  for (const f of adminScreens) {
    const src = path.join(ROOT, f.startsWith('light-') ? '02-final-light' : '03-final-dark', f);
    fs.copyFileSync(src, path.join(adminDir, f));
  }
  for (const f of states.filter((s) => /settings|profile/.test(s))) {
    fs.copyFileSync(path.join(ROOT, '05-interactive-states', f), path.join(adminDir, f));
  }

  // Before/after comparisons.
  const pairs = light.map((f) => {
    const name = f.replace(/^light-/, '');
    const beforeFile = `light-${name}`;
    const tiles = [];
    if (before.includes(beforeFile)) {
      tiles.push({ num: 'B', label: `ÖNCE — ${name}`, src: dataUri(path.join(ROOT, '01-before', beforeFile)) });
    }
    tiles.push({ num: 'A', label: `SONRA — ${name}`, src: dataUri(path.join(ROOT, '02-final-light', f)) });
    return tiles;
  });

  const counts = {
    before: before.length,
    light: light.length,
    dark: dark.length,
    responsive: responsive.length,
    states: states.length,
    animations: animations.length,
  };

  const indexLines = [];
  indexLines.push('# BEÜN Academy — V11.1 Görsel İnceleme Dizini', '');
  indexLines.push(`- Üretim: ${new Date().toISOString()} (Expo Web, gerçek hosted Supabase)`);
  indexLines.push('- Taban viewport: 390 × 844. Responsive: 320 / 360 / 412 / 768.');
  indexLines.push('- Bu paket gerçek native cihaz doğrulaması değildir; Expo Web görsel doğrulamasıdır.');
  indexLines.push('- Hosted katalog tabloları boş olduğundan içerik ekranları gerçek boş/“bulunamadı” durumlarıyla yakalanmıştır.');
  indexLines.push('', '## Klasörler', '', '| Klasör | Adet | İçerik |', '| --- | --- | --- |');
  indexLines.push(`| 01-before | ${counts.before} | Düzeltme öncesi (light) |`);
  indexLines.push(`| 02-final-light | ${counts.light} | Nihai light |`);
  indexLines.push(`| 03-final-dark | ${counts.dark} | Nihai dark |`);
  indexLines.push(`| 04-responsive | ${counts.responsive} | 320/360/412/768 |`);
  indexLines.push(`| 05-interactive-states | ${counts.states} | Etkileşim durumları |`);
  indexLines.push(`| 06-animations | ${counts.animations} | WebM klipler |`);
  indexLines.push('', '## Ekranlar', '', '| # | Ekran | Route | Light | Dark | Not |', '| --- | --- | --- | --- | --- | --- |');
  const base = (f) => f.replace(/^light-|^dark-/, '').replace(/\.png$/, '');
  const routeByName = new Map(results.results.map((r) => [r.name, r.route]));
  const all = [...new Set([...light.map(base), ...dark.map(base)])];
  all.forEach((name, i) => {
    const l = light.includes(`light-${name}.png`) ? `02-final-light/light-${name}.png` : '—';
    const d = dark.includes(`dark-${name}.png`) ? `03-final-dark/dark-${name}.png` : '—';
    const r = results.results.find((x) => x.name === name);
    const note = r ? (r.unmatched ? 'route eşleşmedi' : `overflow=${r.overflow ?? 0}`) : '';
    indexLines.push(`| ${String(i + 1).padStart(2, '0')} | ${name} | ${routeByName.get(name) ?? ''} | ${l} | ${d} | ${note} |`);
  });
  indexLines.push('', '## Animasyon Klipleri', '');
  for (const a of animations) indexLines.push(`- 06-animations/${a}`);
  indexLines.push('', '## Bilinen Kısıtlar', '');
  indexLines.push('- Hosted Supabase içerik tabloları (courses/lessons/quizzes) boş; içerik ekranları boş durum gösterir. Katalog seed onayı ayrı bir adımdır.');
  indexLines.push('- Cihaz (ADB) ve production signing doğrulaması bu fazda yapılmadı.');
  fs.writeFileSync(path.join(INDEX, 'SCREEN_INDEX.md'), indexLines.join('\n'), 'utf8');

  const manifest = {
    version: 'V11.1',
    generatedAt: new Date().toISOString(),
    baseViewport: { width: 390, height: 844 },
    responsiveWidths: [320, 360, 412, 768],
    environment: { runtime: 'Expo Web (localhost:18081)', backend: 'hosted Supabase' },
    counts,
    screens: all.map((name, i) => ({
      index: i + 1,
      name,
      route: routeByName.get(name) ?? null,
      light: light.includes(`light-${name}.png`) ? `02-final-light/light-${name}.png` : null,
      dark: dark.includes(`dark-${name}.png`) ? `03-final-dark/dark-${name}.png` : null,
    })),
    responsive: responsive,
    interactiveStates: states,
    animations,
    beforeAfterSheets: [],
    caveats: [
      'Hosted catalog tables are empty; content screens render real empty/not-found states.',
      'Expo Web visual verification; not native device verification.',
    ],
  };

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const sheets = [];
  const lightTiles = light.map((f, i) => ({ num: String(i + 1).padStart(2, '0'), label: f.replace(/\.png$/, ''), src: dataUri(path.join(ROOT, '02-final-light', f)) }));
  const darkTiles = dark.map((f, i) => ({ num: String(i + 1).padStart(2, '0'), label: f.replace(/\.png$/, ''), src: dataUri(path.join(ROOT, '03-final-dark', f)) }));
  const respTiles = responsive.map((f, i) => ({ num: String(i + 1).padStart(2, '0'), label: f.replace(/\.png$/, ''), src: dataUri(path.join(ROOT, '04-responsive', f)) }));
  const stateTiles = states.map((f, i) => ({ num: String(i + 1).padStart(2, '0'), label: f.replace(/\.png$/, ''), src: dataUri(path.join(ROOT, '05-interactive-states', f)) }));

  for (const [part, tiles] of chunk(lightTiles, 12).entries()) {
    sheets.push(await renderSheet(browser, `contact-light-${part + 1}`, `Contact Sheet — Light (${part + 1})`, tiles, 4));
  }
  for (const [part, tiles] of chunk(darkTiles, 12).entries()) {
    sheets.push(await renderSheet(browser, `contact-dark-${part + 1}`, `Contact Sheet — Dark (${part + 1})`, tiles, 4));
  }
  for (const [part, tiles] of chunk(respTiles, 16).entries()) {
    sheets.push(await renderSheet(browser, `contact-responsive-${part + 1}`, `Contact Sheet — Responsive (${part + 1})`, tiles, 4));
  }
  sheets.push(await renderSheet(browser, 'contact-interactive', 'Contact Sheet — Interactive States', stateTiles, 3));
  const flatPairs = pairs.map((tiles, i) => ({ tiles, i }));
  for (const [part, group] of chunk(flatPairs, 6).entries()) {
    const tiles = [];
    for (const g of group) for (const t of g.tiles) tiles.push({ ...t, num: `${String(g.i + 1).padStart(2, '0')}${t.num === 'B' ? 'B' : 'A'}`, label: t.label });
    sheets.push(await renderSheet(browser, `before-after-${part + 1}`, `Before / After (${part + 1})`, tiles, 4));
  }
  await browser.close();
  manifest.beforeAfterSheets = sheets.filter(Boolean).map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
  const sheetFiles = sheets.filter(Boolean).map((f) => path.basename(f));
  manifest.contactSheets = sheetFiles.filter((f) => f.startsWith('contact-'));
  fs.writeFileSync(path.join(INDEX, 'SCREEN_MANIFEST.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`manifest screens=${all.length} sheets=${sheets.length}`);
})().catch((e) => { console.error(e); process.exit(1); });
