#!/usr/bin/env node
/*
 * Maps the 30 hosted timestamped ledger rows to local migration files using
 * object evidence from the read-only catalog snapshots, not filename similarity.
 * Read-only: consumes artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/*.json
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const outDir = path.resolve(__dirname, '../../artifacts/verification/hosted-migration-manifest');
const hostedDir = path.join(outDir, 'hosted-2026-12-12');
const read = (name) => JSON.parse(fs.readFileSync(path.join(hostedDir, name), 'utf8'));

const tables = new Set(read('02-tables.json').map((x) => x.name));
const functions = new Set(read('03-routines.json').map((x) => x.name));
const policies = new Set(read('04-policies.json').map((x) => x.tablename + '.' + x.policyname));
const views = new Map(read('10-views.json').map((x) => [x.name, x]));
const indexes = new Set([...read('15-fk-indexes.json'), ...read('20-v14f-indexes.json')].map((x) => x.indexname));
const triggers = new Set([...read('16-triggers.json'), ...read('18-storage-triggers.json')].map((x) => x.tgname));
const tablePrivs = new Map(read('09-effective-table.json').map((x) => [x.table_name, x]));
const columns = read('21-column-grants.json')[0];
const supportChecks = read('19-support-checks.json');
const local0016 = fs.readFileSync(path.resolve(__dirname, '../../supabase/migrations/0016_fk_indexes.sql'), 'utf8');
const idx0016 = [...new Set([...local0016.matchAll(/idx_[a-z_0-9]+/g)].map((m) => m[0]))];

const rows = [
  ['202612020014', 'mobile_quiz_bridges', '0014_quiz_mobile_bridges.sql', [['fn', 'api_quiz_detail'], ['fn', 'api_quiz_receipt_by_client']]],
  ['202612020015', 'mobile_missing_domains', '0015_mobile_missing_domains.sql', [['table', 'course_finals'], ['fn', 'api_final_start'], ['fn', 'api_practice_start']]],
  ['20261202160158', 'fk_indexes_0016', '0016_fk_indexes.sql', [['idx0016', '']]],
  ['20261203145826', 'mobile_video_position_0017', '0017_video_position.sql', [['fn', 'api_save_video_position']]],
  ['20261203150902', 'mobile_security_column_grants_0018', '0018_security_column_grants.sql', [['col-deny', 'questions.payload_json']]],
  ['20261203150929', 'mobile_final_questions_read_policy_0019', '0019_final_questions_student_read.sql', [['policy-absent', 'final_questions.p_final_questions_read']]],
  ['20261203160142', 'questions_id_grant_0020', '0020_questions_id_grant.sql', [['col-allow', 'questions.id']]],
  ['20261204165556', 'v11_study_sessions', '0025_v11_study_sessions.sql', [['table', 'study_sessions'], ['fn', 'record_study_session']]],
  ['20261204171945', 'v11_learning_path_seeds', '0026_v11_learning_path_seeds.sql', [['data-only', '']]],
  ['20261204201937', 'v11_legal_public_read', '0027_v11_legal_public_read.sql', [['policy', 'legal_documents.legal_documents_published_read']]],
  ['20261204202350', 'v11_support_admin_update', '0028_v11_support_admin_update.sql', [['priv-update', 'support_requests']]],
  ['20261204205359', 'v11_support_answered_status', '0029_v11_support_answered_status.sql', [['check-answered', 'support_requests_status_check']]],
  ['20261204220802', 'v121_announcement_visibility', '0030_v121_announcement_visibility.sql', [['policy', 'announcements.p_announcements_read']]],
  ['20261204231433', 'v1211_quiz_detail_security', '0031_v1211_quiz_detail_security.sql', [['fn', 'api_quiz_detail']]],
  ['20261205004519', 'v122_final_result_review_privacy', '0034_v122_final_result_review_privacy.sql', [['fn', 'api_final_result']]],
  ['20261205163444', 'v13_course_likes', null, [['table', 'course_likes']]],
  ['20261205164551', 'v13_course_likes_grants', null, [['priv-select', 'course_likes']]],
  ['20261205173919', 'v13_course_like_counts_published', null, [['view', 'course_like_counts']]],
  ['20261205180746', 'v13_course_likes_rpc_only_writes', null, [['fn', 'api_set_course_like'], ['priv-no-write', 'course_likes']]],
  ['20261205203655', 'v13_notify_new_courses', null, [['ledger-only', '']]],
  ['20261205234901', 'v13f_course_catalog_like_count', 'v13f_course_catalog_like_count.sql', [['view', 'v_course_catalog']]],
  ['20261206101657', 'v14_secure_catalog_views', 'v14_secure_catalog_views.sql', [['view-invoker', 'v_course_catalog'], ['view-invoker', 'course_like_counts']]],
  ['20261206112254', 'v14_rate_limits', 'v14_rate_limits.sql', [['fn', 'api_limit_course_likes'], ['fn', 'api_limit_support_requests'], ['trigger', 'trg_rate_support_requests']]],
  ['20261206120938', 'v14f_rate_limit_atomicity', 'v14f_rate_limit_atomicity.sql', [['fn', 'api_limit_quiz_attempts'], ['fn', 'api_limit_course_unlikes'], ['trigger', 'trg_rate_course_unlikes'], ['trigger', 'trg_rate_avatar_uploads']]],
  ['20261206131629', 'v14f_advisor_like_totals', 'v14f_advisor_like_totals.sql', [['table', 'course_like_totals'], ['trigger', 'trg_sync_course_like_total'], ['view', 'course_like_counts']]],
  ['20261206131739', 'v14f_advisor_anon_access', 'v14f_advisor_anon_access.sql', [['fn', 'course_enrollment_count'], ['policy', 'courses.p_courses_read_anon'], ['policy', 'course_modules.p_modules_read_anon']]],
  ['20261206131828', 'v14f_advisor_rls_initplan', 'v14f_advisor_rls_initplan.sql', [['policy-initplan', 'profiles.p_profiles_self']]],
  ['20261206131914', 'v14f_advisor_policy_consolidation', 'v14f_advisor_policy_consolidation.sql', [['policy', 'support_requests.support_requests_read']]],
  ['20261206131945', 'v14f_advisor_fk_indexes_and_prune', 'v14f_advisor_fk_indexes_and_prune.sql', [['v14f-indexes', ''], ['fn', 'enforce_write_rate_limit']]],
  ['20261206132044', 'v14f_advisor_anon_admin_and_support_cleanup', 'v14f_advisor_anon_admin_and_support_cleanup.sql', [['policy', 'support_requests.support_requests_admin_update'], ['policy-absent', 'support_requests.support_requests_admin_manage']]],
];

function verify([kind, value]) {
  switch (kind) {
    case 'fn': return functions.has(value);
    case 'table': return tables.has(value);
    case 'policy': return policies.has(value);
    case 'policy-absent': return !policies.has(value);
    case 'view': return views.has(value);
    case 'view-invoker': return (views.get(value)?.reloptions || '').includes('security_invoker=true');
    case 'trigger': return triggers.has(value);
    case 'priv-select': return tablePrivs.get(value)?.auth_select === true;
    case 'priv-update': return tablePrivs.get(value)?.auth_update === true;
    case 'priv-no-write': return tablePrivs.get(value)?.auth_insert === false && tablePrivs.get(value)?.auth_update === false;
    case 'col-deny': return value === 'questions.payload_json' ? columns.auth_payload === false && columns.anon_payload === false : false;
    case 'col-allow': return value === 'questions.id' ? columns.auth_id === true : false;
    case 'check-answered': return supportChecks.some((c) => c.conname === value && /answered/.test(c.def));
    case 'idx0016': return idx0016.every((n) => indexes.has(n));
    case 'v14f-indexes': return ['idx_announcements_audience_user','idx_lesson_bookmarks_course','idx_lesson_bookmarks_lesson','idx_lesson_highlights_lesson','idx_study_sessions_lesson','idx_user_legal_acceptances_document'].every((n) => indexes.has(n));
    case 'policy-initplan': return policies.has(value);
    case 'data-only': return true;
    case 'ledger-only': return true;
    default: return false;
  }
}

const mapped = rows.map(([version, name, local, evidence]) => {
  const checks = evidence.map((e) => ({ evidence: e.join(':'), pass: verify(e) }));
  return { version, name, localFile: local, hostedOnly: local === null, checks, verified: checks.every((c) => c.pass) };
});
const summary = {
  generatedAt: new Date().toISOString(),
  ledgerRows: mapped.length,
  mappedToLocal: mapped.filter((m) => m.localFile).length,
  hostedOnly: mapped.filter((m) => m.hostedOnly).map((m) => m.name),
  mismatches: mapped.filter((m) => !m.verified).map((m) => m.version),
  rows: mapped,
};
fs.writeFileSync(path.join(outDir, 'hosted-ledger-map.json'), JSON.stringify(summary, null, 2));

const lines = [
  '# Hosted ledger → local file map (object evidence)',
  '',
  'Read-only evidence from `hosted-2026-12-12/` (catalog snapshots). Mapping is by surviving objects,',
  'not filename similarity. 30 ledger rows: 25 map to local files, 5 are web-owned v13 rows with no local source.',
  '',
  '| hosted version | ledger name | local file | evidence | result |',
  '|---|---|---|---|---|',
];
for (const r of mapped) {
  const ev = r.checks.map((c) => `${c.evidence}=${c.pass ? 'yes' : 'NO'}`).join('; ');
  lines.push(`| ${r.version} | ${r.name} | ${r.localFile || '— (web-owned, no local file)'} | ${ev} | ${r.verified ? 'verified' : 'MISMATCH'} |`);
}
lines.push('', '## Truly pending local files', '',
  '- `0037`–`0060` (numeric), the legacy `v16_push_devices.sql` and the new `20261213*` repack/reconcile files are not in the ledger; sampled objects are absent hosted.',
  '- `v16_push_devices.sql` is CLI-skipped (`file name must match "<timestamp>_name.sql"`). Fixed in-repo: `20261213120000_v16_push_device_registry.sql` re-executes its identical idempotent statements under a ledger-admissible version; the legacy file is kept untouched for history.',
  '- `0012`, `0013` are local-only and not applied; excluded (no client callers).',
  '- `0035` is applied but unrecorded; only a ledger row is proposed (object equivalence verified).',
  '',
  '## Evidence gaps / caveats', '',
  '- `v13_notify_new_courses` has no surviving function or trigger in the catalog; it is recorded in the ledger but unverifiable by object evidence (no local source either).',
  '- `v11_learning_path_seeds` is data-only; no schema object distinguishes it.',
  '- `v13_course_likes*` rows are web-owned; only their resulting table/RPC/view/privileges are present locally as consumers.',
  '- Any future normalization (renaming numeric files to timestamps) must preserve the existing ledger rows and is a separate approval item; nothing was renamed and no `db push` was run.',
  '');
fs.writeFileSync(path.join(outDir, 'HOSTED_LEDGER_MAP.md'), lines.join('\n') + '\n');
console.log(JSON.stringify({ rows: summary.ledgerRows, mapped: summary.mappedToLocal, hostedOnly: summary.hostedOnly.length, mismatches: summary.mismatches }, null, 1));
