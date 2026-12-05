'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');

const base = `${process.env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/course-covers`;
const urls = [
  ['original-cybersec', `${base}/course-beun-cybersec-101/cover.png`],
  ['optimized-320', `${base}/optimized/course-beun-cybersec-101/cover-320.webp`],
  ['optimized-640', `${base}/optimized/course-beun-cybersec-101/cover-640.webp`],
  ['optimized-960', `${base}/optimized/course-beun-cybersec-101/cover-960.webp`],
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const [label, url] of urls) {
      const context = await browser.newContext();
      const page = await context.newPage();
      let networkMs = null;
      page.on('response', (response) => {
        if (response.url() === url) networkMs = Math.round(response.request().timing().responseEnd);
      });
      await page.goto('about:blank');
      const measure = await page.evaluate(async (source) => {
        const started = performance.now();
        const image = new Image();
        image.src = source;
        await image.decode();
        return { decodeAndLoadMs: Math.round(performance.now() - started), width: image.naturalWidth, height: image.naturalHeight };
      }, url);
      results.push({ label, bytes: Number((await (await fetch(url)).headers.get('content-length')) ?? 0), networkMs, ...measure });
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const out = path.join('artifacts', 'frontend-visual-review', 'v126', 'cover-benchmark.json');
  fs.writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), environment: 'Cold browser context per image', results }, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch((error) => {
  console.error(`FATAL ${String(error.message || error).split('\n')[0]}`);
  process.exit(1);
});
