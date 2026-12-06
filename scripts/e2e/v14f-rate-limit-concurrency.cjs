#!/usr/bin/env node
'use strict';
/**
 * Low-volume authorized QA concurrency probe:
 * - 8 parallel support_requests inserts against the 5/hour DB trigger.
 * - like/unlike idempotency via the real RPC (no-op retries must not consume quota).
 * Tokens/passwords are never printed or written.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'frontend-visual-review', 'v14f');

function load(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

async function req(url, key, token, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: key,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  let body = null;
  const text = await response.text();
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: response.status, body };
}

async function main() {
  load('.env.local');
  load('.env.qa.local');
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const email = process.env.BEUN_QA_STUDENT_EMAIL;
  const password = process.env.BEUN_QA_STUDENT_PASSWORD;
  if (!base || !key || !email || !password) throw new Error('BLOCKED_CREDENTIAL');

  const auth = await req(`${base}/auth/v1/token?grant_type=password`, key, null, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!auth.body?.access_token) throw new Error(`AUTH_FAILED_${auth.status}`);
  const token = auth.body.access_token;
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  const uid = claims.sub;
  const runId = Date.now().toString(36);

  const results = { generatedAt: new Date().toISOString(), runId, checks: [], support: null, likes: null };

  // 1) Concurrent support requests: 8 fired at once, DB limit 5/hour.
  const started = Date.now();
  const supportResults = await Promise.all(Array.from({ length: 8 }, (_, index) =>
    req(`${base}/rest/v1/support_requests`, key, token, {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: uid,
        category: 'other',
        subject: `V14F concurrency ${runId} ${index}`,
        description: 'isolated authorized concurrency QA',
      }),
    }).then((r) => ({ status: r.status, message: typeof r.body?.message === 'string' ? r.body.message : undefined })),
  ));
  const success = supportResults.filter((r) => r.status >= 200 && r.status < 300).length;
  const rateLimited = supportResults.filter((r) => /RATE_LIMITED/.test(r.message || '') || r.status === 429).length;
  const serverErrors = supportResults.filter((r) => r.status >= 500).length;
  results.support = { attempted: 8, success, rateLimited, serverErrors, elapsedMs: Date.now() - started, statuses: supportResults.map((r) => r.status) };
  results.checks.push({ name: 'support-concurrent-quota', pass: success <= 5 && success >= 1 && rateLimited >= 3 && serverErrors === 0, detail: results.support });

  // 2) Like / unlike idempotency through the real RPC.
  const courseId = 'course-beun-linux-101';
  const readLike = async () => {
    const r = await req(`${base}/rest/v1/course_likes?course_id=eq.${courseId}&select=course_id`, key, token, { method: 'GET' });
    return Array.isArray(r.body) && r.body.length > 0;
  };
  const rpc = async (liked) => req(`${base}/rest/v1/rpc/api_set_course_like`, key, token, {
    method: 'POST',
    body: JSON.stringify({ p_course_id: courseId, p_liked: liked }),
  });
  const original = await readLike();
  if (!original) {
    const seed = await rpc(true);
    if (seed.status >= 300) throw new Error(`LIKE_SEED_FAILED_${seed.status}`);
  }
  const [unlikeA, unlikeB] = await Promise.all([rpc(false), rpc(false)]);
  const afterUnlikes = await readLike();
  const [likeA, likeB] = await Promise.all([rpc(true), rpc(true)]);
  const afterLikes = await readLike();
  if (!original) {
    const restore = await rpc(false);
    if (restore.status >= 300) throw new Error(`LIKE_RESTORE_FAILED_${restore.status}`);
  }
  const restored = await readLike();
  results.likes = {
    original, afterUnlikes, afterLikes, restored,
    unlikeStatuses: [unlikeA.status, unlikeB.status],
    likeStatuses: [likeA.status, likeB.status],
  };
  results.checks.push({
    name: 'like-unlike-idempotent',
    pass: afterUnlikes === false && afterLikes === true && restored === original &&
      unlikeA.status < 300 && unlikeB.status < 300 && likeA.status < 300 && likeB.status < 300,
    detail: results.likes,
  });

  const result = {
    ...results,
    status: results.checks.every((c) => c.pass) ? 'PASS' : 'FAIL',
    note: 'QA rows are removed by SQL cleanup after this probe; no real user data is touched.',
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'v14f-rate-limit-concurrency.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, support: results.support, likes: results.likes }, null, 2));
  if (result.status !== 'PASS') process.exit(1);
}

main().catch((error) => { console.error(`FATAL ${String(error.message || error).split('\n')[0]}`); process.exit(1); });
