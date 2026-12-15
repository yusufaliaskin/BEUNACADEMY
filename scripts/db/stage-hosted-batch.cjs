#!/usr/bin/env node
/*
 * Stages the approved hosted rollout batch. Does NOT touch any database.
 * Copies the pending migrations into a CLI-compatible timestamped directory,
 * emits MANIFEST.json + checksums.txt + the 0035 ledger repair and the
 * post-deploy verification queries.
 *
 * Usage: node scripts/db/stage-hosted-batch.cjs [--emit-batch] [--out <dir>]
 * W1.3 (A03): tail numeric steps (0061, 0062, future 0063+) are DERIVED from
 * gen-rollout-manifest.cjs (deriveStageKey/STAGE_NOTES/DEPS) — this file no
 * longer hand-lists them, so a new numeric migration cannot silently miss the
 * batch the way 0062 did (V19-58). --out redirects every write (dry-review
 * runs must not touch artifacts/** without --emit-batch).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const gen = require('./gen-rollout-manifest.cjs');
const pre = require('./prepare-atomic-preview.cjs');

const root = path.resolve(__dirname, '../..');
const srcDir = path.join(root, 'supabase', 'migrations');

// V19-80 (A04 24 §4; approval-package blocker): the apply procedure wraps each
// step as BEGIN; <body>; ledger INSERT; COMMIT;. For the wrapped pending files
// the raw file content contains its OWN trailing COMMIT;, which — pasted
// verbatim — ends the runner transaction BEFORE the ledger insert, leaving
// body-applied/ledger-missing drift on retry or session loss. The fix is to
// build each step's runnable SQL through the SAME case-insensitive unwrap()
// the preview bundle uses (prepare-atomic-preview.cjs), so an operator never
// handles a body carrying its own COMMIT;. Pure text; no DB, no migration edit.
function stepSql(sourcePath, source, version) {
  const text = fs.readFileSync(sourcePath, 'utf8');
  const body = pre.unwrap(text, source); // throws on any non-(single BEGIN/COMMIT-pair) structure
  const stem = source.replace(/\.sql$/, '');
  // V19-79 residual (W1.8d): unwrap() zeroes the FIRST part, and a wrapped file's
  // leading `--` rationale block rides along with BEGIN; in that part — so the
  // emitted step silently loses operator context (e.g. 0037:1's trigger-
  // consolidation rationale). Carry it back; unwrapped files already begin with
  // their comments, so skip when the body is already comment-headed.
  const hl = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*--/.test(line) || line.trim() === '') hl.push(line);
    else break;
  }
  const carry = /^\s*--/.test(body) || !hl.length ? '' : hl.join('\n').replace(/\s+$/, '') + '\n';
  return `-- Step ${version} (${source}) — ready-to-run, approval-gated. Body UNWRAPPED via prepare-atomic-preview.cjs unwrap(); the file's own BEGIN;/COMMIT; were removed so the ledger insert stays inside THIS transaction. SET LOCAL lock_timeout (V19-84): ACCESS-EXCLUSIVE DDL in this step fails fast (55P03) instead of queueing behind live reads; the whole step rolls back together, ledger row included.\n${carry}BEGIN;\nSET LOCAL lock_timeout='5s';\n${body}\nINSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('${version}', '${stem}') ON CONFLICT (version) DO NOTHING;\nCOMMIT;\n`;
}
const outIdx = process.argv.indexOf('--out');
const outDir = outIdx > 0 ? path.resolve(root, process.argv[outIdx + 1])
  : path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
const batchRoot = path.join(outDir, 'batch-preview-' + new Date().toISOString().replace(/[:.]/g, '-'));
const batchDir = path.join(batchRoot, 'migrations');

const entries = [
  ['0037', '20261212090001', 'role_admin: active-account RLS, invitation lifecycle, role guards', ['0035'], 'Additive columns/defaults on instructor_invitations; 23 restrictive policies; audit rows.'],
  ['0038', '20261212090002', 'course review revisions, publish gate, studio quiz save', ['0035', '0037'], 'Function/trigger replacements; no data rewrite.'],
  ['0039', '20261212090003', 'private course media integrity + storage policies', ['0035', '0038'], 'Storage policy replacement; object bytes untouched.'],
  ['0040', '20261212090004', 'atomic lesson-block save with version bump', ['0038'], 'Triggers/functions only.'],
  ['0041', '20261212090005', 'published-course revision drafts (snapshot API)', ['0038'], 'New RPCs; reads/writes course_revisions.'],
  ['0042', '20261212090006', 'transactional curriculum reorder', ['0041'], 'RPCs update existing position columns.'],
  ['0043', '20261212090007', 'draft course-cover upload scope', ['0039'], 'Storage policy replacement.'],
  ['0044', '20261212090008', 'publish existing published-course revision edits', ['0038', '0041'], 'RPC + guards; transactional.'],
  ['0045', '20261212090009', 'atomic full curriculum publication', ['0044'], 'Largest RPC; single transaction; learner history guarded.'],
  ['0046', '20261212090010', 'revision learner-data removal guards', ['0045'], 'Triggers/functions only.'],
  ['0047', '20261212090011', 'revision lesson media refs + private upload', ['0039', '0045'], 'Adds app_private.revision_media_refs + triggers.'],
  ['0048', '20261212090012', 'assessment/project history removal guards', ['0046'], 'Triggers/functions only.'],
  ['0049', '20261212090013', 'learning_paths column reconciliation', ['0035'], 'ADD COLUMN metadata-only; renames legacy learning_path_id only if present (hosted already has path_id).'],
  ['0050', '20261212090014', 'api_start_lesson idempotent tracking', ['0035'], 'RPC + lesson_progress upsert.'],
  ['0051', '20261212090015', 'final_answer_options RLS enable', ['0015'], 'RLS enable + anon revoke; no row changes.'],
  ['0052', '20261212090016', 'quiz bridge search_path hardening', ['0014'], 'Working-copy content varies; inspect hash. HEAD revokes app_private USAGE; the working copy retains it because invoker views resolve schema USAGE as the calling role.'],
  ['v16', '20261212090017', 'push device registry', ['auth.users'], 'New table + 2 RPCs; no client read policy.'],
  ['0053', '20261212090018', 'least-privilege execute + PUBLIC policy scope', ['0035', '0037', '0038', '0039', '0040', '0041', '0042', '0043', '0044', '0045', '0046', '0047', '0048', '0049', '0050', '0051', '0052'], 'Privilege/policy changes only.'],
  ['0054', '20261212090019', 'FK indexes for role/audit/review columns', ['0035', '0037', '0038'], 'Six partial indexes; CREATE INDEX takes a short write lock on small tables.'],
  ['0055', '20261212090020', 'support request idempotency key + RPC', ['0021', '0037'], 'Nullable request_key + partial unique index; one SECURITY DEFINER RPC; legacy rows and direct inserts remain valid.'],
  ['0056', '20261212090021', 'storage bucket parity (hosted five buckets)', ['storage baseline', '0035', '0053'], 'Bucket upserts + avatar policies; legacy user-avatars/lesson-media are not created and no object is deleted.'],
  ['0057', '20261212090022', 'invite delivery claim release RPC', ['0035', '0037'], 'Service-role claim release; only for definitive no-delivery outcomes.'],
  ['0058', '20261212090023', 'preserve uncertain invitation delivery claims', ['0037', '0057'], 'Blocks retries for unresolved or linked claims; operator reconciliation required for unknown outcomes.'],
  ['0059', '20261212090024', 'restore invoker privileges and scope path policies', ['0049', '0052', '0053'], 'Must be deployed atomically with 0052 and privilege hardening to avoid a broken catalog or unsafe policy window.'],
  ['0060', '20261212090025', 'security-definer contract hardening (privileges only)', ['0035', '0053'], 'No DDL. Revokes the single orphan EXECUTE (admin_assign_course_owner); rollback is one GRANT.'],
  ['20261213130000', '20261213130000', '0035 ledger reconciliation (guarded, no DDL re-run)', ['0035 objects only'], 'Fail-closed catalog guard then ON CONFLICT DO NOTHING ledger insert; already CLI-admissible by filename.'],
  ['20261213150000', '20261213150000', 'hosted-only parity backfill (restore fidelity)', ['web baseline', '0035 is_admin'], 'Measured no-op on current hosted state; recreates course_likes, its 3 own policies, api_set_course_like, the 3 p_projects_write policies and course_like_counts only where absent. The 0037 trigger rename is deliberately NOT included here.'],
  // 0061+ tail steps intentionally NOT listed here — see tailEntries().
];

// Tail numeric migrations (0061, 0062, future 0063+): staged keys, notes and
// dependencies are derived from the generator's single source of truth.
function tailEntries() {
  const numerics = [...new Set(fs.readdirSync(srcDir)
    .filter((f) => /^00(?:6[1-9]|[7-9]\d)_/.test(f)).map((f) => f.split('_')[0]))].sort();
  return numerics.map((k) => {
    const version = gen.deriveStageKey(k);
    if (!version) throw new Error('no staged-key derivation for tail migration ' + k);
    if (!gen.DEPS[k]) throw new Error('missing generator DEPS entry for tail migration ' + k);
    const [summary, risk] = gen.STAGE_NOTES[k] || [];
    if (!summary) throw new Error('missing generator STAGE_NOTES entry for tail migration ' + k);
    return [k, version, summary, String(gen.DEPS[k]).split(',').filter(Boolean), risk];
  });
}
function allEntries() { return entries.concat(tailEntries()); }

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function sourceFile(key) {
  // The legacy `v16_push_devices.sql` name is invisible to the CLI ledger, so staging selects the
  // byte-equivalent timestamped repack that `supabase migration` can actually record.
  if (key === 'v16') return path.join(srcDir, '20261213120000_v16_push_device_registry.sql');
  return path.join(srcDir, fs.readdirSync(srcDir).find((name) => name.startsWith(key + '_')));
}

function run() {
// Read-only candidate: source paths and hashes are review material, not an
// authorization to apply them.
const all = allEntries();
const candidate = all.map(([key, version, summary, dependsOn, risk]) => {
  const file = sourceFile(key);
  return { proposedVersion: version, source: path.relative(root, file), sha256: sha256(file), dependsOn, summary, risk };
});
// Staging writes are opt-in so a plain review run cannot overwrite approved evidence.
// Neither mode touches a database; `--emit-batch` only refreshes local files.
const emitBatch = process.argv.includes('--emit-batch');
console.log(JSON.stringify({ status: 'HELD', source_origin: 'WORKING TREE ONLY; NOT THE FROZEN DEPLOYMENT INPUT. Use prepare-atomic-preview.cjs for immutable HEAD.', candidate, holds: [
  'Legacy preview reads dirty working files and must not be used as a deployment manifest',
  '0035 object equivalence is verified read-only (3 tables, 28 functions, 37 guarded policies, 7 indexes); its ledger row is still absent, which is what step 26 records',
  'Backup scope and restore test: schema parity verified PASS (scripts/db/test-restore-parity.cjs); the physical row-level dump is still blocked on the absent BEUN Academy:database-backup credential',
  'Fresh-install rehearsal PASSES and the upgrade rehearsal is blocked on that same credential; no hosted write has been rehearsed because none is approved',
  'Per-step transactions are specified, but CLI ledger integration for the staged timestamp copies is unproven and 0052+0053+0059 must not interleave',
  'Hosted changes require explicit approval',
], staged_artifacts: emitBatch ? 'refreshed locally' : 'UNCHANGED (stale from an earlier run); rerun with --emit-batch to refresh' }, null, 2));

// Fail closed: staging files are review material. A production rollout needs the
// credential-gated backup plus explicit approval, so the default exit is non-zero.
if (!emitBatch) {
  throw new Error('BLOCKED: no database was contacted and no files were changed. The physical hosted row dump needs the BEUN Academy:database-backup credential, and hosted writes need explicit production approval. Re-run with --emit-batch (optionally --out <dir>) to refresh staging artifacts only.');
}
fs.mkdirSync(batchDir, { recursive: true });

const manifest = {
  generatedAt: new Date().toISOString(),
  cli: 'supabase 3.6.0 (npx)',
  targetProject: 'Beun Academy (ref masked; see docs/BACKEND.md)',
  verifiedHosted: {
    ledgerRows: 30,
    latest: '20261206132044',
    pendingPreWork: 18,
    publicTables: 55,
    appPrivateTables: 2,
    publicFunctions: 89,
    securityDefinerFunctions: 81,
    policies: 166,
    buckets: ['course-covers', 'lesson-images', 'avatars', 'brand-assets', 'course-media'],
  },
  ledgerMapping: {
    artifact: 'HOSTED_LEDGER_MAP.md',
    rows: 30,
    mappedToLocal: 25,
    hostedOnly: ['v13_course_likes', 'v13_course_likes_grants', 'v13_course_like_counts_published', 'v13_course_likes_rpc_only_writes', 'v13_notify_new_courses'],
    mismatches: 0,
    note: 'Mapped by surviving catalog objects, not filenames. v13_notify_new_courses has no surviving function/trigger. 0012/0013 excluded (unused). v16 is CLI-skipped by name; the batch stages it timestamped instead of renaming in place.',
  },
  precondition: '0035 object equivalence verified read-only on 2026-12-12 (3 tables, 28 functions, all policies present). Ledger repair is a separate approved statement.',
  baselineDependency: {
    owner: 'shared web migrations 202611300001_web_core / 202611300002_storage / 202612010001_web_api / 202612010002_web_hardening_and_parity',
    rlsEnabledOnlyInBaseline: ['user_settings', 'course_likes', 'course_bookmarks', 'announcements', 'course_revisions'],
    note: 'Hosted parity verified: all five have relrowsecurity=true. Local migrations must not be offered as the from-scratch baseline without the web core.',
  },
  replayHazard: {
    file: '0001-0011 mobile legacy chain (0044 dynamic RLS loop at 0004:223-269)',
    evidence: {
      emptyDbMobileChain: '0001-0004 PASS',
      webCoreThenMobileChain: '0002 FAIL: column "client_attempt_id" does not exist',
      webCoreThen0004: 'FAIL: relation "public.user_preferences" does not exist (13 loop tables absent)',
    },
    missingLoopTables: ['user_preferences','saved_items','learning_events','xp_transactions','user_levels','missions','mission_progress','achievements','user_achievements','streak_days','contact_messages','user_devices','content_downloads'],
    guard: 'No forward migration can precede 0004; the approved order is web baseline -> 0012-0034 -> v13f/v14/v14f -> 0037-0054 -> v16. Never replay 0001-0011 on a web-core/hosted database. Later dynamic loops (0037, v14f) are pg_class/to_regclass/pg_policies-guarded.',
  },
  storageParity: {
    hostedBuckets: {
      'course-covers': { public: true, limit: 2097152 },
      'lesson-images': { public: true, limit: 2097152 },
      'avatars': { public: true, limit: 2097152 },
      'brand-assets': { public: true, limit: 1048576 },
      'course-media': { public: false, limit: 52428800 },
    },
    legacyLocal: ['user-avatars', 'lesson-media'],
    note: '0056 upserts the five hosted definitions and avatar policies. Legacy buckets are not created and no bucket/object is deleted; migrate objects manually if a replayed 0001-0011 install holds any.',
  },
  inviteDeliveryRelease: {
    rpc: 'public.release_instructor_invitation_delivery(p_invitation_id uuid, p_delivery_id uuid, p_actor_id uuid) -> jsonb',
    errors: { NOT_AUTHORIZED: '42501', INVALID_DELIVERY_RELEASE: '22023' },
    result: "{released, invitationId, deliveryId, reason: released|claim_mismatch|not_pending|not_found}",
    caller: 'A03 admin-invite-instructor Edge Function (service_role) calls it ONLY when the provider answers a definitive 4xx (no mail was sent). Transport errors, 5xx, a lost response and a failed link keep the claim for operator reconciliation, so the function returns invite_delivery_unconfirmed in those cases.',
  },
  hazard: 'Never run a bare `supabase db push` from the repository root: local 0001-0057 carry 4-digit versions that do not match the hosted timestamp ledger, so a naive push would attempt every local file.',
  migrations: [],
};

for (const [key, version, summary, dependsOn, risk] of all) {
  const sourcePath = sourceFile(key);
  const source = path.basename(sourcePath);
  const targetName = source.startsWith(version + '_') ? source : `${version}_${source}`;
  fs.copyFileSync(sourcePath, path.join(batchDir, targetName));
  // V19-80: PRIMARY apply artifact — one ready-to-run file per step. Written
  // BEFORE the ledger caption is emitted so a failure here aborts staging.
  const stepsDir = path.join(batchRoot, 'steps');
  fs.mkdirSync(stepsDir, { recursive: true });
  const stepText = stepSql(sourcePath, source, version);
  fs.writeFileSync(path.join(stepsDir, targetName), stepText);
  manifest.migrations.push({
    order: manifest.migrations.length + 1,
    version,
    source,
    stagedFile: path.join('batch', 'migrations', targetName),
    stepFile: path.join('batch', 'steps', targetName),
    stepSha256: sha256(path.join(stepsDir, targetName)),
    sha256: sha256(sourcePath),
    bytes: fs.statSync(sourcePath).size,
    summary,
    dependsOn,
    risk,
  });
}

fs.writeFileSync(path.join(outDir, 'MANIFEST.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(outDir, 'checksums.txt'),
  manifest.migrations.map((m) => `${m.sha256}  ${m.source} -> ${m.stagedFile}`).join('\n') + '\n');

fs.writeFileSync(path.join(outDir, '0035-ledger-repair.sql'), `-- 0035 ledger repair is NOT a free-standing statement any more.
-- It ships as the batch step 20261213130000 (supabase/migrations/20261213130000_reconcile_0035_role_architecture.sql),
-- which is CLI-admissible and already staged in this batch: a fail-closed catalog guard over the 0035
-- objects followed by INSERT ... ON CONFLICT (version) DO NOTHING. Running the old bare INSERT twice
-- raised a unique violation, and running it before object verification recorded a migration that never applied.
-- Precondition (read-only, re-verify at apply time): 3 tables, 28 functions and every 0035 policy exist on hosted.
select version, name from supabase_migrations.schema_migrations where version = '0035';
`);

fs.writeFileSync(path.join(outDir, 'ledger-inserts.sql'),
  '-- FALLBACK ONLY (V19-80). PRIMARY procedure: run batch/steps/<staged file> — each is one transaction (BEGIN; unwrapped body; ledger INSERT ON CONFLICT DO NOTHING; COMMIT;) built through prepare-atomic-preview.cjs unwrap().\n' +
  '-- These bare rows exist for recovery bookkeeping; pasting them AFTER raw file content is NOT the approved apply path: a staged file copied verbatim may carry its own COMMIT;, which ends any earlier wrapper transaction before the row lands (body-applied/ledger-missing = the wedge class).\n' +
  '-- The CLI `db push` path writes these rows automatically; do not double-insert.\n' +
  manifest.migrations.map((m) => `insert into supabase_migrations.schema_migrations (version, name) values ('${m.version}', '${m.source.replace(/\.sql$/, '')}');`).join('\n') + '\n');

// Ledger visibility: 0035 plus EVERY staged batch version, derived from the
// live stage entries so new tail steps (0061+, future 0065+) cannot be omitted
// from the first post-deploy check.
const ledgerVersionList = ['0035', ...all.map(([, version]) => version)].map((v) => `'${v}'`).join(',');

fs.writeFileSync(path.join(outDir, 'post-deploy-verification.sql'), `-- Post-deploy verification (read-only).
-- Ledger check: 0035 + all ${all.length} staged batch versions (expect ${all.length + 1} rows), derived from stage entries.
select version, name from supabase_migrations.schema_migrations
where version in (${ledgerVersionList})
order by version;

select count(*) filter (where n.nspname='public') as public_tables,
       count(*) filter (where n.nspname='app_private') as app_private_tables
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in ('r','p') and n.nspname in ('public','app_private');

select to_regclass('public.push_devices') as push_devices,
       to_regprocedure('public.api_publish_course_revision(text,integer,timestamp with time zone)') as publish_revision,
       to_regprocedure('public.api_start_lesson(text)') as start_lesson,
       to_regprocedure('public.accept_instructor_invitation()') as accept_invitation,
       to_regprocedure('public.api_submit_support_request(text,text,text,text)') as submit_support,
       to_regprocedure('public.release_instructor_invitation_delivery(uuid,uuid,uuid)') as release_invite;

select count(*) as anon_executable_definer
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE');

select tablename, policyname, roles from pg_policies
where tablename in ('final_answer_options','push_devices')
order by tablename, policyname;

select indexname from pg_indexes
where schemaname='public' and indexname in (
  'course_assignments_assigned_by_idx','courses_reviewed_by_idx','audit_events_actor_id_idx',
  'instructor_invitations_invited_by_idx','instructor_invitations_accepted_profile_id_idx',
  'course_revisions_reviewed_by_idx','ux_support_requests_user_request_key')
order by indexname;

select id, public, file_size_limit from storage.buckets
where id in ('course-covers','lesson-images','avatars','brand-assets','course-media')
order by id;

select policyname from pg_policies
where schemaname='storage' and tablename='objects' and policyname like 'beun_%'
order by policyname;

-- Profile role guard must exist exactly once and under the consolidated name (0037:51-55).
select tgname, pg_get_triggerdef(oid) as definition
from pg_trigger where not tgisinternal and tgrelid = 'public.profiles'::regclass
order by tgname;

-- Parity backfill must be a no-op hosted: these are the measured live objects it recreates elsewhere.
select to_regclass('public.course_likes') as course_likes,
       to_regclass('public.course_like_counts') as course_like_counts,
       to_regprocedure('public.api_set_course_like(text,boolean)') as api_set_course_like;

-- Row preservation baseline (compare with artifacts/backup-20261213/hosted-table-data.json).
select 'profiles' as t, count(*) from public.profiles
union all select 'enrollments', count(*) from public.enrollments
union all select 'course_progress', count(*) from public.course_progress
union all select 'lesson_progress', count(*) from public.lesson_progress
union all select 'quiz_attempts', count(*) from public.quiz_attempts
union all select 'quiz_receipts', count(*) from public.quiz_receipts
union all select 'final_attempts', count(*) from public.final_attempts
union all select 'practice_attempts', count(*) from public.practice_attempts
union all select 'learning_activity', count(*) from public.learning_activity
union all select 'course_likes', count(*) from public.course_likes
union all select 'learning_path_courses', count(*) from public.learning_path_courses
union all select 'lesson_highlights', count(*) from public.lesson_highlights
union all select 'study_sessions', count(*) from public.study_sessions
order by 1;

-- 0063 (step 20261214090003) — the 8 new api_*_v2 SECURITY DEFINER RPCs must resolve (all 8 non-null).
select to_regprocedure('public.api_save_learning_note_v2(text,text,integer,text,text)') as api_save_learning_note_v2,
       to_regprocedure('public.api_delete_learning_note_v2(text,integer,text)') as api_delete_learning_note_v2,
       to_regprocedure('public.api_restore_course_v2(text,integer,integer,text)') as api_restore_course_v2,
       to_regprocedure('public.api_create_announcement_v2(text,text,text,boolean,text)') as api_create_announcement_v2,
       to_regprocedure('public.api_save_learning_path_v2(text,text,text,text,text,text,boolean,text,text,jsonb,jsonb,text,text[],timestamp with time zone,text)') as api_save_learning_path_v2,
       to_regprocedure('public.api_save_course_final_v2(text,text,text,integer,integer,jsonb,integer,text)') as api_save_course_final_v2,
       to_regprocedure('public.api_set_course_final_published_v2(text,boolean,integer,text)') as api_set_course_final_published_v2,
       to_regprocedure('public.api_save_lesson_blocks_v2(text,jsonb,integer,text,text)') as api_save_lesson_blocks_v2;

-- 0063 — all 8 v2 RPCs are SECURITY DEFINER, authenticated EXECUTE true, anon EXECUTE false.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'api_save_learning_note_v2', 'api_delete_learning_note_v2', 'api_restore_course_v2',
  'api_create_announcement_v2', 'api_save_learning_path_v2', 'api_save_course_final_v2',
  'api_set_course_final_published_v2', 'api_save_lesson_blocks_v2')
order by p.proname;

-- 0063 — additive columns must exist (expect 8 rows: 5 operation_idempotency + 3 snapshot/operation_id columns).
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'operation_idempotency'
        and column_name in ('function_name','operation_kind','status','response_json','updated_at'))
    or (table_name = 'final_attempts' and column_name = 'review_snapshot_json')
    or (table_name = 'practice_attempts' and column_name = 'review_snapshot_json')
    or (table_name = 'learning_notes' and column_name = 'operation_id'))
order by table_name, column_name;

-- 0063 — operation_idempotency scoped unique key exists (expect 1 row: UNIQUE (profile_id, function_name, operation_id)).
select c.conname, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class t on t.oid = c.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname = 'operation_idempotency'
  and c.conname = 'operation_idempotency_profile_fn_op_key';

-- 0063 — operation_idempotency RLS enabled and no client SELECT privilege (expect true, false, false).
select c.relrowsecurity as operation_idempotency_rls_enabled,
       has_table_privilege('authenticated', 'public.operation_idempotency', 'SELECT') as authenticated_select,
       has_table_privilege('anon', 'public.operation_idempotency', 'SELECT') as anon_select
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'operation_idempotency';

-- 0064 (step 20261214090004) — final_answer_options: SELECT true for authenticated, INSERT/UPDATE/DELETE false for authenticated and anon.
select has_table_privilege('authenticated', 'public.final_answer_options', 'SELECT') as authenticated_select,
       has_table_privilege('authenticated', 'public.final_answer_options', 'INSERT') as authenticated_insert,
       has_table_privilege('authenticated', 'public.final_answer_options', 'UPDATE') as authenticated_update,
       has_table_privilege('authenticated', 'public.final_answer_options', 'DELETE') as authenticated_delete,
       has_table_privilege('anon', 'public.final_answer_options', 'SELECT') as anon_select,
       has_table_privilege('anon', 'public.final_answer_options', 'INSERT') as anon_insert,
       has_table_privilege('anon', 'public.final_answer_options', 'UPDATE') as anon_update,
       has_table_privilege('anon', 'public.final_answer_options', 'DELETE') as anon_delete;

-- 0064 — PUBLIC must hold no DML ACL on final_answer_options (expect 0 rows).
select a.privilege_type
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
where n.nspname = 'public' and c.relname = 'final_answer_options'
  and a.grantee = 0
  and a.privilege_type in ('INSERT', 'UPDATE', 'DELETE')
order by a.privilege_type;

-- 0065 (step 20261214090005) — audit_logs: service_role INSERT true; anon/authenticated INSERT false.
select has_table_privilege('service_role', 'public.audit_logs', 'INSERT') as service_role_insert,
       has_table_privilege('authenticated', 'public.audit_logs', 'INSERT') as authenticated_insert,
       has_table_privilege('anon', 'public.audit_logs', 'INSERT') as anon_insert;
`);

console.log(`Staged ${manifest.migrations.length} migrations in ${batchDir}`);
}

if (require.main === module) run();

module.exports = { baseEntries: entries, tailEntries, allEntries, sourceFile, run, deriveStageKey: gen.deriveStageKey, stepSql };
