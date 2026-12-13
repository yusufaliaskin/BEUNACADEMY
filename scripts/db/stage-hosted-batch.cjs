#!/usr/bin/env node
/*
 * Stages the approved hosted rollout batch. Does NOT touch any database.
 * Copies the pending migrations into a CLI-compatible timestamped directory,
 * emits MANIFEST.json + checksums.txt + the 0035 ledger repair and the
 * post-deploy verification queries.
 *
 * Usage: node scripts/db/stage-hosted-batch.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const srcDir = path.join(root, 'supabase', 'migrations');
const outDir = path.join(root, 'artifacts', 'verification', 'hosted-migration-manifest');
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
];

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function sourceFile(key) {
  // The legacy `v16_push_devices.sql` name is invisible to the CLI ledger, so staging selects the
  // byte-equivalent timestamped repack that `supabase migration` can actually record.
  if (key === 'v16') return path.join(srcDir, '20261213120000_v16_push_device_registry.sql');
  return path.join(srcDir, fs.readdirSync(srcDir).find((name) => name.startsWith(key + '_')));
}

// Read-only candidate: source paths and hashes are review material, not an
// authorization to apply them. Do not create or overwrite evidence artifacts.
const candidate = entries.map(([key, version, summary, dependsOn, risk]) => {
  const file = sourceFile(key);
  return { proposedVersion: version, source: path.relative(root, file), sha256: sha256(file), dependsOn, summary, risk };
});
console.log(JSON.stringify({ status: 'HELD', source_origin: 'WORKING TREE ONLY; NOT THE FROZEN DEPLOYMENT INPUT. Use prepare-atomic-preview.cjs for immutable HEAD.', candidate, holds: [
  'Legacy preview reads dirty working files and must not be used as a deployment manifest',
  '0035 complete schema, function, policy and grant equivalence is unverified',
  'Backup scope and restore test have not been verified',
  'Fresh and upgrade rehearsals and reviewed exact rollout require completion',
  'Atomic deployment and ledger ordering for 0052, 0053 and 0059 is not proven',
  'Hosted changes require explicit approval',
] }, null, 2));

// Fail closed: sampled objects do not establish complete 0035 equivalence.
// A ledger repair and production rollout require a separate verified plan.
function requireVerifiedDeploymentPlan() {
  throw new Error('BLOCKED: complete hosted 0035 equivalence, backup/restore and deployment plan are not verified; no files or database were changed.');
}
requireVerifiedDeploymentPlan();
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
    caller: 'A03 admin-invite-instructor Edge Function (service_role) must call it on inviteError / linkError / linked!==true before returning.',
  },
  hazard: 'Never run a bare `supabase db push` from the repository root: local 0001-0057 carry 4-digit versions that do not match the hosted timestamp ledger, so a naive push would attempt every local file.',
  migrations: [],
};

for (const [key, version, summary, dependsOn, risk] of entries) {
  const sourcePath = sourceFile(key);
  const source = path.basename(sourcePath);
  const targetName = `${version}_${source}`;
  fs.copyFileSync(sourcePath, path.join(batchDir, targetName));
  manifest.migrations.push({
    order: manifest.migrations.length + 1,
    version,
    source,
    stagedFile: path.join('batch', 'migrations', targetName),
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

fs.writeFileSync(path.join(outDir, '0035-ledger-repair.sql'), `-- 0035 ledger repair (run only inside the approved batch, after object verification).
-- Precondition (read-only): 3 tables, 28 functions and every 0035 policy exist on hosted.
select version, name from supabase_migrations.schema_migrations where version = '0035';
insert into supabase_migrations.schema_migrations (version, name)
values ('0035', 'role_architecture_instructor_workspaces');
`);

fs.writeFileSync(path.join(outDir, 'ledger-inserts.sql'),
  '-- Fallback path only: run after each staged file has been applied through the SQL editor.\n' +
  '-- The CLI `db push` path writes these rows automatically; do not double-insert.\n' +
  manifest.migrations.map((m) => `insert into supabase_migrations.schema_migrations (version, name) values ('${m.version}', '${m.source.replace(/\.sql$/, '')}');`).join('\n') + '\n');

fs.writeFileSync(path.join(outDir, 'post-deploy-verification.sql'), `-- Post-deploy verification (read-only).
select version, name from supabase_migrations.schema_migrations
where version = '0035' or version between '20261212090001' and '20261212090022'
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
`);

console.log(`Staged ${manifest.migrations.length} migrations in ${batchDir}`);
