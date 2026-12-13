#!/usr/bin/env node
/*
 * Generates supabase/ROLLOUT_MANIFEST.md from local migration files and the
 * read-only hosted catalog captures in
 * artifacts/verification/hosted-migration-manifest/. No database access,
 * no secrets, no hosted writes. Re-run: node scripts/db/gen-rollout-manifest.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const migDir = path.join(root, 'supabase', 'migrations');
const base = path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
const read = (p) => fs.readFileSync(p, 'utf8');
const readJson = (p) => JSON.parse(read(p));

const strip = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n').toLowerCase();
// remove dollar-quoted bodies (DO blocks / function bodies) so heuristics measure
// what runs at top level; DDL inside bodies lives behind EXECUTE existence guards
const stripBodies = (s) => s.replace(/\$\$[\s\S]*?\$\$/g, '/*b*/').replace(/\$([a-z0-9_]+)\$[\s\S]*?\$\1\$/g, '/*b*/');

// ---- hosted object sets (2026-12-12 capture) ----
const H = path.join(base, 'hosted-2026-12-12');
const hosted = {
  tables: new Set(readJson(path.join(H, '02-tables.json')).map((x) => x.name)),
  routines: new Set(readJson(path.join(H, '03-routines.json')).map((x) => x.name)),
  policies: new Set(readJson(path.join(H, '04-policies.json')).map((x) => x.tablename + '.' + x.policyname)),
  views: new Set(readJson(path.join(H, '10-views.json')).map((x) => x.name)),
  indexes: new Set([...readJson(path.join(H, '15-fk-indexes.json')), ...readJson(path.join(H, '20-v14f-indexes.json'))].map((x) => x.indexname)),
  triggers: new Set([...readJson(path.join(H, '16-triggers.json')), ...readJson(path.join(H, '18-storage-triggers.json'))].map((x) => x.tgname)),
};

const ledger = new Map(readJson(path.join(base, 'hosted-ledger-map.json')).rows.map((r) => [r.localFile, r.version]));

// ---- per-file object extraction + idempotency + destructiveness ----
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
  const transactional = /^\s*begin\s*;/m.test(raw) && /commit\s*;/m.test(raw);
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

const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const rows = files.map((f) => ({ f, ...analyze(f), ledger: ledger.get(f) || null }));

// ---- deploy path (one of: CLI | DIRECT_SQL+LEDGER_INSERT | NOT_APPLICABLE) ----
function deployPath(r) {
  const f = r.f;
  if (/^2026\d{10}_/.test(f)) return 'CLI';                       // timestamp-named, ledger-recorded by CLI
  if (/^00(?:3[7-9]|4\d|5\d|6\d)_/.test(f)) {                     // pending numeric chain (0037-0060)
    if (f === '0035_role_architecture_instructor_workspaces.sql') return 'NOT_APPLICABLE';
    return 'DIRECT_SQL+LEDGER_INSERT';
  }
  // everything else: 0001-0011 (replay-forbidden), 0012/0013 (local-only), v16 legacy
  // (superseded by repack), applied-hosted files, web-baseline names -> nothing to deploy
  return 'NOT_APPLICABLE';
}
for (const r of rows) r.deploy = deployPath(r);

const L = [];
L.push('# BEÜN Academy — Supabase rollout manifest');
L.push('');
L.push('Generated: ' + new Date().toISOString() + ' by `scripts/db/gen-rollout-manifest.cjs` (re-runnable, read-only).');
L.push('Evidence: `artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/` catalog captures (55 tables, 89 routines, 156+ policies, RLS on every table) + `hosted-2026-12-13/` definer/capture set + `hosted-ledger-map.json`.');
L.push('Hosted project: `uyallpcykygkdcezpgym` (production). NOTHING in this manifest has been applied; every hosted step needs explicit user approval.');
L.push('');
L.push('## CLI filename defect and the batch key space');
L.push('');
L.push('- Supabase CLI 3.6.0 lists only `<timestamp>_name.sql` files; numeric `00xx_*` files are listed with an empty remote column and `v13f_/v14_/v14f_/v16_` files are skipped entirely.');
L.push('- The 30 hosted ledger rows (timestamped versions) correspond to local files only via object evidence (see `HOSTED_LEDGER_MAP.md`; 25 mapped, 5 web-owned v13 rows, 0 mismatches).');
L.push('- `v16_push_devices.sql` (legacy name) is therefore not deployable through the ledger. Fix: `20261213120000_v16_push_device_registry.sql` is a byte-equivalent, already-idempotent repack with a CLI-recognised version; the legacy file stays untouched for history. `stage-hosted-batch.cjs` should now select the repacked file.');
L.push('- DECISION (audit 2026-12-13): `0060_security_definer_contract_hardening.sql` stays numeric under `DIRECT_SQL+LEDGER_INSERT`, together with the rest of the pending 0037–0059 chain. Renaming only 0060 would split one batch across two ledger semantics (CLI-applied 0060 but CLI-skipped predecessors) with no parity gain; a direct `db push` today would still not apply its predecessors. If a pure-CLI route is ever chosen, every pending numeric file must be repacked to timestamps, not just 0060.');
L.push('- `0035` was applied hosted with NO ledger row (all 3 tables + 28 functions + the 0035 storage policies verified present). Fix: `20261213130000_reconcile_0035_role_architecture.sql` re-verifies every object catalog-guarded (policies checked across `public` + `storage`; the guard list is 37 because 0039 retires `course_media_update`), aborts the batch on any mismatch (fail-closed), and inserts the `0035` ledger row ON CONFLICT DO NOTHING. Rollback: delete rows `0035`, `20261213130000` from `supabase_migrations.schema_migrations`; no schema was created or dropped.');
L.push('');
L.push('## Per-migration rollout table');
L.push('');
L.push('Columns: applied-hosted = object evidence vs 2026-12-12 capture (not filename). ledger = hosted `schema_migrations` version mapped to this file. deploy path = see legend below. mode = rollout action.');
L.push('');
const DEPS = {
  '0037': '0035', '0038': '0035,0037', '0039': '0035,0038', '0040': '0038', '0041': '0038',
  '0042': '0041', '0043': '0039', '0044': '0038,0041', '0045': '0044', '0046': '0045',
  '0047': '0039,0045', '0048': '0046', '0049': '0035', '0050': '0035', '0051': '0015',
  '0052': '0014', '0053': '0035-0052,v16', '0054': '0035,0037,0038', '0055': '0021,0037',
  '0056': 'storage,0035,0053', '0057': '0035,0037', '0058': '0037,0057', '0059': '0049,0052,0053',
  '0060': '0035,0053', 'v16_push_devices.sql': 'auth.users',
  '20261213120000_v16_push_device_registry.sql': '0037 (replaces legacy v16 slot; content-independent)',
  '20261213130000_reconcile_0035_role_architecture.sql': '0035 objects only',
  '20261213150000_hosted_only_parity_backfill.sql': 'web baseline + 0035 is_admin; hosted no-op',
};
L.push('| file | objects | applied-hosted | ledger | depends-on | idempotent | destructive | tx | deploy path | mode |');
L.push('|---|---|---|---|---|---|---|---|---|---|');
const MODES = {
  '0035_role_architecture_instructor_workspaces.sql': 'ledger repair via 20261213130000 (no DDL re-run)',
  'v16_push_devices.sql': 'legacy — superseded in batch by 20261213120000; never push by this name',
  '20261213120000_v16_push_device_registry.sql': 'BATCH step after 0059/0060 (v16 slot)',
  '20261213130000_reconcile_0035_role_architecture.sql': 'BATCH final step (ledger convergence)',
  '20261213150000_hosted_only_parity_backfill.sql': 'BATCH after 20261213130000 (hosted no-op; faithful-restore recipe; see header for trigger approval item)',
  '0060_security_definer_contract_hardening.sql': 'BATCH after 0056-0059 (privileges only)',
};
// markdown-safe cell: escape pipes, flatten newlines, drop backticks
const cell = (v) => String(v).replace(/\r?\n/g, ' ').replace(/`/g, '').replace(/\|/g, '\\|');
for (const r of rows) {
  const ver = r.f.split('_')[0];
  let mode;
  if (MODES[r.f]) mode = MODES[r.f];
  else if (/^00(?:0[1-9]|1[01])_/.test(r.f)) mode = 'NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables)';
  else if (r.f === '0012_lesson_video_versions.sql' || r.f === '0013_text_manifest_rich_blocks.sql') mode = 'local-only; excluded from batch (no client callers)';
  else if (r.ledger) mode = 'already applied hosted';
  else if (/^00(?:2[1-9]|3[0-4])_/.test(r.f) && r.applied !== 'no') mode = 'applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply';
  else if (/^00(?:3[0-4])_/.test(r.f) && r.applied === 'no') mode = 'REVIEW: unrecorded and objects absent — confirm web lineage before any batch';
  else if (/^00(?:3[7-9]|[45][0-9]|60)_/.test(r.f) && !r.ledger) mode = 'BATCH step (pending; order per stage-hosted-batch.cjs)';
  else if (r.applied === 'yes' && !r.ledger) mode = 'present hosted (web-baseline provenance); no ledger row — do not re-apply';
  else mode = 'review: ' + r.applied;
  L.push('| ' + [r.f, r.declared, r.applied, r.ledger || '—', (ver in DEPS ? DEPS[ver] : (r.f in DEPS ? DEPS[r.f] : '—')), r.idempotent, r.destructive, r.transactional ? 'yes' : 'no', r.deploy, mode].map(cell).join(' | ') + ' |');
}
L.push('');
L.push('## Deploy path legend (command shapes; nothing executed)');
L.push('');
const tally = { CLI: 0, 'DIRECT_SQL+LEDGER_INSERT': 0, NOT_APPLICABLE: 0 };
for (const r of rows) tally[r.deploy]++;
L.push(`Tally: CLI ${tally.CLI} | DIRECT_SQL+LEDGER_INSERT ${tally['DIRECT_SQL+LEDGER_INSERT']} | NOT_APPLICABLE ${tally.NOT_APPLICABLE} (total ${rows.length}).`);
L.push('');
L.push('- **CLI** — timestamp-named local file, ledger-recorded by the CLI itself. Shape: `supabase migration list --remote` (read-check parity) then, after approval, `supabase db push`; the CLI inserts the `schema_migrations` row. Today only `20261213120000` and `20261213130000` qualify directly; the staged APPROVAL_PACKAGE copies (20261212090001-24) are the CLI-admissible twins of the numeric pending files.');
L.push("- **DIRECT_SQL+LEDGER_INSERT** — numeric-named pending file (0037–0060): CLI 3.6.0 cannot sequence it, so the batch applies its content in one transaction and records the ledger explicitly. Shape (approval-gated, per step): `BEGIN; <file content>; INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('<staged timestamp 202612120900NN>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;` via MCP `execute_sql` or linked psql; never via `db push` under the numeric name.");
L.push('- **NOT_APPLICABLE** — nothing to deploy: already applied hosted (ledger-mapped or verified present), replay-forbidden 0001–0011, local-only 0012/0013, superseded legacy `v16_push_devices.sql`, and 0035 whose repair runs through 20261213130000 instead of re-applying DDL.');
L.push('');
L.push('## Atomicity plan (0052 / 0053 / 0059 + revision publications)');
L.push('');
L.push('- 0052 (quiz-bridge definitions, working copy now RETAINS app_private USAGE — the two security_invoker catalog views depend on it) and 0059 (restores invoker privileges, scopes path policies) interlock: applying the old committed 0052 variant without 0053/0059 in the same transaction window risks a broken catalog view or a PUBLIC-readable policy gap. Staged-batch order (APPROVAL_PACKAGE.md): 0037→0052 → v16 slot (staged copy of the repack) → 0053 → 0054 → 0055 → 0056 → 0057 → 0058 → 0059 → 0060 → 20261213130000, each inside its own BEGIN/COMMIT, with 0052+0053+0059 treated as one no-interleave group.');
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
L.push('- `node scripts/db/test-migration-security-audit.cjs` — fresh-install replay (web baseline -> 0012-0035 -> v13 stub -> v13f/v14/v14f -> 0037-0060 + v16 repack/reconcile), 16 checks PASS, exit 0.');
L.push('- `npx jest __tests__/services/supabase-contract-usage.test.ts __tests__/services/assessment-rpc-privacy.test.ts __tests__/services/quiz-detail-rpc.test.ts __tests__/studio/curriculum-reorder-contract.test.ts --maxWorkers=2` — 4 suites / 14 tests PASS, exit 0.');
L.push('');
L.push('## Needs-approval queue (nothing executed)');
L.push('');
L.push('1. Hosted batch apply of `APPROVAL_PACKAGE.md` + the three new files (`20261213120000`, `20261213130000`, `0060`) in the documented order, after a pre-apply MCP schema dump as restore point.');
L.push('2. `supabase migration list --remote` re-check + `get_advisors` delta after apply.');
L.push('3. Pooler credential setup (user) to unlock real `pg_dump`; or Dashboard PITR confirmation.');
L.push('4. Invitation Edge Function + SMTP; push credential rotation review (separate waves).');
L.push('');
fs.writeFileSync(path.join(root, 'supabase', 'ROLLOUT_MANIFEST.md'), L.join('\n') + '\n');
console.log('manifest rows:', rows.length, 'ledger-mapped:', rows.filter((r) => r.ledger).length, 'pending-no:', rows.filter((r) => r.applied === 'no').length);
