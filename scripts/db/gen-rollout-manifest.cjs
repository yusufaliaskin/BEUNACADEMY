#!/usr/bin/env node
/*
 * Generates supabase/ROLLOUT_MANIFEST.md from local migration files and the
 * read-only hosted catalog captures in
 * artifacts/verification/hosted-migration-manifest/. No database access,
 * no secrets, no hosted writes. Re-run: node scripts/db/gen-rollout-manifest.cjs
 * W1.2 tooling repair (A03, 2026-12-14):
 *   --out <file.md>   write generated output somewhere OTHER than the committed
 *                     file (scratch review). Loud FAIL summary; exit 3 if any
 *                     FAIL-UNPROVEN/review-fallthrough rows remain.
 *   --check <a> <b>   compare two manifest files ignoring the volatile
 *                     'Generated:' timestamp line; exit 1 on drift, naming the
 *                     differing sections. Never writes.
 *   plain run         writes the committed file (unchanged behaviour).
 *   import          side-effect free; exports { PENDING_NUMERIC_RE, DEPS, MODES,
 *                     UNPROVEN, deployPath, modeFor, collectRows, renderManifest,
 *                     writeManifest } for scripts/db/test-gen-rollout-manifest.cjs.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const migDir = path.join(root, 'supabase', 'migrations');
const base = process.env.BEUN_HOSTED_CAPTURE_DIR
  ? path.resolve(root, process.env.BEUN_HOSTED_CAPTURE_DIR)
  : path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
const read = (p) => fs.readFileSync(p, 'utf8');
const readJson = (p) => JSON.parse(read(p));

const strip = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n').toLowerCase();
// remove dollar-quoted bodies (DO blocks / function bodies) so heuristics measure
// what runs at top level; DDL inside bodies lives behind EXECUTE existence guards
const stripBodies = (s) => s.replace(/\$\$[\s\S]*?\$\$/g, '/*b*/').replace(/\$([a-z_0-9]+)\$[\s\S]*?\$\1\$/g, '/*b*/');

// ---- hosted object sets (2026-12-12 capture; gitignored in single-repo CI checkouts) ----
const H = path.join(base, 'hosted-2026-12-12');
const hasHostedCapture = fs.existsSync(H) && fs.existsSync(path.join(base, 'hosted-ledger-map.json'));
const hosted = hasHostedCapture ? {
  tables: new Set(readJson(path.join(H, '02-tables.json')).map((x) => x.name)),
  routines: new Set(readJson(path.join(H, '03-routines.json')).map((x) => x.name)),
  policies: new Set(readJson(path.join(H, '04-policies.json')).map((x) => x.tablename + '.' + x.policyname)),
  views: new Set(readJson(path.join(H, '10-views.json')).map((x) => x.name)),
  indexes: new Set([...readJson(path.join(H, '15-fk-indexes.json')), ...readJson(path.join(H, '20-v14f-indexes.json'))].map((x) => x.indexname)),
  triggers: new Set([...readJson(path.join(H, '16-triggers.json')), ...readJson(path.join(H, '18-storage-triggers.json'))].map((x) => x.tgname)),
} : {
  tables: new Set(), routines: new Set(), policies: new Set(), views: new Set(), indexes: new Set(), triggers: new Set(),
};

const ledger = hasHostedCapture
  ? new Map(readJson(path.join(base, 'hosted-ledger-map.json')).rows.map((r) => [r.localFile, r.version]))
  : new Map();

// ---- per-file object extraction + idempotency + destructiveness ----
// V19-66 (A04, 2026-12-14): the old case-sensitive test published 0061/0062 as
// non-transactional because they spell uppercase BEGIN;/COMMIT;. Postgres is
// case-insensitive here, so the classifier must be too.
const isTransactional = (raw) => /^\s*begin\s*;/im.test(raw) && /commit\s*;/im.test(raw);

function analyze(file) {
  const raw = read(path.join(migDir, file));
  const sql = strip(raw);
  const names = (re) => [...new Set([...sql.matchAll(re)].map((m) => m[1]))];
  const objs = {
    tables: names(/create table (?:if not exists )?(?:public\.|app_private\.)?([a-z_0-9]+)/g),
    routines: names(/create (?:or replace )?function (?:public\.|app_private\.)?([a-z_0-9]+)/g),
    policies: names(/create policy ([a-z_0-9]+)/g),
    policyTables: [...sql.matchAll(/create policy [a-z_0-9]+ on (?:public\.)?([a-z_0-9]+)/g)].map(() => null).filter(Boolean),
    views: names(/create (?:or replace )?view (?:public\.)?([a-z_0-9]+)/g),
    indexes: names(/create (?:unique )?index (?:concurrently )?(?:if not exists )?([a-z_0-9]+)/g),
  };
  // policies need table-qualified hosted names; pair via same-line scan on raw
  objs.policies = [...raw.matchAll(/create\s+policy\s+([a-z_0-9]+)\s+on\s+(?:public\.)?([a-z_0-9]+)/gi)].map((m) => m[2].toLowerCase() + '.' + m[1].toLowerCase());
  const present = [];
  const total = [];
  for (const t of objs.tables) if (hosted.tables.has(t)) { present.push('T:' + t); total.push('T:' + t); } else total.push('T:' + t);
  for (const r of objs.routines) { total.push('R:' + r); if (hosted.routines.has(r)) present.push('R:' + r); }
  for (const p of objs.policies) { total.push('P:' + p); if (hosted.policies.has(p)) present.push('P:' + p); }
  for (const v of objs.views) { total.push('V:' + v); if (hosted.views.has(v)) present.push('V:' + v); }
  for (const i of objs.indexes) { total.push('I:' + i); if (hosted.indexes.has(i)) present.push('I:' + i); }
  const declared = total.length;
  const found = present.length;
  // heuristics run on body-stripped SQL (what executes at top level); the
  // full-text run is kept to label guarded files instead of misflagging them
  const marks = (s) => {
    const bad = [];
    if ([...s.matchAll(/create table (?!if not exists)/g)].length) bad.push('bare CREATE TABLE');
    if ([...s.matchAll(/create (?:unique )?index (?!concurrently)(?! if not exists)(?!concurrent)/g)].filter((m) => !/if not exists/.test(s.slice(Math.max(0, m.index), m.index + 60))).length) bad.push('bare CREATE INDEX');
    if ([...s.matchAll(/create (?:or replace )?function (?!public\.|app_private\.)/g)].length || [...s.matchAll(/create function/g)].length) bad.push('bare CREATE FUNCTION');
    for (const m of s.matchAll(/create policy ([a-z_0-9]+)/g)) {
      if (!new RegExp('drop policy if exists\\s+' + m[1]).test(s)) bad.push('unprotected CREATE POLICY ' + m[1]);
    }
    if ([...s.matchAll(/alter table [a-z_.]+ add column (?!if not exists)[a-z_0-9]+/g)].length && !/if not exists/.test(s)) {
      bad.push('bare ADD COLUMN');
    }
    for (const m of s.matchAll(/insert into ([a-z_.]+)/g)) {
      const seg = s.slice(m.index, m.index + 900);
      if (!/on conflict/.test(seg)) bad.push('INSERT w/o ON CONFLICT on ' + m[1]);
    }
    for (const m of s.matchAll(/create trigger (?!if not exists)?([a-z_0-9]+)/g)) {
      if (!new RegExp('drop trigger if exists\\s+([a-z_0-9]+)\\s+on[^;]*' + m[1] + '|drop trigger if exists\\s+' + m[1]).test(s)) bad.push('unprotected CREATE TRIGGER ' + m[1]);
    }
    if (/drop function(?! if exists)/.test(s)) bad.push('bare DROP FUNCTION');
    if (/drop view(?! if exists)/.test(s)) bad.push('bare DROP VIEW');
    return bad;
  };
  const dcount = (s) => [...s.matchAll(/drop\s+table\s+(?!if exists)/g)].length
    + [...s.matchAll(/drop\s+column\s+(?!if exists)/g)].length
    + [...s.matchAll(/drop\s+(?:function|view|index)\s+(?!if exists)/g)].length
    + (/truncate\s+table/.test(s) ? 1 : 0);
  const delc = (s) => [...s.matchAll(/delete\s+from/g)].length;
  const hb = stripBodies(sql);
  const bad = marks(hb), badFull = marks(sql);
  const dt = dcount(hb), df = dcount(sql), dlT = delc(hb), dlF = delc(sql);
  const transactional = isTransactional(raw);
  return {
    declared, found, present: present.slice(0, 4),
    applied: declared > 0 && found === declared ? 'yes' : declared === 0 ? 'n/a (no new objects)' : found === 0 ? 'no' : 'PARTIAL ' + found + '/' + declared,
    idempotent: bad.length === 0
      ? (declared === 0 && !/insert into/.test(hb) ? 'n/a' : badFull.length ? 'yes (guarded: DO/EXECUTE bodies)' : 'yes')
      : 'no: ' + bad.slice(0, 3).join(' ; ') + (bad.length > 3 ? ' (+' + (bad.length - 3) + ')' : ''),
    destructive: dt || dlT ? 'drops:' + dt + ' deletes:' + dlT : (df || dlF) ? 'none (body-only: drops:' + df + ' deletes:' + dlF + ')' : 'none',
    transactional,
  };
}

// ---- deploy path (one of: CLI | DIRECT_SQL+LEDGER_INSERT | NOT_APPLICABLE) ----
// GENERIC pending range: every numeric migration 0037-0099 not in the hosted
// ledger is CLI-invisible (Supabase CLI 3.6.0 lists only <timestamp>_name.sql)
// and must be applied DIRECT_SQL+LEDGER_INSERT. Future files (0063, 0070, ...)
// are picked up automatically — no per-file hardcoding.
const PENDING_NUMERIC_RE = /^00(?:3[7-9]|[4-9]\d)_/;
function deployPath(r) {
  const f = r.f;
  if (/^2026\d{10}_/.test(f)) return 'CLI';                       // timestamp-named, ledger-recorded by CLI
  if (PENDING_NUMERIC_RE.test(f)) {                               // pending numeric chain (generic 0037-0099)
    if (f === '0035_role_architecture_instructor_workspaces.sql') return 'NOT_APPLICABLE';
    return 'DIRECT_SQL+LEDGER_INSERT';
  }
  // everything else: 0001-0011 (replay-forbidden), 0012/0013 (local-only), v16 legacy
  // (superseded by repack), applied-hosted files, web-baseline names -> nothing to deploy
  return 'NOT_APPLICABLE';
}

const DEPS = {
  '0016': 'web-core (202611300001)',
  '0037': '0035', '0038': 'web-core (202611300001),0035,0037', '0039': '0035,0038', '0040': '0038', '0041': '0038',
  '0042': '0041', '0043': '0039', '0044': '0038,0041', '0045': '0044', '0046': '0045',
  '0047': 'web-core (202611300001),0039,0045', '0048': '0046', '0049': '0035', '0050': '0035', '0051': '0015',
  '0052': '0014', '0053': '0035-0052,v16', '0054': '0035,0037,0038', '0055': '0021,0037',
  '0056': 'storage,0035,0053', '0057': '0035,0037', '0058': '0037,0057', '0059': '0049,0052,0053',
  '0060': '0035,0053', '0061': '0037,0057,0058', '0062': '0061,0015', '0063': '0003,0006,0015,0030,0034,0040,0045,0049,0062', '0064': '0015,0035,0051,0062,0063', '0065': 'web-core (202611300001),0064', '0066': '0022,0024,0045,0053', '0067': '0021', '0068': '0049,0063', 'v16_push_devices.sql': 'auth.users',
  '20261213120000_v16_push_device_registry.sql': '0037 (replaces legacy v16 slot; content-independent)',
  '20261213130000_reconcile_0035_role_architecture.sql': '0035 objects only',
  '20261213150000_hosted_only_parity_backfill.sql': 'web baseline + 0035 is_admin; hosted no-op',
};

// Files whose hosted presence CANNOT be classified from local evidence get an
// explicit FAIL mode (never a silent review/UNKNOWN fallthrough). The map is
// the mechanism; resolution requires named evidence.
// RESOLVED 2026-12-14 (W1.4, approval A00, read-only SELECT on pg_indexes —
// project ref masked): 0054's six index names (course_assignments_assigned_by_idx,
// courses_reviewed_by_idx, audit_events_actor_id_idx, instructor_invitations_invited_by_idx,
// instructor_invitations_accepted_profile_id_idx, course_revisions_reviewed_by_idx)
// returned 0/6 rows hosted -> genuinely NOT applied; the batch step is safe and
// must run. Recorded as a MODES entry with the probe citation.
const UNPROVEN = {};

// ---- staged-batch single source of truth (W1.3) ----
// Tail numeric migrations (>=0061) get deterministic CLI-visible ledger keys
// 202612140900NN where NN = number-60, and one-line stage notes. stage-hosted-
// batch.cjs DERIVES its tail entries from these instead of a hand-maintained
// literal, so 0062 (and any future 0063+) can no longer silently drop out.
function deriveStageKey(ver) {
  const n = Number(ver);
  if (!Number.isInteger(n) || n < 61 || n > 99) return null;
  return '202612140900' + String(n - 60).padStart(2, '0');
}
const STAGE_NOTES = {
  '0061': ['authoritative reconciliation of locked invitation delivery claims', 'One SECURITY DEFINER RPC + its EXECUTE grant; reads auth.users evidence, no data rewrite, rollback is one REVOKE.'],
  '0062': ['least-privilege direct-DML revoke (additive hardening)', 'REVOKE-only; contact_messages guarded by to_regclass; final_answer_options deliberately untouched; rollback = documented GRANT block.'],
  '0063': ['DB1 atomic RPC contracts, CAS, idempotency & submit hardening', 'Additive columns + SECURITY DEFINER v2 RPCs + operation_idempotency RLS lock; preserves 0001..0062 history; rollback = REVOKE EXECUTE.'],
  '0064': ['revoke direct write DML on final_answer_options', 'REVOKE-only (INSERT/UPDATE/DELETE revoked; SELECT kept for getFinalEditor under admin/owner RLS); rollback = GRANT.'],
  '0065': ['grant service_role INSERT on audit_logs for account-delete', 'Additive GRANT-only (INSERT on public.audit_logs to service_role; required by canonical account-delete Edge Function); rollback = REVOKE INSERT.'],
  '0066': ['guard absent saved_items in api_publish_course_revision', 'Replaces api_publish_course_revision to check lesson_bookmarks/lesson_highlights and guard saved_items via to_regclass; rollback = restore 0045 definition.'],
  '0067': ['close A02-D1 direct deletion-request bypass', 'Additive guard trigger + service_role-only SECURITY DEFINER RPC + tightened own_insert policy; deletion rows only via account-delete Edge path; rollback = header DROP block + 0021 policy restore.'],
  '0068': ['deterministic learning-path ordering (unique positions)', 'Additive: guarded duplicate-position normalization (no-op on current hosted state), UNIQUE (position) on learning_paths and UNIQUE (path_id, position) on learning_path_courses, plus a BEFORE INSERT trigger that assigns the next free position when the writer omits it; rollback = header DROP block.'],
};
// Hand-appended narrative sections the approval package depends on. The
// generator copies each VERBATIM from the committed manifest (structural
// manual sections cannot live in a scripts/db sidecar this turn because
// supabase/** is frozen; verbatim passthrough keeps git review trivial:
// content in == content out, byte-for-byte). Missing section = hard throw.
const PROTECTED_MANUAL = [
  '## Local gate results (V14.1, 2026-12-14, real commands)',
  '## Local gate results (V14.2, 2026-12-14, real commands)',
  '## P02 exact live change list (28 steps; NOTHING executed)',
  '## W1 hand-appended entries (2026-12-14, A03',
];
function extractProtected(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^## /.test(lines[i])) continue;
    if (PROTECTED_MANUAL.some((p) => lines[i].startsWith(p))) {
      let j = i + 1;
      while (j < lines.length && !/^## /.test(lines[j])) j++;
      // normalize trailing blank lines so repeated regeneration stays stable
      let end = j;
      while (end > i + 1 && lines[end - 1].trim() === '') end--;
      blocks.push(lines.slice(i, end).join('\n'));
      i = j - 1;
    }
  }
  return blocks;
}

const MODES = {
  '0035_role_architecture_instructor_workspaces.sql': 'ledger repair via 20261213130000 (no DDL re-run)',
  '0054_fk_indexes_role_tables.sql': 'BATCH after 0053 (6 FK indexes). PROVEN ABSENT hosted: approved read-only P5 pg_indexes probe 2026-12-14 returned 0/6 names -> genuinely pending; step must run. V19-64 pre-apply correction (2026-12-14, proven applied nowhere first): statements are now CREATE INDEX IF NOT EXISTS, so a retry after partial failure cannot raise 42P07 or wedge step 19; the frozen preview bundle digest changes as a result.',
  'v16_push_devices.sql': 'legacy — superseded in batch by 20261213120000; never push by this name',
  '20261213120000_v16_push_device_registry.sql': 'BATCH step after 0059/0060 (v16 slot)',
  '20261213130000_reconcile_0035_role_architecture.sql': 'BATCH final numeric-pending step (ledger convergence); 0061/0062 stage after it (keys 20261214090001/2)',
  '20261213150000_hosted_only_parity_backfill.sql': 'BATCH after 20261213130000 (hosted no-op; faithful-restore recipe; see header for trigger approval item)',
  '0060_security_definer_contract_hardening.sql': 'BATCH after 0056-0059 (privileges only)',
  '0061_invite_delivery_reconciliation.sql': 'BATCH after 20261213130000/150000 (staged key 20261214090001; invite-delivery reconcile RPC + authenticated EXECUTE; deps 0037,0057,0058). A04 audit hardened in-place (0061 applied nowhere): F2 status<>pending->not_pending (mirrors 0057), F1 NULL-or-in-flight delivery_requested_at->reconcile_too_soon, F4 email match filtered is_sso_user=false ORDER BY created_at DESC,id LIMIT 1, F3 delivered only when delivery_requested_at<=invited_at; F5 lower(email) seq-scan documented as accepted inherited cost (no index on Supabase-managed auth.users)',
  '0062_least_privilege_direct_dml.sql': 'BATCH after 0061, last (staged key 20261214090002; additive least-privilege REVOKE only; contact_messages to_regclass-guarded; final_answer_options deliberately untouched)',
  '0063_db1_atomic_contracts_and_cas.sql': 'BATCH after 0062, last (staged key 20261214090003; additive atomic v2 RPCs, CAS, operation_idempotency RLS lock, submit/enroll hardening)',
  '0064_revoke_final_answer_options_dml.sql': 'BATCH after 0063, last (staged key 20261214090004; revokes INSERT/UPDATE/DELETE on final_answer_options after API2-RPC-1; SELECT retained for getFinalEditor RLS)',
  '0065_account_delete_service_grants.sql': 'BATCH after 0064, last (staged key 20261214090005; grants INSERT on public.audit_logs to service_role for account-delete audit logging)',
  '0066_fix_publish_revision_saved_items.sql': 'HELD pending owner approval (staged key 20261214090006; fixes 42P01 saved_items in api_publish_course_revision)',
  '0067_guard_direct_deletion_requests.sql': 'HELD pending owner approval (staged key 20261214090007; closes A02-D1 direct PostgREST deletion-request bypass; Edge deploy of patched account-delete MUST land in the same wave — capture predates the 0061-0066 ledger applications, so re-capture the ledger before apply)',
  '0068_learning_path_position_uniqueness.sql': 'HELD pending owner approval (staged key 20261214090008; deterministic learning-path ordering: unique positions + insert-time position assignment; guards the api_save_learning_path_v2 position omission proven on hosted)',
};

// ---- mode cascade: every pending step resolves to a BATCH/FAIL/repair mode;
// the old silent 'review:' fallthrough is retained only as a loudly-counted
// inconsistency marker (see loudStatus) that fails write-mode exit codes ----
function modeFor(r) {
  const ver = r.f.split('_')[0];
  if (MODES[r.f]) return MODES[r.f];
  if (UNPROVEN[ver] && !r.ledger && r.deploy === 'DIRECT_SQL+LEDGER_INSERT') return UNPROVEN[ver];
  if (/^00(?:0[1-9]|1[01])_/.test(r.f)) return 'NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables)';
  if (r.f === '0012_lesson_video_versions.sql' || r.f === '0013_text_manifest_rich_blocks.sql') return 'local-only; excluded from batch (no client callers)';
  if (r.ledger) return 'already applied hosted';
  if (/^00(?:2[1-9]|3[0-4])_/.test(r.f) && r.applied !== 'no') return 'applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply';
  if (/^00(?:3[0-4])_/.test(r.f) && r.applied === 'no') return 'REVIEW: unrecorded and objects absent — confirm web lineage before any batch';
  if (PENDING_NUMERIC_RE.test(r.f) && !r.ledger) return 'BATCH step (pending; order per stage-hosted-batch.cjs)';
  if (r.applied === 'yes' && !r.ledger) return 'present hosted (web-baseline provenance); no ledger row — do not re-apply';
  return 'review: ' + r.applied;
}

function collectRows() {
  if (!hasHostedCapture) {
    throw new Error('hosted catalog capture absent at ' + base + ' — refusing to fabricate rollout classification without hosted-2026-12-12/ and hosted-ledger-map.json');
  }
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  const rows = files.map((f) => ({ f, ...analyze(f), ledger: ledger.get(f) || null }));
  for (const r of rows) r.deploy = deployPath(r);
  for (const r of rows) r.mode = modeFor(r);
  return rows;
}

// markdown-safe cell: escape pipes, flatten newlines, drop backticks
const cell = (v) => String(v).replace(/\r?\n/g, ' ').replace(/`/g, '').replace(/\|/g, '\\|');

function renderManifest(opts = {}) {
  const rows = collectRows();
  const L = [];
  L.push('# BEÜN Academy — Supabase rollout manifest');
  L.push('');
  L.push('Generated: ' + (opts.generatedAt || new Date().toISOString()) + ' by `scripts/db/gen-rollout-manifest.cjs` (re-runnable, read-only).');
  L.push('Evidence: `artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/` catalog captures (55 tables, 89 routines, 156+ policies, RLS on every table) + `hosted-2026-12-13/` definer/capture set + `hosted-ledger-map.json`.');
  L.push('Hosted project: `uyallpcykygkdcezpgym` (production). NOTHING in this manifest has been applied; every hosted step needs explicit user approval.');
  L.push('');
  L.push('## CLI filename defect and the batch key space');
  L.push('');
  L.push('- Supabase CLI 3.6.0 lists only `<timestamp>_name.sql` files; numeric `00xx_*` files are listed with an empty remote column and `v13f_/v14_/v14f_/v16_` files are skipped entirely.');
  L.push('- The 30 hosted ledger rows (timestamped versions) correspond to local files only via object evidence (see `HOSTED_LEDGER_MAP.md`; 25 mapped, 5 web-owned v13 rows, 0 mismatches).');
  L.push('- `v16_push_devices.sql` (legacy name) is therefore not deployable through the ledger. Fix: `20261213120000_v16_push_device_registry.sql` is a byte-equivalent, already-idempotent repack with a CLI-recognised version; the legacy file stays untouched for history. `stage-hosted-batch.cjs` should now select the repacked file.');
  L.push('- DECISION (audit 2026-12-13): `0060_security_definer_contract_hardening.sql` stays numeric under `DIRECT_SQL+LEDGER_INSERT`, together with the rest of the pending 0037-0060 chain. Renaming only 0060 would split one batch across two ledger semantics (CLI-applied 0060 but CLI-skipped predecessors) with no parity gain; a direct `db push` today would still not apply its predecessors. If a pure-CLI route is ever chosen, every pending numeric file must be repacked to timestamps, not just 0060. The same rule now covers 0061 (invite-delivery reconcile RPC) and 0062 (least-privilege direct-DML revoke) automatically: the pending-numeric classifier is the generic 0037-0099 numeric range, so future numeric migrations join the DIRECT_SQL+LEDGER_INSERT class without editing this generator.');
  L.push('- `0035` was applied hosted with NO ledger row (all 3 tables + 28 functions + the 0035 storage policies verified present). Fix: `20261213130000_reconcile_0035_role_architecture.sql` re-verifies every object catalog-guarded (policies checked across `public` + `storage`; the guard list is 37 because 0039 retires `course_media_update`), aborts the batch on any mismatch (fail-closed), and inserts the `0035` ledger row ON CONFLICT DO NOTHING. Rollback: delete rows `0035`, `20261213130000` from `supabase_migrations.schema_migrations`; no schema was created or dropped.');
  L.push('');
  L.push('## Per-migration rollout table');
  L.push('');
  L.push('Columns: applied-hosted = object evidence vs 2026-12-12 capture (not filename). ledger = hosted `schema_migrations` version mapped to this file. deploy path = see legend below. mode = rollout action.');
  L.push('');
  L.push('Precondition (V19-89): the mobile chain from `0012+` presupposes the shared web-core baseline (`../BEUN Academy Web/supabase/migrations/202611300001_web_core.sql` + `202611300002` / `202612010001` / `202612010002`), which creates `public.course_revisions` (`202611300001:371`, referenced by `0016`, `0038`, `0047`, `0054`) and enables RLS on five shared tables; a mobile-only replay without web-core fails at `0016_fk_indexes.sql:14` with `42P01`.');
  L.push('');
  L.push('| file | objects | applied-hosted | ledger | depends-on | idempotent | destructive | tx | deploy path | mode |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const ver = r.f.split('_')[0];
    L.push('| ' + [r.f, r.declared, r.applied, r.ledger || '—', (ver in DEPS ? DEPS[ver] : (r.f in DEPS ? DEPS[r.f] : '—')), r.idempotent, r.destructive, r.transactional ? 'yes' : 'no', r.deploy, r.mode].map(cell).join(' | ') + ' |');
  }
  L.push('');
  L.push('## Deploy path legend (command shapes; nothing executed)');
  L.push('');
  const tally = { CLI: 0, 'DIRECT_SQL+LEDGER_INSERT': 0, NOT_APPLICABLE: 0 };
  for (const r of rows) tally[r.deploy]++;
  // SELF-CHECK (W1.2): every number below derives from the row list; any
  // internal inconsistency aborts loudly instead of printing a plausible table.
  if (tally.CLI + tally['DIRECT_SQL+LEDGER_INSERT'] + tally.NOT_APPLICABLE !== rows.length) {
    throw new Error('generator inconsistency: class counts ' + JSON.stringify(tally) + ' do not sum to ' + rows.length + ' rows');
  }
  const pendingRows = rows.filter((r) => r.deploy === 'CLI' || r.deploy === 'DIRECT_SQL+LEDGER_INSERT');
  const failRows = rows.filter((r) => /FAIL-UNPROVEN/.test(r.mode));
  const reviewRows = rows.filter((r) => /^review:/.test(r.mode));
  L.push(`Tally: CLI ${tally.CLI} | DIRECT_SQL+LEDGER_INSERT ${tally['DIRECT_SQL+LEDGER_INSERT']} | NOT_APPLICABLE ${tally.NOT_APPLICABLE} (total ${rows.length}).`);
  L.push(`Pending batch steps: ${pendingRows.length} = numeric (DIRECT_SQL+LEDGER_INSERT) ${tally['DIRECT_SQL+LEDGER_INSERT']} + CLI (ledger-recorded) ${tally.CLI}. (Was 28 before 0061/0062; the 29-vs-28 committed-package disagreement was a stale-manifest artifact, now derived by this generator.)`);
  L.push(`Explicit FAIL steps: ${failRows.length}${failRows.length ? ' — ' + failRows.map((r) => r.f.split('_')[0]).join(', ') : ''}. Unclassified review fallthrough rows: ${reviewRows.length}${reviewRows.length ? ' — ' + reviewRows.map((r) => r.f).join(', ') : ''}.`);
  L.push('');
  L.push('- **CLI** — timestamp-named local file, ledger-recorded by the CLI itself. Shape: `supabase migration list --remote` (read-check parity) then, after approval, `supabase db push`; the CLI inserts the `schema_migrations` row. Today only `20261213120000` and `20261213130000` qualify directly; the staged APPROVAL_PACKAGE copies (20261212090001-24) are the CLI-admissible twins of the numeric pending files.');
  // V19-80 (A04 24 §4; V19-84 override 08 row 135): the procedure text must name
  // the UNWRAPPED body, because 23 of the 29 STAGED BATCH steps carry their own
  // transaction control (16 uppercase-wrapped + 7 lowercase-wrapped, including
  // the two wrapped timestamped twins — a DIRECT-class filter alone finds only
  // 21). The wrapped-step list is DERIVED from the real batch membership here —
  // it may never be hand-enumerated nor miss CLI-class staged entries.
  const stageMod = require('./stage-hosted-batch.cjs'); // lazy: stage requires gen (cycle-safe)
  const wrappedPending = stageMod.allEntries()
    .filter(([key]) => isTransactional(fs.readFileSync(stageMod.sourceFile(key), 'utf8')))
    .map(([key]) => key);
  L.push(`- **DIRECT_SQL+LEDGER_INSERT** — numeric-named pending file (0037-0062, generic 0037-0099 classifier): CLI 3.6.0 cannot sequence it, so the batch applies its content in one transaction and records the ledger explicitly. Shape (approval-gated, per step): \`BEGIN; SET LOCAL lock_timeout='5s'; <unwrapped body>; INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('<staged version>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;\` — \`<unwrapped body>\` means the file's statements with its own transaction control removed by \`unwrap()\` (\`scripts/db/prepare-atomic-preview.cjs:60-68\`, case-insensitive; it throws on any file whose controls are not exactly a first \`BEGIN;\` / last \`COMMIT;\` pair). NEVER paste verbatim file content into the wrapper: an inner \`COMMIT;\` ends the runner transaction before the ledger insert, leaving body-applied/ledger-missing drift on retry or session loss (V19-80). \`SET LOCAL lock_timeout='5s'\` is part of the shape (V19-84): this chain's non-CONCURRENTLY \`CREATE INDEX\`/\`ADD COLUMN\` statements on \`profiles/lessons/lesson_blocks/quizzes/mini_projects/support_requests\` take ACCESS EXCLUSIVE until the step commits, so without it a step queues indefinitely behind live reads; with it the lock attempt fails fast (55P03) and the ENTIRE step rolls back — body and ledger row together. \`node scripts/db/stage-hosted-batch.cjs --emit-batch\` writes every step ready-to-run as \`steps/<version>_<name>.sql\` through this same rule. The shape matters for the derived wrapped-batch set (${wrappedPending.length ? wrappedPending.join(', ') : 'none'} — ${wrappedPending.length} of 29); the remaining 6 steps (0049, 0050, 0051, 0052, v16, 0054) are already control-free and are pasted as-is. Via MCP \`execute_sql\` or linked psql; never via \`db push\` under the numeric name.`);
  L.push('- **NOT_APPLICABLE** — nothing to deploy: already applied hosted (ledger-mapped or verified present), replay-forbidden 0001-0011, local-only 0012/0013, superseded legacy `v16_push_devices.sql`, and 0035 whose repair runs through 20261213130000 instead of re-applying DDL.');
  L.push('');
  L.push('## Atomicity plan (0052 / 0053 / 0059 + revision publications)');
  L.push('');
  L.push('- 0052 (quiz-bridge definitions, working copy now RETAINS app_private USAGE — the two security_invoker catalog views depend on it) and 0059 (restores invoker privileges, scopes path policies) interlock: applying the old committed 0052 variant without 0053/0059 in the same transaction window risks a broken catalog view or a PUBLIC-readable policy gap. Staged-batch order (APPROVAL_PACKAGE.md): 0037→0052 → v16 slot (staged copy of the repack) → 0053 → 0054 → 0055 → 0056 → 0057 → 0058 → 0059 → 0060 → 20261213130000, each inside its own BEGIN/COMMIT, with 0052+0053+0059 treated as one no-interleave group; 0061 stages next (20261214090001), then 20261213150000, then 0062 last (20261214090002).');
  L.push('- A direct `supabase db push` of this repo instead sorts numeric files before the `20261213*` pair, so the v16 repack would land after 0060. Verified harmless: no pending migration, policy or deployed function references `push_devices`/`register_push_device`/`revoke_push_device` (the consuming Edge Function is undeployed).');
  L.push('- 0044/0045/0046 publication RPC replacements already run inside single transactions; the batch runner must not parallelise steps.');
  L.push('- Every pending numeric file is staged into the approval batch as a timestamped copy (20261212090001-20261212090024 + new 20261213* files) per `APPROVAL_PACKAGE.md`; hashes in `checksums.txt` bind content.');
  L.push('');
  L.push('## Security-definer hardening verdict (0060)');
  L.push('');
  L.push('- Hosted capture 2026-12-13: all 81 public SECURITY DEFINER routines already pin search_path; the local chain defines none unpinned (verified by `scripts/db/analyze-definer-hardening.cjs`). The 82 advisor warnings are the definer grants themselves, not mutable paths.');
  L.push('- 61 authenticated-executable SD routines audited contract-by-contract against `src/` + QA scripts + web repo + RLS policy expressions (`definer-hardening.json`, `contract-table.json`): 11 are called from hosted policies (keep EXECUTE; definer avoids RLS recursion), the rest have real app callers.');
  L.push('- REVOKE applied to exactly one orphan: `admin_assign_course_owner(text, uuid)` (zero callers anywhere; superseded by `admin_assign_course_instructor`). Rollback: single GRANT (documented in the file).');
  L.push('- Deliberately NOT converted to security_invoker: privacy-boundary RPCs (answer-key/final/quiz readers, revision publication) intentionally read rows/columns that RLS denies `authenticated`; invoker conversion changes semantics and can only be proven with hosted smoke writes, which this wave forbids. List: 47 api_* + admin_* family + 11 policy helpers + guard/trigger helpers retained as SD with pinned paths.');
  L.push('');
  L.push('### Classification footnote');
  L.push('');
  L.push('- For pending files 0037+ the `applied-hosted` column measures name-existence in the 2026-12-12 capture; PARTIAL/yes values there usually reflect routines or policies redefined from an EARLIER already-applied file (for example 0052 redefines the api_quiz_detail that 0014 created). Rollout decisions key off the ledger map and the batch ordering, not off that column alone.');
  L.push('- The 0035 row shows PARTIAL 71/76 because its 7 plain indexes are not covered by the FK-only index capture files; a live read-only MCP probe on 2026-12-13 found ALL 7 hosted (idx_profiles_role_status, idx_courses_owner_id, idx_courses_review_status, idx_course_assignments_instructor, idx_audit_events_created_at, idx_audit_events_entity, ux_instructor_invitations_pending_email). 0035 object equivalence is therefore fully verified.');
  L.push('- The 20261213150000 row shows PARTIAL 8/9 solely because `course_likes_course_id_idx` is absent from the 2026-12-12 FK-index capture files; the same live MCP probe (2026-12-13, V13-A03-5 `pg_indexes` read) confirmed it exists hosted. All 9 declared objects are live-verified; the file is a measured no-op on current hosted state.');
  L.push('- 0054 WAS the one step the captures could not classify (its 6 index names in no hosted capture; the FK-index capture files transport-failed) and the frozen P02 package carried it as silent step-19 UNKNOWN. RESOLVED 2026-12-14: the approved read-only P5 pg_indexes probe returned 0/6 names — genuinely not applied hosted — so 0054 is a normal proven BATCH step. The UNPROVEN mechanism above still applies to any future unclassifiable file.');
  L.push('- Classification method (audit fix V13-A03-6): idempotency/destructive heuristics run on body-stripped SQL — dollar-quoted DO/function bodies are removed before measuring, then re-added as an explicit `guarded: DO/EXECUTE bodies` / `body-only` label when the full text still trips a marker. This is why rows like 20261213150000 no longer show `bare CREATE TABLE`/`deletes:1` (its DDL is to_regclass-guarded and its only DELETE is inside the RPC body) and why function-body DROP/DELETE counts moved from top-level numbers to `body-only` labels. Row changes are diff-verifiable against the pre-fix snapshot.');
  L.push('');
  L.push('## Restore fidelity');
  L.push('');
  L.push('- Measured finding (A04 replay + live re-probe, 2026-12-13): the committed migration chain alone could NOT reproduce hosted state — the `course_likes` table family (table, 3 `course_likes_own_*` policies), `api_set_course_like(text,boolean)` and 3 `p_projects_write_ins/_upd/_del` policies existed ONLY hosted, in no committed migration of either repo (zero grep hits; live-only web v13 DDL per `docs/BACKEND.md`).');
  L.push('- Closed by `20261213150000_hosted_only_parity_backfill.sql`: every object backfilled verbatim from live catalog output, all creations name/table-guarded, verified a no-op on current hosted and idempotent under double replay in the harness (revision test now 19 PASS, including a dedicated assertion block).');
  L.push('- `active_courses` was a QA misreport: it does NOT exist hosted (to_regclass null; live public views are exactly `course_like_counts` + `v_course_catalog`) and appears in no repo migration — excluded from the backfill.');
  L.push('- Trigger divergence kept OUT of the backfill: hosted runs `trg_profiles_role_guard` (web core); pending 0037:51-53 intentionally drops it and installs `trg_profiles_guard_role` — that hosted-visible rename is a separate explicit-approval item, no DROP TRIGGER is embedded anywhere in the batch files.');
  L.push('- Still unverified for free: full index/sequence parity (no complete hosted index capture exists; FK+advisor captures only), and real-Postgres replay semantics (PGlite lacks production role/permission plumbing); both need the pooler credential or approved hosted probes.');
  L.push('');
  L.push('## Docker-free hosted backup assessment (2026-12-13, real commands)');
  L.push('');
  L.push('| route | status | evidence |');
  L.push('|---|---|---|');
  L.push('| `supabase db dump` / `db pull` | NOT_AVAILABLE | `docker --version` -> command not found; CLI dump requires Docker and no Docker/WSL install is approved. |');
  L.push('| direct `pg_dump`/`psql` (portable) | NOT_AVAILABLE (one-time credential setup closes it) | binaries verified present at `artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/` (pinned sha256 in preflight); `python scripts/db/preflight-hosted-connection.py` -> exit 2 `BLOCKED: Windows generic credential BEUN Academy:database-backup is absent`. No DB password exists in the repo/env; storing it in Windows Credential Manager is a user action. |');
  L.push('| Management API backup | NOT_AVAILABLE | `SUPABASE_ACCESS_TOKEN` not set in environment; creating one is a user action (account access). |');
  L.push('| Supabase MCP `execute_sql` (read-only) | LIVE | in-session probe `select count(*), max(version) from supabase_migrations.schema_migrations` -> 30 / 20261206132044, matching the 2026-12-12 captures. Schema-only logical backup works via catalog functions (`pg_get_functiondef`, `pg_get_viewdef`, `pg_get_constraintdef`, `pg_indexes`) — this is how the 22-definer-auth/24-policies-quals snapshots were produced. |');
  L.push('');
  L.push('Consequence: a restore point BEFORE any hosted apply is achievable today as a schema-definition + grant + row-count dump over MCP (no Docker). Full physical/byte-accurate restore (Auth config, Storage objects, PITR) needs the Dashboard or the pooler credential; it must be part of the apply-approval conversation, not assumed. No hosted write was performed for this assessment.');
  L.push('');
  L.push('## Local gate results (2026-12-13)');
  L.push('');
  L.push('- `node scripts/db/test-course-revision-drafts.cjs` — 18/18 PASS, exit 0, selection widened to 0037-0060 + `20261213*` (0001-0011 stay excluded; 0007 columns such as `lesson_assets.updated_at` are absent by design).');
  L.push('- `node scripts/db/test-role-and-content.cjs` — 6 PASS, exit 0.');
  L.push('- `node scripts/db/test-migration-security-audit.cjs` — fresh-install replay (web baseline -> 0012-0035 -> v13 stub -> v13f/v14/v14f -> 0037-0062 + v16 repack/reconcile), 21 checks PASS, exit 0 (0062 privilege-denial checks 18-20 added in W1; the 21st is the W1.4 re-grant scan). This section\'s results are dated 2026-12-13; current default report path is scratch (`resolveReportPath`, V19-82: the artifacts evidence file is git-ignored, verify by hash).');
  L.push('- `npx jest __tests__/services/supabase-contract-usage.test.ts __tests__/services/assessment-rpc-privacy.test.ts __tests__/services/quiz-detail-rpc.test.ts __tests__/studio/curriculum-reorder-contract.test.ts --maxWorkers=2` — 4 suites / 14 tests PASS, exit 0.');
  L.push('');
  L.push('## Needs-approval queue (nothing executed)');
  L.push('');
  L.push('1. Hosted batch apply of `APPROVAL_PACKAGE.md` + the three new files (`20261213120000`, `20261213130000`, `0060`) in the documented order, after a pre-apply MCP schema dump as restore point. 0061 and 0062 stage after that set (keys 20261214090001/20261214090002); 0054 resolved by the read-only P5 probe (0/6 names hosted) and is a normal BATCH step.');
  L.push('2. `supabase migration list --remote` re-check + `get_advisors` delta after apply.');
  L.push('3. Pooler credential setup (user) to unlock real `pg_dump`; or Dashboard PITR confirmation.');
  L.push('4. Invitation Edge Function + SMTP; push credential rotation review (separate waves).');
  L.push('');
  // ---- protected hand-appended sections: verbatim passthrough or loud abort ----
  let committedText = opts.committedText;
  if (committedText === undefined) {
    const committedPath = path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md');
    committedText = fs.existsSync(committedPath) ? fs.readFileSync(committedPath, 'utf8') : '';
  }
  const protectedBlocks = extractProtected(committedText);
  const missing = PROTECTED_MANUAL.filter((p) => !protectedBlocks.some((b) => b.startsWith(p)));
  if (missing.length) {
    throw new Error('protected section missing (refusing to regenerate and silently drop approval-package narrative): '
      + missing.join(' | ') + ' — restore them in supabase/ROLLOUT_MANIFEST.md or update PROTECTED_MANUAL deliberately.');
  }
  for (const b of protectedBlocks) { L.push(b); L.push(''); }
  for (const b of protectedBlocks) if (!L.join('\n').includes(b)) throw new Error('protected block lost during render: ' + b.split('\n')[0]);
  return L.join('\n') + '\n';
}

function writeManifest(outPath, opts = {}) {
  const doc = renderManifest(opts);
  const target = outPath || path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, doc);
  return { target, doc };
}

function loudStatus(doc) {
  const fails = doc.match(/^\| [^\n]*FAIL-UNPROVEN[^\n]*/gm) || [];
  const reviews = doc.match(/^\| [^|]+ \|.*\| review: /gm) || [];
  let code = 0;
  if (fails.length) { console.error('generator: ' + fails.length + ' FAIL-UNPROVEN step(s) present — rollout package is NOT presentable until the named probes resolve.'); code = 3; }
  if (reviews.length) { console.error('generator: ' + reviews.length + ' row(s) fell through to unclassified review mode — fix DEPS/MODES or apply proven classification:'); for (const r of reviews) console.error('  ' + r.slice(0, 120)); code = 3; }
  return code;
}

const normForCompare = (t) => t.split(/\r?\n/).filter((l) => !/^Generated: /.test(l)).join('\n');
function compareTexts(aText, bText, labelA, labelB) {
  const ta = normForCompare(aText), tb = normForCompare(bText);
  if (ta === tb) { console.log('CHECK PASS: no drift (Generated: line ignored)'); return 0; }
  const la = ta.split('\n'), lb = tb.split('\n');
  let section = '(preamble)', shown = 0;
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (/^## /.test(la[i] || '')) section = la[i];
    if ((la[i] || '') !== (lb[i] || '')) {
      console.error('DRIFT near section: ' + section);
      if (shown < 6) { console.error('  ' + labelA + ': ' + (la[i] || '<eof>').slice(0, 140)); console.error('  ' + labelB + ': ' + (lb[i] || '<eof>').slice(0, 140)); shown++; }
    }
  }
  console.error('DRIFT: ' + labelA + ' differs from ' + labelB + ' (Generated: timestamp ignored)');
  return 1;
}
function checkDrift(a, b) {
  return compareTexts(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'), path.basename(a), path.basename(b));
}

// Exports MUST precede the require.main block: stage-hosted-batch.cjs requires
// this module, and renderManifest now lazily requires stage back (V19-84 batch
// membership). If main ran before module.exports existed, stage would capture a
// partially-initialised gen (deriveStageKey undefined) on the direct CLI path.
module.exports = { analyze, deployPath, modeFor, collectRows, renderManifest, writeManifest, checkDrift, compareTexts, loudStatus, isTransactional, PENDING_NUMERIC_RE, DEPS, MODES, UNPROVEN, deriveStageKey, STAGE_NOTES, PROTECTED_MANUAL, extractProtected, hasHostedCapture };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === '--check') {
    const committed = path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md');
    if (!argv[1]) {
      // regenerated-vs-committed drift: the loud inconsistency signal
      process.exit(compareTexts(renderManifest(), fs.readFileSync(committed, 'utf8'), 'generated', 'committed'));
    }
    const a = path.resolve(root, argv[1]);
    const b = argv[2] ? path.resolve(root, argv[2]) : committed;
    process.exit(checkDrift(a, b));
  } else if (argv[0] === '--out') {
    const arg = argv[1];
    if (!arg) { console.error('usage: --out <file.md|dir>'); process.exit(2); }
    const p = path.resolve(root, arg);
    const target = /\.md$/i.test(arg) ? p : path.join(p, 'ROLLOUT-MANIFEST.scratch.md');
    const { doc } = writeManifest(target);
    console.log('wrote scratch manifest:', target);
    process.exit(loudStatus(doc) || 0);
  } else {
    const { doc } = writeManifest(null);
    const rows = collectRows();
    console.log('manifest rows:', rows.length, 'ledger-mapped:', rows.filter((r) => r.ledger).length, 'pending-no:', rows.filter((r) => r.applied === 'no').length);
    process.exit(loudStatus(doc) || 0);
  }
}
