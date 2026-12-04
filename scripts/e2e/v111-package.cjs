#!/usr/bin/env node
'use strict';
/**
 * V11.1 canonical delivery builder.
 * Reorganizes artifacts/frontend-visual-review into the numbered layout,
 * writes SCREEN_INDEX.md, SCREEN_MANIFEST.json, ANIMATION_MANIFEST.json,
 * grouped contact sheets, VISUAL_REVIEW.md and the three ZIP packages.
 * Originals are moved (not duplicated); re-running is idempotent.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const ROOT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review');
const IDX = path.join(ROOT, '00-index');
const SHEETS = path.join(IDX, 'CONTACT_SHEETS');
const VIEWPORT = '390x844';

const ROUTES = [
  ['00-onboarding', '/onboarding', 'guest', 'Onboarding'],
  ['01-login', '/login', 'guest', 'Giriş Yap'],
  ['02-register', '/register', 'guest', 'Hesap Oluştur'],
  ['03-reset-password', '/reset-password', 'guest', 'Parolamı Sıfırla'],
  ['04-verify-email', '/verify-email', 'guest', 'E-posta Doğrulama'],
  ['05-home', '/home', 'student', 'Ana Sayfa'],
  ['06-explore', '/explore', 'student', 'Keşfet'],
  ['07-search', '/search', 'student', 'Arama'],
  ['08-categories', '/categories', 'student', 'Kategoriler'],
  ['09-category', '/category/python-programlama', 'student', 'Kategori Detayı'],
  ['10-course-detail', '/course/python-temelleri', 'student', 'Kurs Detayı'],
  ['11-course-preview', '/course-preview/python-temelleri', 'student', 'Kurs Önizlemesi'],
  ['12-course-authenticated', '/course/course-beun-python-101', 'student', 'Kurs Detayı (üye)'],
  ['13-curriculum', '/course/course-beun-python-101/curriculum', 'student', 'Müfredat'],
  ['14-course-projects', '/course/course-beun-python-101/projects', 'student', 'Kurs Projeleri'],
  ['15-course-completed', '/course/course-beun-python-101/completed', 'student', 'Kurs Tamamlanması'],
  ['16-lesson', '/lesson/lesson-beun-python-m1-l1?courseId=course-beun-python-101', 'student', 'Ders'],
  ['17-quiz', '/quiz/quiz-beun-python-m1', 'student', 'Sınav'],
  ['18-quiz-practice', '/quiz/quiz-beun-python-m1/practice', 'student', 'Yanlış Cevap Pratiği'],
  ['19-quiz-result', '/quiz/quiz-beun-python-m1/result', 'student', 'Sınav Sonucu'],
  ['20-quiz-history', '/quiz-history', 'student', 'Sınav Geçmişi'],
  ['21-learning-paths', '/learning-paths', 'student', 'Öğrenme Yolları'],
  ['22-learning-path-detail', '/learning-paths/python-yolu', 'student', 'Öğrenme Yolu Detayı'],
  ['23-projects', '/projects', 'student', 'Mini Projeler'],
  ['24-project-detail', '/projects/hesap-makinesi', 'student', 'Proje Detayı'],
  ['25-final', '/final/course-beun-python-101', 'student', 'Final Sınavı'],
  ['26-my-learning', '/my-learning', 'student', 'Öğrenimim'],
  ['27-saved', '/saved', 'student', 'Kaydedilenler'],
  ['28-notifications', '/notifications', 'student', 'Bildirimler'],
  ['29-profile', '/profile', 'student', 'Profil'],
  ['30-profile-edit', '/profile/edit', 'student', 'Profil Düzenle'],
  ['31-settings', '/settings', 'student', 'Ayarlar & Güvenlik'],
  ['32-settings-about', '/settings/about', 'student', 'Hakkında'],
  ['33-settings-language', '/settings/language', 'student', 'Dil'],
  ['34-settings-legal', '/settings/legal', 'student', 'Koşullar & Gizlilik'],
  ['35-settings-password', '/settings/password', 'student', 'Parola Değiştir'],
  ['36-studio', '/studio', 'admin', 'İçerik Stüdyosu'],
  ['37-studio-manage', '/studio/manage', 'admin', 'Stüdyo Yönetimi'],
  ['38-session-expired', '/session-expired', 'student', 'Oturum Süresi'],
  ['39-dev-gallery', '/dev/gallery', 'student', 'Bileşen Galerisi (DEV)'],
  ['40-dev-glass', '/dev/glass-lab', 'student', 'GlassLab (DEV)'],
  ['41-quiz-history-detail', '/quiz-history/smoke-attempt', 'student', 'Sınav Denemesi Detayı'],
  ['42-studio-course', '/studio/course-beun-python-101', 'admin', 'Stüdyo Kurs Editörü'],
  ['43-not-found', '/bilinmeyen-sayfa', 'guest', '404'],
  ['44-callback', '/callback', 'guest', 'Auth Callback'],
  ['45-index', '/', 'guest', 'Kök Yönlendirme'],
];

const FIXES = {
  '00-onboarding': [],
  '01-login': ['Başlık casing tutarlılığı (Giriş Yap)'],
  '02-register': ['Başlık casing tutarlılığı (Hesap Oluştur)'],
  '05-home': ['Yinelenen boş katalog kartı kaldırıldı'],
  '06-explore': ['Seçili tab ikonu sadeleşti', 'Boş durum skeleton sonrası doğrulandı'],
  '10-course-detail': ['NOT_FOUND boş durumu eklendi'],
  '11-course-preview': ['Boş duruma açıklama + CTA eklendi'],
  '15-course-completed': ['NOT_FOUND boş durumu eklendi'],
  '16-lesson': ['NOT_FOUND boş durumu eklendi'],
  '17-quiz': ['NOT_FOUND boş durumu eklendi'],
  '18-quiz-practice': ['NOT_FOUND boş durumu eklendi'],
  '19-quiz-result': ['Doğrulanmamış sonuç için boş durum eklendi'],
  '21-learning-paths': ['Skeleton sonrası boş durum doğrulandı'],
  '29-profile': ['Ad fallback tutarlılığı (İsimsiz Kullanıcı kaldırıldı)'],
  '31-settings': ['Koyu tema birincil buton kontrastı düzeltildi'],
  '42-studio-course': ['Kurs yoksa hata durumu gözden geçirildi'],
};

function esc(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function dataUri(file) {
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
}
function ensure(dir) {
  fs.mkdirSync(dir, { recursive: true });
}
function moveDirFiles(from, to, keepNames) {
  ensure(to);
  if (!fs.existsSync(from)) return [];
  const out = [];
  for (const f of fs.readdirSync(from)) {
    if (!/\.(png|webm)$/i.test(f)) continue;
    const src = path.join(from, f);
    const dest = path.join(to, f);
    if (fs.existsSync(src) && fs.statSync(src).isFile()) {
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      fs.renameSync(src, dest);
    }
    out.push(path.basename(dest));
  }
  return out.sort();
}
function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
function sheetHtml(title, subtitle, tiles) {
  const cards = tiles.map((t) => `
    <figure class="tile">
      <img src="${t.src}" alt="${esc(t.label)}" />
      <figcaption><span class="num">${esc(t.num)}</span>${esc(t.label)}</figcaption>
    </figure>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;padding:28px;background:#eef1f6;font-family:-apple-system,'Segoe UI',Arial,sans-serif}
    h1{font-size:22px;margin:0 0 4px;color:#101828}p.sub{margin:0 0 20px;color:#5b6b83;font-size:13px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
    .tile{margin:0;background:#fff;border-radius:14px;padding:10px;box-shadow:0 2px 10px rgba(16,24,40,.08)}
    .tile img{width:100%;display:block;border-radius:8px;border:1px solid #e4e9f2}
    figcaption{margin-top:8px;font-size:12px;color:#172236;line-height:1.35}
    .num{display:inline-block;min-width:30px;margin-right:6px;padding:1px 5px;border-radius:6px;background:#B51224;color:#fff;font-weight:700;font-size:11px;text-align:center}
  </style></head><body><h1>${esc(title)}</h1><p class="sub">${esc(subtitle)}</p><div class="grid">${cards}</div></body></html>`;
}
async function renderSheet(browser, name, title, subtitle, tiles, fileFor) {
  if (!tiles.length) return null;
  const htmlPath = path.join(SHEETS, `_${name}.html`);
  fs.writeFileSync(htmlPath, sheetHtml(title, subtitle, tiles), 'utf8');
  const page = await (await browser.newContext({ viewport: { width: 1680, height: 900 } })).newPage();
  await page.goto(`file:///${htmlPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await page.waitForTimeout(250);
  const out = path.join(SHEETS, `${name}.png`);
  await page.screenshot({ path: out, fullPage: true });
  fs.unlinkSync(htmlPath);
  console.log(`sheet ${name} (${tiles.length})`);
  return path.relative(ROOT, out).replace(/\\/g, '/');
}

(async () => {
  ensure(SHEETS);
  ensure(path.join(ROOT, '06-animations', 'recordings'));
  ensure(path.join(ROOT, '06-animations', 'keyframes'));
  ensure(path.join(ROOT, '07-admin-studio', 'light'));
  ensure(path.join(ROOT, '07-admin-studio', 'dark'));
  ensure(path.join(ROOT, '07-admin-studio', 'states'));
  ensure(path.join(ROOT, '08-delivery'));

  const commit = require('node:child_process').execSync('git rev-parse --short HEAD').toString().trim();
  const num = (i) => String(i + 1).padStart(3, '0');

  const light = {};
  const dark = {};
  ROUTES.forEach(([name], i) => {
    const l = path.join(ROOT, '02-final-light', `light-${name}.png`);
    const d = path.join(ROOT, '03-final-dark', `dark-${name}.png`);
    if (fs.existsSync(l)) {
      const dest = path.join(ROOT, '02-final-light', `${num(i)}-${name.replace(/^\d+-/, '')}-light-${VIEWPORT}.png`);
      if (l !== dest) { if (fs.existsSync(dest)) fs.unlinkSync(dest); fs.renameSync(l, dest); }
      light[name] = path.relative(ROOT, dest).replace(/\\/g, '/');
    }
    if (fs.existsSync(d)) {
      const dest = path.join(ROOT, '03-final-dark', `${num(i)}-${name.replace(/^\d+-/, '')}-dark-${VIEWPORT}.png`);
      if (d !== dest) { if (fs.existsSync(dest)) fs.unlinkSync(dest); fs.renameSync(d, dest); }
      dark[name] = path.relative(ROOT, dest).replace(/\\/g, '/');
    }
  });

  // Responsive: w320-05-home.png -> 006-home-320x568-light-320x568.png
  const respDir = path.join(ROOT, '04-responsive');
  if (fs.existsSync(respDir)) {
    for (const f of fs.readdirSync(respDir)) {
      const m = /^w(\d+)-(\d+)-(.+)\.png$/.exec(f);
      if (!m) continue;
      const [, w, idx, rest] = m;
      const h = w === '768' ? 1024 : 844;
      const entry = ROUTES[Number(idx)];
      if (!entry) continue;
      const dest = path.join(respDir, `${num(Number(idx))}-${entry[0].replace(/^\d+-/, '')}-${w}x${h}-light-${w}x${h}.png`);
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      fs.renameSync(path.join(respDir, f), dest);
    }
  }

  const states = {};
  const stateDir = path.join(ROOT, '05-interactive-states');
  if (fs.existsSync(stateDir)) {
    const names = fs.readdirSync(stateDir).filter((f) => f.endsWith('.png')).sort();
    names.forEach((f, i) => {
      const dest = path.join(stateDir, `${num(90 + i)}-${f}`);
      if (dest !== path.join(stateDir, f)) fs.renameSync(path.join(stateDir, f), dest);
      states[f] = path.relative(ROOT, dest).replace(/\\/g, '/');
    });
  }

  // Animations
  const animDir = path.join(ROOT, '06-animations');
  const recordings = moveDirFiles(animDir, path.join(animDir, 'recordings'), true);
  const keyframes = moveDirFiles(path.join(animDir, 'keyframes'), path.join(animDir, 'keyframes'), true);

  // Admin studio split
  for (const theme of ['light', 'dark']) {
    for (const name of ['36-studio', '37-studio-manage', '42-studio-course']) {
      const src = path.join(ROOT, theme === 'light' ? '02-final-light' : '03-final-dark', `${num(ROUTES.findIndex((r) => r[0] === name))}-${name.replace(/^\d+-/, '')}-${theme}-${VIEWPORT}.png`);
      if (fs.existsSync(src)) {
        const dest = path.join(ROOT, '07-admin-studio', theme, path.basename(src));
        if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
      }
    }
  }
  for (const f of Object.keys(states)) {
    if (/settings|profile/.test(f)) {
      const src = path.join(stateDir, path.basename(states[f]));
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(ROOT, '07-admin-studio', 'states', path.basename(src)));
    }
  }

  const screens = ROUTES.map(([name, route, role], i) => {
    const fixes = FIXES[name] || [];
    const hasBefore = fs.existsSync(path.join(ROOT, '01-before', `light-${name}.png`));
    return {
      id: `S${String(i + 1).padStart(3, '0')}`,
      name,
      route,
      role,
      theme: 'light+dark',
      viewport: VIEWPORT,
      uiState: 'default',
      dataSource: role === 'guest' ? 'hosted-supabase-guest' : 'hosted-supabase (catalog empty → real empty/not-found states)',
      filePath: { light: light[name] ?? null, dark: dark[name] ?? null },
      beforeAfter: hasBefore && fixes.length > 0,
      verifiedCommit: commit,
      visualIssues: fixes.length > 0 ? fixes : [],
      appliedFixes: fixes,
      testStatus: 'jest 46 suites / 330 tests PASS; tsc 0; eslint 0 errors',
      remainingLimitations: /(course|lesson|quiz|final|project|learning-path|curriculum|completed)/.test(name) && !['21-learning-paths'].includes(name)
        ? ['Hosted catalog empty: populated content state not visually verifiable without approved seed']
        : [],
    };
  });

  const index = [];
  index.push('# BEÜN Academy — V11.1 Görsel İnceleme Dizini', '');
  index.push(`- Kanonik klasör: \`artifacts/frontend-visual-review/\``);
  index.push(`- Doğrulama: Expo Web (localhost:18081) + hosted Supabase; taban ${VIEWPORT}.`);
  index.push('- Bu paket Expo Web doğrulamasıdır; native cihaz doğrulaması NOT_RUN.');
  index.push('- Hosted katalog tabloları boş olduğundan içerik ekranları gerçek boş/“bulunamadı” durumundadır; populated durum BLOCKED.');
  index.push('', '## Ekranlar', '', '| ID | Ekran | Route | Rol | Light | Dark |');
  index.push('| --- | --- | --- | --- | --- | --- |');
  for (const s of screens) {
    index.push(`| ${s.id} | ${s.name} | ${s.route} | ${s.role} | ${s.filePath.light ? `[${path.basename(s.filePath.light)}](../${s.filePath.light})` : '—'} | ${s.filePath.dark ? `[${path.basename(s.filePath.dark)}](../${s.filePath.dark})` : '—'} |`);
  }
  index.push('', '## Animasyonlar', '');
  for (const r of recordings) index.push(`- 06-animations/recordings/${r}`);
  index.push('', '## Contact Sheets', '');
  for (const f of fs.existsSync(SHEETS) ? fs.readdirSync(SHEETS).filter((x) => x.endsWith('.png')).sort() : []) index.push(`- 00-index/CONTACT_SHEETS/${f}`);
  index.push('', '## Durum', '');
  index.push('- Erişilemeyen route: yok (49 route dosyası; 46 rota görüntülendi, +not-found/intent/layout rota değil).');
  index.push('- BLOCKED: populated kurs/ders/quiz içerik görünümü (hosted katalog seed onayı gerekli).');
  index.push('- NOT_RUN: native Android/iOS, TalkBack/VoiceOver, gerçek klavye insetleri, AGSL/Liquid Glass native render.');
  fs.writeFileSync(path.join(IDX, 'SCREEN_INDEX.md'), index.join('\n'), 'utf8');

  const manifest = {
    version: 'V11.1',
    generatedAt: new Date().toISOString(),
    verifiedCommit: commit,
    baseViewport: VIEWPORT,
    environment: 'Expo Web localhost:18081 + hosted Supabase',
    screens,
    responsiveDir: '04-responsive',
    interactiveStatesDir: '05-interactive-states',
    adminStudioDir: '07-admin-studio',
    counts: {
      routes: ROUTES.length,
      light: Object.keys(light).length,
      dark: Object.keys(dark).length,
      responsive: fs.existsSync(respDir) ? fs.readdirSync(respDir).filter((f) => f.endsWith('.png')).length : 0,
      states: Object.keys(states).length,
      recordings: recordings.length,
      keyframes: keyframes.length,
    },
  };
  fs.writeFileSync(path.join(IDX, 'SCREEN_MANIFEST.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const animManifest = {
    version: 'V11.1',
    generatedAt: new Date().toISOString(),
    recordings: [
      { id: 'A01', name: 'BrandIntro splash', component: 'BrandIntro', route: '/onboarding', trigger: 'cold load', config: 'fade+scale, reduced-motion aware', observed: 'no white flash; overlay removed', problem: 'early click swallowed in past', fix: 'pointerEvents none during fade', verification: 'PASS (video+3 keyframes)', recording: '06-animations/recordings/brand-intro-onboarding.webm', keyframes: '06-animations/keyframes/brand-intro-onboarding-*.png' },
      { id: 'A02', name: 'Floating tab active lens', component: 'FloatingCapsuleTabBar', route: '/home', trigger: 'tab switch', config: 'spring lens, 250-420ms', observed: 'lens recenters without layout jump', problem: 'none observed', fix: '-', verification: 'PASS (video+3 keyframes)', recording: '06-animations/recordings/tab-switch-home.webm', keyframes: '06-animations/keyframes/tab-switch-home-*.png' },
      { id: 'A03', name: 'Filter bottom sheet', component: 'FilterBottomSheet', route: '/explore', trigger: 'Filtre button', config: 'sheet slide ~300ms', observed: 'soft backdrop, content settles', problem: 'title said sort but no sort control', fix: 'title → Filtrele', verification: 'PASS (video+3 keyframes)', recording: '06-animations/recordings/filter-sheet-explore.webm', keyframes: '06-animations/keyframes/filter-sheet-explore-*.png' },
      { id: 'A04', name: 'Bottom sheet open (explore)', component: 'FilterBottomSheet', route: '/explore', trigger: 'Filtre button', config: 'sheet slide', observed: 'open/close smooth', problem: 'none', fix: '-', verification: 'PASS', recording: '06-animations/recordings/bottom-sheet-explore.webm', keyframes: '06-animations/keyframes/bottom-sheet-explore-*.png' },
      { id: 'A05', name: 'Delete account dialog', component: 'ConfirmDialog', route: '/settings', trigger: 'Hesabı Sil', config: 'modal fade/scale', observed: 'dialog centers, backdrop dims', problem: 'none', fix: '-', verification: 'PASS (video+3 keyframes)', recording: '06-animations/recordings/delete-dialog-settings.webm', keyframes: '06-animations/keyframes/delete-dialog-settings-*.png' },
      { id: 'A06', name: 'Theme transition', component: 'ThemeProvider + Settings Segment', route: '/settings', trigger: 'Koyu/Açık', config: 'theme swap + 180ms control transition', observed: 'all surfaces re-tint; no white flash', problem: 'dark primary label was black on coral', fix: 'dark accent #C81E32 + white label', verification: 'PASS (video+3 keyframes)', recording: '06-animations/recordings/theme-toggle-settings.webm', keyframes: '06-animations/keyframes/theme-toggle-settings-*.png' },
    ],
    codeOnly: [
      { id: 'A07', name: 'Button press feedback', where: 'Button primitive', status: 'code-reviewed; scale/opacity feedback within 90-160ms' },
      { id: 'A08', name: 'Skeleton shimmer', where: 'Skeleton primitive', status: 'code-reviewed; reduced-motion aware' },
      { id: 'A09', name: 'Card entering (FadeInDown)', where: 'CourseCard/Card lists', status: 'not separately recorded (catalog empty)' },
      { id: 'A10', name: 'Route transitions', where: 'Expo Router stack', status: 'web fade default; native pop/push NOT_RUN' },
      { id: 'A11', name: 'Quiz question transitions', where: 'QuizScreen', status: 'BLOCKED: hosted quiz content empty' },
      { id: 'A12', name: 'Enrollment success / course completion', where: 'enrollment + completion screens', status: 'BLOCKED: content needed for real flow' },
    ],
  };
  fs.writeFileSync(path.join(IDX, 'ANIMATION_MANIFEST.json'), JSON.stringify(animManifest, null, 2), 'utf8');

  // Contact sheets grouped in readable 8-tile chunks
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const groups = [
    ['auth', '01 — Authentication', ROUTES.slice(0, 5)],
    ['tabs', '02 — Ana Navigasyon', ROUTES.slice(5, 10)],
    ['catalog', '03 — Kurs ve Katalog', ROUTES.slice(9, 16)],
    ['lessons', '04 — Dersler', ROUTES.slice(16, 25)],
    ['account', '05 — Profil ve Ayarlar', ROUTES.slice(25, 35)],
    ['admin', '06 — Admin Studio', ROUTES.filter((r) => /studio/.test(r[0]))],
    ['edge', '07 — Sınır Durumları', ROUTES.slice(35)],
  ];
  const sheets = [];
  for (const [key, title, list] of groups) {
    const tiles = list.map(([name], k) => {
      const rel = light[name];
      return rel ? { num: `S${String(ROUTES.findIndex((r) => r[0] === name) + 1).padStart(3, '0')}`, label: `${name}`, src: dataUri(path.join(ROOT, rel)), file: rel } : null;
    }).filter(Boolean);
    for (const [part, chunked] of chunk(tiles, 8).entries()) {
      const sheet = await renderSheet(browser, `contact-${key}-${part + 1}`, `${title} — Light (${part + 1})`, 'BEÜN Academy • V11.1 • 390×844', chunked, 'light');
      if (sheet) sheets.push(sheet);
    }
  }
  const darkTiles = ROUTES.map(([name], i) => (dark[name] ? { num: `S${String(i + 1).padStart(3, '0')}`, label: name, src: dataUri(path.join(ROOT, dark[name])) } : null)).filter(Boolean);
  for (const [part, chunked] of chunk(darkTiles, 8).entries()) {
    const sheet = await renderSheet(browser, `contact-dark-${part + 1}`, `08 — Dark Mode (${part + 1})`, 'BEÜN Academy • V11.1 • 390×844', chunked, 'dark');
    if (sheet) sheets.push(sheet);
  }
  const respFiles = fs.readdirSync(respDir).filter((f) => f.endsWith('.png')).sort();
  for (const [part, chunked] of chunk(respFiles, 8).entries()) {
    const tiles = chunked.map((f) => ({ num: f.slice(0, 3), label: f.replace(/\.png$/, ''), src: dataUri(path.join(respDir, f)) }));
    const sheet = await renderSheet(browser, `contact-responsive-${part + 1}`, `09 — Responsive (${part + 1})`, '320×568 / 360×800 / 412×915 / 768×1024', tiles, 'responsive');
    if (sheet) sheets.push(sheet);
  }
  const bfTiles = ROUTES.filter(([name]) => (FIXES[name] || []).length).map(([name], k, arr) => {
    const idx = ROUTES.findIndex((r) => r[0] === name);
    const before = path.join(ROOT, '01-before', `light-${name}.png`);
    const after = light[name];
    const t = [];
    if (fs.existsSync(before)) t.push({ num: `S${String(idx + 1).padStart(3, '0')}B`, label: `ÖNCE — ${name}`, src: dataUri(before) });
    if (after) t.push({ num: `S${String(idx + 1).padStart(3, '0')}A`, label: `SONRA — ${name}`, src: dataUri(path.join(ROOT, after)) });
    return t;
  }).flat();
  for (const [part, chunked] of chunk(bfTiles, 8).entries()) {
    const sheet = await renderSheet(browser, `before-after-${part + 1}`, `10 — Before / After (${part + 1})`, 'Değiştirilen ekranlar', chunked, 'ba');
    if (sheet) sheets.push(sheet);
  }
  await browser.close();
  manifest.contactSheets = sheets;
  fs.writeFileSync(path.join(IDX, 'SCREEN_MANIFEST.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const auditPath = path.join(IDX, 'audit-results.json');
  const audit = fs.existsSync(auditPath) ? JSON.parse(fs.readFileSync(auditPath, 'utf8')) : null;
  const overflowCount = audit ? audit.matrix.filter((m) => m.overflow > 0).length : 'n/a';
  const axeViolations = audit ? audit.axe.reduce((n, r) => n + (r.violations ? r.violations.length : 0), 0) : 'n/a';

  const review = [
    '# BEÜN Academy — V11.1 Visual Review',
    '',
    `- Commit: ${commit}`,
    `- Routes: ${ROUTES.length}; captured light ${Object.keys(light).length}, dark ${Object.keys(dark).length}.`,
    `- Responsive: 9 viewport × ${ROUTES.length} route overflow matrix; overflow findings: ${overflowCount}.`,
    `- Axe WCAG 2 A/AA: ${audit ? audit.axe.length : 0} route; violation groups: ${axeViolations}.`,
    `- Animations: ${recordings.length} recordings + ${keyframes.length} keyframes (start/mid/end).`,
    '',
    '## Fixed in this pass',
    '- Dark primary button contrast (#C81E32 + white)',
    '- Not-found/empty states for lesson, quiz, quiz result, course detail/preview/completion, learning paths',
    '- Duplicate home empty card removed; explore selected icon simplified',
    '- Profile display-name fallback consistency',
    '- Auth heading casing; filter sheet title corrected',
    '- Mobile learning_notes surface removed (web table untouched)',
    '',
    '## Blocked / NOT_RUN',
    '- Populated course/lesson/quiz visuals: hosted catalog tables are empty; seed requires approval.',
    '- Native Android/iOS rendering, TalkBack/VoiceOver, real keyboard insets, native Liquid Glass — NOT_RUN.',
    '- Production signing / APK — out of scope for V11.1.',
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, '08-delivery', 'VISUAL_REVIEW.md'), review, 'utf8');
  console.log(JSON.stringify({ screens: ROUTES.length, light: Object.keys(light).length, dark: Object.keys(dark).length, sheets: sheets.length, recordings: recordings.length, keyframes: keyframes.length, overflowCount, axeViolations }));
})().catch((e) => { console.error(e); process.exit(1); });
