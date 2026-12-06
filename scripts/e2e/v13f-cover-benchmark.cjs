#!/usr/bin/env node
'use strict';
/** V13F cover payload evidence: Storage objects, first-frame URLs and decode timing. */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const BASE = 'https://uyallpcykygkdcezpgym.supabase.co/storage/v1/object/public/course-covers';
const WEB = (process.env.QA_WEB_ORIGIN || 'http://localhost:18082').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const IDS = ['course-beun-cybersec-101', 'course-beun-linux-101', 'course-beun-network-101'];

async function probe(url) {
  const started = Date.now();
  const response = await fetch(url);
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    url,
    status: response.status,
    contentType: response.headers.get('content-type'),
    bytes: buffer.length,
    ms: Date.now() - started,
    lastModified: response.headers.get('last-modified'),
  };
}

async function boot(page) {
  const intro = page.locator('[data-testid="brand-intro"]');
  await intro.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await intro.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
}

async function login(page, email, password) {
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await boot(page);
  const inputs = page.locator('input');
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole('button', { name: /sign in|giriş yap/i }).first().click();
  await page.waitForURL(/\/home/, { timeout: 60000 });
  await boot(page);
}

async function main() {
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!email || !password) throw new Error('BLOCKED_CREDENTIAL');
  fs.mkdirSync(OUT, { recursive: true });
  const originals = [];
  const variants = [];
  for (const id of IDS) {
    originals.push(await probe(`${BASE}/${id}/cover.png`));
    for (const width of [320, 640, 960]) variants.push(await probe(`${BASE}/optimized/${id}/cover-${width}.webp`));
  }

  const browser = await chromium.launch({ headless: true });
  const requests = [];
  const decodes = [];
  let initialHomeCoverRequests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const page = await context.newPage();
    page.on('response', async (response) => {
      const url = response.url();
      if (!/course-covers\/.*cover/.test(url)) return;
      let bytes = null;
      const length = response.headers()['content-length'];
      if (length) bytes = Number(length);
      requests.push({ url, status: response.status(), contentType: response.headers()['content-type'], bytes });
    });
    await login(page, email, password);
    await page.waitForTimeout(3500);
    initialHomeCoverRequests = requests.filter((item) => /course-covers\//.test(item.url));
    for (const url of variants.map((item) => item.url)) {
      const timing = await page.evaluate(async (source) => {
        const image = new Image();
        const start = performance.now();
        image.src = source;
        await image.decode();
        return { ms: performance.now() - start, width: image.naturalWidth, height: image.naturalHeight };
      }, url).catch(() => null);
      if (timing) decodes.push({ url, ...timing });
    }
    await context.close();
  } finally {
    await browser.close();
  }
  const totalOriginal = originals.reduce((sum, item) => sum + item.bytes, 0);
  const total640 = variants.filter((item) => item.url.includes('cover-640')).reduce((sum, item) => sum + item.bytes, 0);
  const homeCoverRequests = initialHomeCoverRequests;
  fs.writeFileSync(path.join(OUT, 'cover-benchmark.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    commit: require('node:child_process').execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..', '..') }).toString().trim(),
    originals,
    variants,
    totals: {
      originalsBytes: totalOriginal,
      cover640Bytes: total640,
      savingPercent: totalOriginal ? Number((100 - (total640 / totalOriginal) * 100).toFixed(1)) : null,
    },
    homeCoverRequests,
    initialHomeCoverRequests,
    homeUsesWebp: homeCoverRequests.length > 0 && homeCoverRequests.every((item) => item.contentType?.includes('webp')),
    homeUsesOriginalPng: homeCoverRequests.some((item) => /cover\.png/.test(item.url)),
    nineVariantPrefetch: homeCoverRequests.length >= 9,
    decodes,
    note: 'Originals remain untouched; optimized WebP objects live under optimized/<courseId>/ and the mobile resolver selects 320/640/960 by card variant.',
  }, null, 2));
  console.log(JSON.stringify({ originals: totalOriginal, cover640: total640, homeRequests: homeCoverRequests.length, webp: homeCoverRequests.every((item) => item.contentType?.includes('webp')) }, null, 2));
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
