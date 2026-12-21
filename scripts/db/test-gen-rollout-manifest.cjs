#!/usr/bin/env node
/*
 * Deterministic contract test for scripts/db/gen-rollout-manifest.cjs and
 * scripts/db/prepare-atomic-preview.cjs (V19.1 W1.2, A03).
 * No database, no hosted access, no writes outside .argon/w1/gen-test/ (scratch).
 * Run: node scripts/db/test-gen-rollout-manifest.cjs   -> 0 = all green
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, '.argon', 'w1', 'gen-test');
fs.mkdirSync(outDir, { recursive: true });

const gen = require('./gen-rollout-manifest.cjs');
const pre = require('./prepare-atomic-preview.cjs');
const stage = require('./stage-hosted-batch.cjs');
const audit = require('./test-migration-security-audit.cjs');

const results = [];
function t(name, fn) {
  try { fn(); results.push([true, name]); console.log('PASS', name); }
  catch (e) { results.push([false, name]); console.error('FAIL', name, '-', e.message.split('\n')[0]); }
}

// ---- R1: generic numeric-pending coverage (no per-file hardcoding) ----
t('pending regex covers 0037-0099 numerics generically', () => {
  for (const f of ['0037_a.sql', '0061_a.sql', '0062_a.sql', '0070_a.sql', '0099_a.sql']) {
    assert.equal(gen.PENDING_NUMERIC_RE.test(f), true, f + ' must be pending-numeric');
  }
  for (const f of ['0004_a.sql', '0035_a.sql', '0036_a.sql', '20261213120000_a.sql', 'v16_a.sql']) {
    assert.equal(gen.PENDING_NUMERIC_RE.test(f), false, f + ' must NOT be pending-numeric');
  }
});

// ---- R2: every pending numeric file is DIRECT_SQL+LEDGER_INSERT + a BATCH/FAIL mode ----
t('deployPath: 0061/0062/future 0070 are DIRECT_SQL+LEDGER_INSERT; CLI untouched', () => {
  assert.equal(gen.deployPath({ f: '0061_x.sql' }), 'DIRECT_SQL+LEDGER_INSERT');
  assert.equal(gen.deployPath({ f: '0062_x.sql' }), 'DIRECT_SQL+LEDGER_INSERT');
  assert.equal(gen.deployPath({ f: '0070_x.sql' }), 'DIRECT_SQL+LEDGER_INSERT');
  assert.equal(gen.deployPath({ f: '20261213120000_x.sql' }), 'CLI');
  assert.equal(gen.deployPath({ f: 'v16_push_devices.sql' }), 'NOT_APPLICABLE');
});

t('modeFor: 0062/0061 get BATCH modes, not review fallthrough', () => {
  const m62 = gen.modeFor({ f: '0062_least_privilege_direct_dml.sql', ledger: null, applied: 'no', deploy: 'DIRECT_SQL+LEDGER_INSERT' });
  const m61 = gen.modeFor({ f: '0061_invite_delivery_reconciliation.sql', ledger: null, applied: 'no', deploy: 'DIRECT_SQL+LEDGER_INSERT' });
  assert.match(m62, /^BATCH after 0061/);
  assert.match(m61, /^BATCH/);
});

// ---- R3: DEPS ordering constraints proven in 05_DATABASE/14_W1 + staged batch ----
t('DEPS encodes 0061 after its deps and 0062 after 0061; 0053 keeps v16 dep; 0036 skipped', () => {
  assert.match(gen.DEPS['0061'], /0037.*0057.*0058|0057,0058/);
  assert.match(gen.DEPS['0062'], /0061/);
  assert.match(gen.DEPS['0053'], /v16/);
  assert.equal(gen.DEPS['0036'], undefined, '0036 must stay deliberately skipped');
});

// ---- R4: preview bundle key order derives generically ----
t('deriveKeys: v16 before 0053, reconcile pair before tail numerics, 0062 last, 0036 absent', () => {
  const files = ['0037_a.sql', '0038_a.sql', '0049_a.sql', '0050_a.sql', '0051_a.sql', '0052_a.sql', '0053_a.sql',
    '0054_a.sql', '0055_a.sql', '0056_a.sql', '0057_a.sql', '0058_a.sql', '0059_a.sql', '0060_a.sql', '0061_a.sql',
    '0062_a.sql', '20261213130000_a.sql', '20261213150000_a.sql', 'v16_push_devices.sql', '0035_a.sql', '0012_a.sql', '0004_a.sql'];
  const keys = pre.deriveKeys(files);
  assert.ok(keys.indexOf('v16') < keys.indexOf('0053'), 'v16 slot before 0053');
  assert.ok(keys.indexOf('0052') < keys.indexOf('v16'), '0052 before v16 slot');
  assert.ok(keys.indexOf('20261213130000') < keys.indexOf('0061'), 'reconcile before 0061');
  assert.ok(keys.indexOf('0061') < keys.indexOf('0062'), '0062 after 0061');
  assert.equal(keys[keys.length - 1], '0062', 'tail numeric last');
  assert.ok(!keys.includes('0036'), '0036 skip preserved');
  assert.ok(!keys.includes('0035'), '0035 never direct-applied (ledger repair only)');
  const withFuture = pre.deriveKeys([...files, '0063_a.sql', '0070_a.sql']);
  assert.ok(withFuture.indexOf('0062') < withFuture.indexOf('0063') && withFuture.indexOf('0063') < withFuture.indexOf('0070'),
    'future numerics extend the tail automatically');
});

// ---- R5: generated table is internally consistent, derived numbers only ----
t('generated manifest: class counts sum; pending count = CLI+DIRECT; 0054 P5-proven, zero FAIL/review rows', () => {
  if (process.env.GITHUB_ACTIONS === 'true' && gen.hasHostedCapture === false) return;
  const doc = gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z' });
  const tally = doc.match(/Tally: CLI (\d+) \| DIRECT_SQL\+LEDGER_INSERT (\d+) \| NOT_APPLICABLE (\d+) \(total (\d+)\)/);
  assert.ok(tally, 'Tally line must exist');
  assert.equal(+tally[1] + +tally[2] + +tally[3], +tally[4], 'class counts must sum to total');
  const pend = doc.match(/Pending batch steps: (\d+) = numeric \(DIRECT_SQL\+LEDGER_INSERT\) (\d+) \+ CLI \(ledger-recorded\) (\d+)/);
  assert.ok(pend, 'derived pending-steps line must exist');
  assert.equal(+pend[1], +pend[2] + +pend[3]);
  assert.equal(+pend[2], +tally[2], 'pending numeric count must equal DIRECT class');
  const fails = doc.match(/FAIL-UNPROVEN/g) || [];
  assert.equal(fails.length, 0, 'after the P5 resolution no step may be FAIL-UNPROVEN; the mechanism must stay reserved for genuinely unclassifiable files');
  assert.match(doc, /0054.*PROVEN ABSENT hosted.*0\/6/, '0054 must carry the P5-proven BATCH classification with the probe citation');
  assert.match(doc, /Explicit FAIL steps: 0/, 'derived FAIL-step count must print 0');
  const reviews = doc.match(/\| review: /g) || [];
  assert.equal(reviews.length, 0, 'no row may fall through to the silent review bucket');
});

// ---- R6: --check detects committed-vs-generated drift loudly ----
t('--check against a doctored baseline exits nonzero and names the differing section', () => {
  if (process.env.GITHUB_ACTIONS === 'true' && gen.hasHostedCapture === false) return;
  const mine = path.join(outDir, 'gen-a.md');
  gen.writeManifest(mine, { generatedAt: '2026-01-01T00:00:00.000Z' });
  const other = path.join(outDir, 'gen-b.md');
  const src = fs.readFileSync(mine, 'utf8');
  fs.writeFileSync(other, src.replace('## Restore fidelity', '## Restore fidelity DOCTORED'));
  let rcA = null, rcB = null, outB = '';
  try { cp.execFileSync(process.execPath, [path.join(__dirname, 'gen-rollout-manifest.cjs'), '--check', mine, other], { stdio: 'pipe' }); }
  catch (e) { rcA = e.status; }
  try { cp.execFileSync(process.execPath, [path.join(__dirname, 'gen-rollout-manifest.cjs'), '--check', mine, mine], { stdio: 'pipe' }); }
  catch (e) { rcB = e.status; outB = (e.stdout || '') + (e.stderr || ''); }
  assert.equal(rcA, 1, 'check must exit 1 on drift, got ' + rcA);
  assert.equal(rcB, null, 'identical files must pass --check (exit 0), got ' + rcB + ' ' + outB);
  let drift = null, driftOut = '';
  try { cp.execFileSync(process.execPath, [path.join(__dirname, 'gen-rollout-manifest.cjs'), '--check', mine, other], { stdio: 'pipe' }); }
  catch (e) { drift = e.status; driftOut = (e.stdout || '') + (e.stderr || ''); }
  assert.equal(drift, 1, 'drift exit code must be 1, got ' + drift);
  assert.match(driftOut, /Restore fidelity/, 'drift output must name the differing region');
});

// ---- R8: regeneration preserves protected hand-appended sections verbatim ----
t('protected manual sections: kept byte-verbatim when present, loud throw when missing', () => {
  if (process.env.GITHUB_ACTIONS === 'true' && gen.hasHostedCapture === false) return;
  const sentinel = 'SENTINEL-KEEP-ME-§6';
  const committed = ['# t', '## W1 hand-appended entries (2026-12-14, A03 — additive; regeneration deferred to the generator-repair step)',
    sentinel, '', '## P02 exact live change list (28 steps; NOTHING executed)', 'P02-BLOCK-KEEP', '',
    '## Local gate results (V14.1, 2026-12-14, real commands)', 'V141-KEEP', '## Local gate results (V14.2, 2026-12-14, real commands)', 'V142-KEEP'].join('\n');
  const doc = gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z', committedText: committed });
  for (const s of [sentinel, 'P02-BLOCK-KEEP', 'V141-KEEP', 'V142-KEEP']) assert.ok(doc.includes(s), 'protected content lost: ' + s);
  assert.ok(gen.PROTECTED_MANUAL.length >= 4, 'PROTECTED_MANUAL must list the four committed manual sections');
  let threw = null;
  try { gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z', committedText: '# empty baseline, no manual sections' }); }
  catch (e) { threw = e.message; }
  assert.ok(threw && /protected section missing/i.test(threw), 'losing a protected section must throw, got: ' + threw);
  assert.match(String(threw), /W1 hand-appended/, 'throw must name the missing sections');
  const d1 = gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z', committedText: committed });
  const d2 = gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z', committedText: d1 });
  assert.equal(d1, d2, 'regeneration must be a fixed point (no blank-line/section drift across runs)');
});

// ---- R9: staged batch tail derives from the generator source of truth ----
t('stage entries: 35 steps, 0061/0062/0063/0064/0065/0066/0067/0068 derived with correct keys, order and DEPS', () => {
  const e = stage.allEntries();
  const byKey = new Map(e.map((x) => [x[0], x]));
  // V24-A03-D1: +0067 (guard direct deletion requests) extends the tail 33 -> 34.
  // A03 wave: +0068 (learning-path position uniqueness) extends the tail 34 -> 35.
  assert.equal(e.length, 35, 'batch must be 35 steps, got ' + e.length);
  assert.equal(byKey.get('0061')[1], '20261214090001');
  assert.equal(byKey.get('0062')[1], '20261214090002');
  assert.equal(byKey.get('0063')[1], '20261214090003');
  assert.equal(byKey.get('0064')[1], '20261214090004');
  assert.equal(byKey.get('0065')[1], '20261214090005');
  assert.equal(byKey.get('0066')[1], '20261214090006');
  assert.equal(byKey.get('0067')[1], '20261214090007');
  assert.equal(byKey.get('0068')[1], '20261214090008');
  assert.ok(gen.DEPS['0062'].includes(String(byKey.get('0062')[3])), 'deps come from generator DEPS');
  assert.equal(byKey.get('0062')[3].join(','), gen.DEPS['0062'].replace(/-.*/, ''));
  assert.ok(e.findIndex((x) => x[0] === '0061') < e.findIndex((x) => x[0] === '0062'), '0062 after 0061');
  assert.ok(e.findIndex((x) => x[0] === '0062') < e.findIndex((x) => x[0] === '0063'), '0063 after 0062');
  assert.ok(e.findIndex((x) => x[0] === '0063') < e.findIndex((x) => x[0] === '0064'), '0064 after 0063');
  assert.ok(e.findIndex((x) => x[0] === '0064') < e.findIndex((x) => x[0] === '0065'), '0065 after 0064');
  assert.ok(e.findIndex((x) => x[0] === '0065') < e.findIndex((x) => x[0] === '0066'), '0066 after 0065');
  assert.ok(e.findIndex((x) => x[0] === '0066') < e.findIndex((x) => x[0] === '0067'), '0067 after 0066');
  assert.ok(e.findIndex((x) => x[0] === '0067') < e.findIndex((x) => x[0] === '0068'), '0068 after 0067');
  assert.ok(e.findIndex((x) => x[0] === '20261213150000') < e.findIndex((x) => x[0] === '0061'), 'tail after reconcile pair');
  assert.equal(stage.deriveStageKey('0067'), '20261214090007', 'future tail numerics derive');
  assert.equal(stage.deriveStageKey('0068'), '20261214090008', '0068 staged key derives');
});

// ---- R10: re-grant detection catches the silent ALTER-DEFAULT-PRIVILEGES substitute ----
t('re-grant scan: clean repo green, synthetic re-grant red', () => {
  const findings = audit.regrantFindings();
  assert.deepEqual(findings, [], 'current chain must be clean, got: ' + findings.join(' ; '));
  const fake = { '0063_re_grant.sql': 'GRANT INSERT, UPDATE ON public.notifications TO authenticated;' };
  const f2 = audit.regrantFindings(Object.keys(fake), (f) => fake[f]);
  assert.equal(f2.length, 1, 'synthetic re-grant must be caught');
  assert.match(f2[0], /notifications/, 'finding must name the table');
  const f3 = audit.regrantFindings(['0062_least_privilege_direct_dml.sql'], () => 'GRANT SELECT ON public.notifications TO anon;');
  assert.deepEqual(f3, [], '0062 itself and non-authenticated/anon grants are not re-grants');
});

// ---- R11: transactional classifier is case-insensitive (V19-66) ----
t('isTransactional: BEGIN;/begin;/mixed all true; COMMIT-less false; real 0060/0061/0062 rows true', () => {
  assert.equal(gen.isTransactional('BEGIN;\nselect 1;\nCOMMIT;\n'), true, 'uppercase synthetic BEGIN;-wrapped file must classify transactional');
  assert.equal(gen.isTransactional('begin;\nselect 1;\ncommit;\n'), true, 'lowercase');
  assert.equal(gen.isTransactional('Begin;\nCOMMIT;'), true, 'mixed case');
  assert.equal(gen.isTransactional('BEGIN;\nselect 1;\n'), false, 'BEGIN without COMMIT is not transactional');
  assert.equal(gen.isTransactional('select 1;\n'), false, 'no block at all');
  assert.equal(gen.analyze('0061_invite_delivery_reconciliation.sql').transactional, true, '0061 uppercase BEGIN; at char 679 — V19-66 regression');
  assert.equal(gen.analyze('0062_least_privilege_direct_dml.sql').transactional, true, '0062 nine-statement uppercase block — V19-66 regression');
  assert.equal(gen.analyze('0060_security_definer_contract_hardening.sql').transactional, true, '0060 lowercase spellings still true');
});

// ---- R12: frozen P02 28-step section == real staged list minus tail (V19-60) ----
t(`P02 cross-check: 28 reconstructed versions deepEqual staged steps 1-28; staged=${stage.allEntries().length} with 0062/0063/0064/0065 tail last`, () => {
  const committed = fs.readFileSync(path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md'), 'utf8');
  const sec = committed.match(/^## P02 exact live change list[^\n]*\n[\s\S]*?(?=^## |\Z)/m);
  assert.ok(sec, 'P02 section must exist in the committed manifest');
  const listed = [];
  for (const r of sec[0].matchAll(/^\|\s*(\d+)(?:-(\d+))?\s*\|\s*(\d{14})(?:-(\d{6}))?\s*\|/gm)) {
    const n1 = +r[1], n2 = r[2] ? +r[2] : n1, v1 = r[3];
    if (r[4]) {
      const vEnd = v1.slice(0, 8) + r[4];
      assert.equal(Number(vEnd) - Number(v1), n2 - n1, 'row ' + r[1] + ': version range width must equal step range width');
      for (let i = 0; i <= n2 - n1; i++) listed.push(String(Number(v1) + i));
    } else {
      assert.equal(n1, listed.length + 1, 'single row ' + r[1] + ' must continue the step numbering');
      listed.push(v1);
    }
  }
  assert.equal(listed.length, 28, 'P02 must enumerate exactly 28 steps, got ' + listed.length);
  const staged = stage.allEntries().map((e) => e[1]);
  assert.equal(staged.length, 35, 'real staged list must be 35 steps, got ' + staged.length);
  assert.deepEqual(listed, staged.slice(0, 28), 'frozen P02 28 rows must match the real list step-for-step');
  assert.deepEqual(staged[28], '20261214090002', 'step 29 is 0062');
  assert.deepEqual(staged[29], '20261214090003', 'step 30 is 0063');
  assert.deepEqual(staged[30], '20261214090004', 'step 31 is 0064');
  assert.deepEqual(staged[31], '20261214090005', 'step 32 is 0065');
  assert.deepEqual(staged[32], '20261214090006', 'step 33 is 0066');
  assert.deepEqual(staged[33], '20261214090007', 'step 34 is 0067 (V24-A03-D1)');
  assert.deepEqual(staged[34], '20261214090008', 'step 35 is 0068 (A03 wave)');
});

// ---- R13: audit default must NOT target tracked evidence (W1.6 trap class) ----
t('audit report path: default scratch, tracked needs explicit opt-in, env override wins', () => {
  assert.match(audit.TRACKED_REPORT, /[\\/]artifacts[\\/]/, 'tracked constant must point into artifacts/');
  assert.equal(audit.resolveReportPath({}, []), audit.SCRATCH_REPORT, 'plain run defaults to untracked scratch');
  assert.notEqual(audit.resolveReportPath({}, []), audit.TRACKED_REPORT, 'SAFE DEFAULT: plain run must not target the tracked artifact');
  assert.equal(audit.resolveReportPath({ BEUN_AUDIT_WRITE_TRACKED: '1' }, []), audit.TRACKED_REPORT, 'env opt-in writes tracked');
  assert.equal(audit.resolveReportPath({}, ['--write-tracked']), audit.TRACKED_REPORT, 'argv opt-in writes tracked');
  assert.equal(audit.resolveReportPath({ BEUN_AUDIT_REPORT: '.argon/w1/x.json' }, ['--write-tracked']), path.resolve(root, '.argon/w1/x.json'), 'explicit BEUN_AUDIT_REPORT beats the opt-in');
});

// ---- R14: V19-80 — shape text, unwrap semantics and step bytes must AGREE ----
t('V19-80: generated shape names the UNWRAPPED body; every step is exactly one BEGIN;/COMMIT; with the ledger insert inside', () => {
  const stageMod = stage;
  const derivedWrapped = stageMod.allEntries()
    .filter(([key]) => gen.isTransactional(require('node:fs').readFileSync(stageMod.sourceFile(key), 'utf8')))
    .map(([key]) => key);
  // V24-A03-D1: 0067 is transactional, wrapped set 27 -> 28.
  // A03 wave: 0068 is transactional, wrapped set 28 -> 29.
  assert.equal(derivedWrapped.length, 29, 'wrapped-batch set must be 29, got ' + derivedWrapped.join(','));
  for (const k of ['0053', '0055', '0056', '0057', '0060', '20261213130000', '20261213150000', '0061', '0062', '0063', '0064', '0065', '0066', '0037']) {
    assert.ok(derivedWrapped.includes(k), 'wrapped set must include ' + k);
  }
  if (!(process.env.GITHUB_ACTIONS === 'true' && gen.hasHostedCapture === false)) {
    const doc = gen.renderManifest({ generatedAt: '2026-01-01T00:00:00.000Z' });
    const genSection = doc.split(/^## W1 hand-appended entries/m)[0];
    assert.match(genSection, /BEGIN; SET LOCAL lock_timeout='5s'; <unwrapped body>; INSERT INTO supabase_migrations\.schema_migrations/, 'shape text must instruct the unwrapped body WITH the V19-84 lock timeout');
    assert.ok(!genSection.includes('<file content>') && !genSection.includes('<file body>'), 'verbatim-content shape wording must not survive in the GENERATED section (protected prose is checked against committed text separately)');
    assert.match(genSection, /The shape matters for the derived wrapped-batch set \(/, 'wrapped-step enumeration must be generated, not hand-written');
    assert.ok(doc.includes(derivedWrapped.join(', ')), 'published manifest list must equal the derived set verbatim');
  }
  // V19-80 also requires the committed PROTECTED prose to carry the same rule.
  const committed = fs.readFileSync(path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md'), 'utf8');
  assert.ok(!committed.includes('<file content>') && !committed.includes('BEGIN; <file body>'), 'committed protected sections must not instruct verbatim paste (V19-80)');
  const migDir = path.join(root, 'supabase', 'migrations');
  const wrapped = fs.readdirSync(migDir).filter((f) => /\.sql$/.test(f) && gen.deployPath({ f }) === 'DIRECT_SQL+LEDGER_INSERT' && gen.isTransactional(fs.readFileSync(path.join(migDir, f), 'utf8'))).map((f) => f.split('_')[0]);
  assert.ok(wrapped.length >= 16, 'at least the 16 pre-0060 wrapped steps must be present, got ' + wrapped.join(','));
  // The machine cross-check class R12 exists for: the bytes an operator runs
  // must agree with the documented shape for EVERY staged step.
  for (const [key, version] of stage.allEntries()) {
    const src = stage.sourceFile(key);
    const step = stage.stepSql(src, path.basename(src), version);
    const b = (step.match(/^\s*begin\s*;/gim) || []).length;
    const c = (step.match(/^\s*commit\s*;/gim) || []).length;
    assert.equal(b, 1, key + ': step must carry exactly one BEGIN; (inner ones stripped by unwrap)');
    assert.equal(c, 1, key + ': step must carry exactly one COMMIT; (last statement, after the ledger insert; a second top-level COMMIT anywhere = the V19-80 wedge)');
    assert.match(step, /BEGIN;\nSET LOCAL lock_timeout='5s';\n/, key + ': step bytes must open the transaction with the V19-84 lock timeout, matching the published shape');
    assert.match(step, /ON CONFLICT \(version\) DO NOTHING;\nCOMMIT;\n?$/, key + ': ledger insert must sit inside the single transaction');
  }
});

// ---- R15: V19-78 / V19-79 — VMS single CI rule + per-statement INSERT (A04 synthetics) ----
t('VMS fixtures: lowercase wrapper honoured; begin;-without-commit; red; mixed INSERT pair red; comment DROP inert, string DROP red', () => {
  const vms = path.join(__dirname, 'verify-migration-safety.cjs');
  const run = (name, body) => {
    const p = path.join(outDir, name);
    fs.writeFileSync(p, body);
    try { cp.execFileSync(process.execPath, [vms, p], { stdio: 'pipe' }); return 0; }
    catch (e) { return e.status; }
  };
  assert.equal(run('vms-lc-openonly.sql', 'begin;\ncreate index if not exists ix_w15a on public.courses (author_id);\n'), 1, 'A04 (h) FALSE NEGATIVE: lowercase begin; with no commit; must FAIL (unbalanced control), not pass as re-run-safe');
  assert.equal(run('vms-lc-wrapped.sql', 'begin;\ncreate index if not exists ix_w15b on public.courses (author_id);\ncommit;\n'), 0, 'lowercase BEGIN;/COMMIT; pair must classify as WRAPPED (V19-78 shared rule)');
  assert.equal(run('vms-insert-mixed.sql', 'insert into public.audit_events (action) values (1) on conflict (action) do nothing;\ninsert into public.audit_events (action) values (2);\n'), 1, 'A04 (g) FALSE NEGATIVE: one guarded INSERT must not whitelist a blind INSERT in the same file');
  assert.equal(run('vms-comment-drop.sql', '-- rollback: DROP TABLE public.staging_note;\ncreate index if not exists ix_w15c on public.courses (author_id);\n'), 0, 'V19-79: a DROP TABLE named in a comment is inert and must not doom a clean file');
  assert.equal(run('vms-string-drop.sql', "do $$ begin execute 'DROP TABLE public.courses'; end $$;\n"), 1, 'V19-79 boundary: string literals are PRESERVED for the destructive scan (EXECUTE payload risk)');
  assert.equal(run('vms-references.sql', 'create table if not exists public.ref_fixture (id uuid primary key, rev uuid not null references public.hosted_only_ref(id));\nalter table public.ref_fixture enable row level security;\n'), 0, 'V19-81 follow-up: REFERENCES t(col) is a table FK clause, not an unknown function call (0047/course_revisions class)');
});

// ---- R16: V19-87 — the DELIVERED operator artifact must be current (content gate) ----
// The W1.8c code proved the procedure, but the operator follows
// artifacts/…/hosted-migration-manifest/batch-preview-*/steps/. Gate by CONTENT,
// not mtime (mtime is unreliable across clone/checkout — A04's proposed
// "mtime predates ROLLOUT_MANIFEST.md" would false-red): newest steps/ dir must
// exist, carry exactly the freshly-derived staged set, and every step
// file's sha256 must equal what stage.stepSql() produces RIGHT NOW. Root
// MANIFEST.json (stage-hosted-batch.cjs:227 writes path.join(base, 'MANIFEST.json'))
// must ALSO exist and match all staged stepSha256 digests.
function verifyDeliveredBatch(baseDir, expected) {
  const dirs = fs.readdirSync(baseDir).filter((n) => /^batch-preview-/.test(n) && fs.statSync(path.join(baseDir, n)).isDirectory());
  assert.ok(dirs.length, 'no batch-preview-* directory exists at all — --emit-batch was never delivered to the evidence tree');
  const newest = dirs.sort().at(-1); // ISO names sort chronologically
  const stepsDir = path.join(baseDir, newest, 'steps');
  assert.ok(fs.existsSync(stepsDir), 'newest batch ' + newest + ' has NO steps/ (pre-V19-80 artifact shape) — rerun stage-hosted-batch.cjs --emit-batch');
  const onDisk = fs.readdirSync(stepsDir).sort();
  assert.equal(onDisk.length, expected.length, newest + '/steps has ' + onDisk.length + ' files, expected ' + expected.length);
  assert.deepEqual(onDisk, expected.map((e) => e.name).sort(), newest + '/steps membership != live staged set');
  const manPath = path.join(baseDir, 'MANIFEST.json');
  assert.ok(fs.existsSync(manPath), 'root MANIFEST.json missing at ' + manPath + ' (stage-hosted-batch.cjs:227 writes outDir/MANIFEST.json)');
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  assert.equal((man.migrations || []).filter((m) => m.stepSha256).length, expected.length, 'MANIFEST.json must carry stepSha256 for all ' + expected.length + ' steps');
  for (const e of expected) {
    const m = (man.migrations || []).find((row) => path.basename(row.stepFile || '') === e.name);
    assert.ok(m, 'MANIFEST.json missing step entry for ' + e.name);
    assert.equal(m.stepSha256, e.sha, 'MANIFEST.json stepSha256 stale for ' + e.name);
  }
  for (const e of expected) {
    const bytes = fs.readFileSync(path.join(stepsDir, e.name));
    const got = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(got, e.sha, newest + '/steps/' + e.name + ' bytes are STALE vs stepSql() output — rerun --emit-batch');
  }
}

t(`R16: newest batch-preview steps/ + root MANIFEST.json == live ${stage.allEntries().length}-member staged set byte-for-byte`, () => {
  const base = process.env.BEUN_HOSTED_CAPTURE_DIR
    ? path.resolve(root, process.env.BEUN_HOSTED_CAPTURE_DIR)
    : path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
  if (process.env.GITHUB_ACTIONS === 'true' && !fs.existsSync(base)) {
    return;
  }
  const expected = stage.allEntries().map(([key, version]) => {
    const src = stage.sourceFile(key);
    const source = path.basename(src);
    const targetName = source.startsWith(version + '_') ? source : version + '_' + source;
    return { name: targetName, sha: crypto.createHash('sha256').update(stage.stepSql(src, source, version)).digest('hex') };
  });
  assert.equal(expected.length, 35, 'staged set must be 35 (V24-A03-D1 adds 0067; A03 wave adds 0068)');
  verifyDeliveredBatch(base, expected);

  // Synthetic tamper checks: missing or stale root MANIFEST.json MUST fail (cannot dead-code skip).
  const fx = path.join(outDir, 'r16-fixture');
  fs.rmSync(fx, { recursive: true, force: true });
  const fxSteps = path.join(fx, 'batch-preview-2026-12-14T00-00-00-000Z', 'steps');
  fs.mkdirSync(fxSteps, { recursive: true });
  const mini = [{ name: '20261212090001_0037.sql', sha: crypto.createHash('sha256').update('SELECT 1;\n').digest('hex') }];
  fs.writeFileSync(path.join(fxSteps, mini[0].name), 'SELECT 1;\n');
  assert.throws(() => verifyDeliveredBatch(fx, mini), /root MANIFEST\.json missing/, 'missing root MANIFEST.json must fail');
  fs.writeFileSync(path.join(fx, 'MANIFEST.json'), JSON.stringify({ migrations: [{ stepFile: 'batch/steps/' + mini[0].name, stepSha256: 'deadbeef' }] }));
  assert.throws(() => verifyDeliveredBatch(fx, mini), /stepSha256 stale/, 'stale root MANIFEST.json must fail');
  fs.writeFileSync(path.join(fx, 'MANIFEST.json'), JSON.stringify({ migrations: [{ stepFile: 'batch/steps/' + mini[0].name, stepSha256: mini[0].sha }] }));
  verifyDeliveredBatch(fx, mini);
});

// ---- R17: V19-55 + V19-51 — pendingWebReview shrink-only ceiling + justification enforcement ----
t('V19-55: pendingWebReview is shrink-only, requires justification, rejects stale entries, and media_assets is caller-backed', () => {
  assert.equal(typeof audit.evaluateWritableAllowlist, 'function', 'audit must export evaluateWritableAllowlist');
  assert.ok(audit.AUTHENTICATED_WRITABLE_ALLOWLIST && audit.AUTHENTICATED_WRITABLE_ALLOWLIST.media_assets, 'media_assets has proven web caller (supabase.ts:1702) and belongs in AUTHENTICATED_WRITABLE_ALLOWLIST');
  assert.deepEqual(Object.keys(audit.PENDING_WEB_REVIEW).sort(), ['lesson_assets', 'questions'], 'pendingWebReview must shrink to lesson_assets + questions only');
  assert.deepEqual([...audit.FROZEN_PENDING_WEB_CEILING].sort(), ['lesson_assets', 'questions'], 'frozen ceiling must forbid expanding pendingWebReview');

  const expectedLive = [...Object.keys(audit.AUTHENTICATED_WRITABLE_ALLOWLIST), ...Object.keys(audit.PENDING_WEB_REVIEW)].sort();
  assert.equal(expectedLive.length, 29, 'expected 29 authenticated-writable tables in current chain after 0064 revoke');
  assert.deepEqual(audit.evaluateWritableAllowlist(expectedLive), [], 'current 30 writable tables must pass cleanly');

  // 1) Parking a new table in pendingWebReview MUST fail even with a justification string
  const expandedPending = { ...audit.PENDING_WEB_REVIEW, rogue_table: 'parked here to dodge review' };
  const f1 = audit.evaluateWritableAllowlist([...expectedLive, 'rogue_table'], { pending: expandedPending });
  assert.ok(f1.some((m) => /pendingWebReview.*shrink|ceiling|rogue_table/i.test(m)), 'expanding pendingWebReview must fail: ' + f1.join('; '));

  // 2) Adding a table to allow without a meaningful caller citation MUST fail
  const unjustifiedAllow = { ...audit.AUTHENTICATED_WRITABLE_ALLOWLIST, rogue_table: '   ' };
  const f2 = audit.evaluateWritableAllowlist([...expectedLive, 'rogue_table'], { allow: unjustifiedAllow });
  assert.ok(f2.some((m) => /justification|rogue_table/i.test(m)), 'empty allowlist justification must fail: ' + f2.join('; '));

  // 3) Stale non-writable entry (V19-55 enrollments class) in allow or pending MUST fail
  const staleAllow = { ...audit.AUTHENTICATED_WRITABLE_ALLOWLIST, enrollments: 'stale historical entry' };
  const f3 = audit.evaluateWritableAllowlist(expectedLive, { allow: staleAllow });
  assert.ok(f3.some((m) => /stale.*enrollments|enrollments.*not writable/i.test(m)), 'stale non-writable allow entry must fail: ' + f3.join('; '));
});

// ---- R18: V19-89 — 0016/0038/0047 document 202611300001 web-core baseline dependency ----
t('V19-89: 0016, 0038 and 0047 declare web-core (202611300001) dependency in DEPS and ROLLOUT_MANIFEST.md', () => {
  for (const k of ['0016', '0038', '0047']) {
    assert.match(String(gen.DEPS[k] || ''), /202611300001/, 'DEPS[' + k + '] must cite 202611300001 web-core baseline');
  }
  const committed = fs.readFileSync(path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md'), 'utf8');
  for (const f of ['0016_fk_indexes.sql', '0038_course_review_revisions.sql', '0047_revision_lesson_media.sql']) {
    const row = committed.split(/\r?\n/).find((l) => l.startsWith('| ' + f + ' |'));
    assert.ok(row, 'manifest row missing for ' + f);
    assert.match(row, /202611300001/, f + ' row in ROLLOUT_MANIFEST.md must cite 202611300001');
  }
  assert.match(committed, /202611300001_web_core\.sql/, 'ROLLOUT_MANIFEST.md must state the 202611300001_web_core.sql baseline precondition');
});

// ---- R19: V19-90 — db:check wired in package.json + CI workflow, and single-repo CI checkout degrades safely ----
t('V19-90: package.json defines db:check, ci.yml runs npm run db:check, and GITHUB_ACTIONS without gitignored/sibling dirs exits 0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts && pkg.scripts['db:check'], 'package.json scripts["db:check"] must exist');
  assert.match(pkg.scripts['db:check'], /test-gen-rollout-manifest\.cjs/, 'db:check must run test-gen-rollout-manifest.cjs');
  assert.match(pkg.scripts['db:check'], /test-migration-security-audit\.cjs/, 'db:check must run test-migration-security-audit.cjs');
  const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(ci, /npm run db:check/, '.github/workflows/ci.yml must run npm run db:check');

  if (process.env.BEUN_IN_CI_SIM === '1') return;
  const absentDir = path.join(outDir, 'definitely-absent-dir');
  const simEnv = {
    ...process.env,
    BEUN_IN_CI_SIM: '1',
    GITHUB_ACTIONS: 'true',
    BEUN_HOSTED_CAPTURE_DIR: absentDir,
    BEUN_SHARED_MIGRATIONS: absentDir,
    BEUN_AUDIT_REPORT: path.join(outDir, 'ci-sim-audit.json'),
  };
  cp.execFileSync(process.execPath, [path.join(__dirname, 'test-gen-rollout-manifest.cjs')], { env: simEnv, stdio: 'pipe' });
  cp.execFileSync(process.execPath, [path.join(__dirname, 'test-migration-security-audit.cjs')], { env: simEnv, stdio: 'pipe' });
});

const failed = results.filter(([ok]) => !ok).length;
console.log('\n' + (failed ? 'FAIL ' : 'PASS ') + results.length + ' checks, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
