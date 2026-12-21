# BEÜN Academy — Supabase rollout manifest

Generated: 2026-12-21T09:19:00.836Z by `scripts/db/gen-rollout-manifest.cjs` (re-runnable, read-only).
Evidence: `artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/` catalog captures (55 tables, 89 routines, 156+ policies, RLS on every table) + `hosted-2026-12-13/` definer/capture set + `hosted-ledger-map.json`.
Hosted project: `uyallpcykygkdcezpgym` (production). NOTHING in this manifest has been applied; every hosted step needs explicit user approval.

## CLI filename defect and the batch key space

- Supabase CLI 3.6.0 lists only `<timestamp>_name.sql` files; numeric `00xx_*` files are listed with an empty remote column and `v13f_/v14_/v14f_/v16_` files are skipped entirely.
- The 30 hosted ledger rows (timestamped versions) correspond to local files only via object evidence (see `HOSTED_LEDGER_MAP.md`; 25 mapped, 5 web-owned v13 rows, 0 mismatches).
- `v16_push_devices.sql` (legacy name) is therefore not deployable through the ledger. Fix: `20261213120000_v16_push_device_registry.sql` is a byte-equivalent, already-idempotent repack with a CLI-recognised version; the legacy file stays untouched for history. `stage-hosted-batch.cjs` should now select the repacked file.
- DECISION (audit 2026-12-13): `0060_security_definer_contract_hardening.sql` stays numeric under `DIRECT_SQL+LEDGER_INSERT`, together with the rest of the pending 0037-0060 chain. Renaming only 0060 would split one batch across two ledger semantics (CLI-applied 0060 but CLI-skipped predecessors) with no parity gain; a direct `db push` today would still not apply its predecessors. If a pure-CLI route is ever chosen, every pending numeric file must be repacked to timestamps, not just 0060. The same rule now covers 0061 (invite-delivery reconcile RPC) and 0062 (least-privilege direct-DML revoke) automatically: the pending-numeric classifier is the generic 0037-0099 numeric range, so future numeric migrations join the DIRECT_SQL+LEDGER_INSERT class without editing this generator.
- `0035` was applied hosted with NO ledger row (all 3 tables + 28 functions + the 0035 storage policies verified present). Fix: `20261213130000_reconcile_0035_role_architecture.sql` re-verifies every object catalog-guarded (policies checked across `public` + `storage`; the guard list is 37 because 0039 retires `course_media_update`), aborts the batch on any mismatch (fail-closed), and inserts the `0035` ledger row ON CONFLICT DO NOTHING. Rollback: delete rows `0035`, `20261213130000` from `supabase_migrations.schema_migrations`; no schema was created or dropped.

## Per-migration rollout table

Columns: applied-hosted = object evidence vs 2026-12-12 capture (not filename). ledger = hosted `schema_migrations` version mapped to this file. deploy path = see legend below. mode = rollout action.

Precondition (V19-89): the mobile chain from `0012+` presupposes the shared web-core baseline (`../BEUN Academy Web/supabase/migrations/202611300001_web_core.sql` + `202611300002` / `202612010001` / `202612010002`), which creates `public.course_revisions` (`202611300001:371`, referenced by `0016`, `0038`, `0047`, `0054`) and enables RLS on five shared tables; a mobile-only replay without web-core fails at `0016_fk_indexes.sql:14` with `42P01`.

| file | objects | applied-hosted | ledger | depends-on | idempotent | destructive | tx | deploy path | mode |
|---|---|---|---|---|---|---|---|---|---|
| 0001_core_identity_and_catalog.sql | 21 | PARTIAL 13/21 | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0002_learning_quiz_and_gamification.sql | 31 | PARTIAL 11/31 | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0003_personal_notifications_and_sync_fields.sql | 17 | PARTIAL 4/17 | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0004_rls_grants_views_and_triggers.sql | 70 | PARTIAL 3/70 | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0005_storage_buckets_and_policies.sql | 12 | no | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0006_quiz_receipts_and_atomic_rpcs.sql | 14 | PARTIAL 1/14 | — | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0007_d4_security_patch.sql | 4 | PARTIAL 1/4 | — | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql | 3 | no | — | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0009_question_explanation_confidentiality.sql | 0 | n/a (no new objects) | — | — | n/a | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0010_record_study_minutes_v2.sql | 1 | no | — | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0011_text_download_manifest.sql | 1 | no | — | — | yes | none | yes | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0012_lesson_video_versions.sql | 6 | no | — | — | no: bare CREATE TABLE ; bare CREATE INDEX ; unprotected CREATE TRIGGER lesson_video_versions_immutable | none | yes | NOT_APPLICABLE | local-only; excluded from batch (no client callers) |
| 0013_text_manifest_rich_blocks.sql | 1 | no | — | — | yes | none | yes | NOT_APPLICABLE | local-only; excluded from batch (no client callers) |
| 0014_quiz_mobile_bridges.sql | 2 | yes | 202612020014 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| 0015_mobile_missing_domains.sql | 44 | PARTIAL 35/44 | 202612020015 | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | already applied hosted |
| 0016_fk_indexes.sql | 40 | yes | 20261202160158 | web-core (202611300001) | yes | none | no | NOT_APPLICABLE | already applied hosted |
| 0017_video_position.sql | 1 | yes | 20261203145826 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| 0018_security_column_grants.sql | 0 | n/a (no new objects) | 20261203150902 | — | n/a | none | no | NOT_APPLICABLE | already applied hosted |
| 0019_final_questions_student_read.sql | 0 | n/a (no new objects) | 20261203150929 | — | n/a | none | no | NOT_APPLICABLE | already applied hosted |
| 0020_questions_id_grant.sql | 0 | n/a (no new objects) | 20261203160142 | — | n/a | none | no | NOT_APPLICABLE | already applied hosted |
| 0021_v11_settings_legal_support.sql | 18 | PARTIAL 13/18 | — | — | yes | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0022_v11_lesson_bookmarks_reminder_days.sql | 3 | PARTIAL 2/3 | — | — | yes | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0023_v11_study_plans.sql | 2 | yes | — | — | yes | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0024_v11_lesson_highlights.sql | 3 | PARTIAL 2/3 | — | — | yes | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0025_v11_study_sessions.sql | 4 | yes | 20261204165556 | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | already applied hosted |
| 0026_v11_learning_path_seeds.sql | 0 | n/a (no new objects) | 20261204171945 | — | no: INSERT w/o ON CONFLICT on public.learning_paths | none | yes | NOT_APPLICABLE | already applied hosted |
| 0027_v11_legal_public_read.sql | 1 | yes | 20261204201937 | — | yes | none | yes | NOT_APPLICABLE | already applied hosted |
| 0028_v11_support_admin_update.sql | 0 | n/a (no new objects) | 20261204202350 | — | n/a | none | yes | NOT_APPLICABLE | already applied hosted |
| 0029_v11_support_answered_status.sql | 0 | n/a (no new objects) | 20261204205359 | — | n/a | none | yes | NOT_APPLICABLE | already applied hosted |
| 0030_v121_announcement_visibility.sql | 2 | yes | 20261204220802 | — | yes | none | yes | NOT_APPLICABLE | already applied hosted |
| 0031_v1211_quiz_detail_security.sql | 1 | yes | 20261204231433 | — | yes | none | yes | NOT_APPLICABLE | already applied hosted |
| 0032_v1211_answer_key_privacy.sql | 1 | yes | — | — | yes | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0033_v1211_all_assessment_rpc_privacy.sql | 7 | yes | — | — | yes (guarded: DO/EXECUTE bodies) | none | yes | NOT_APPLICABLE | applied hosted out-of-ledger (CLI remote route / earlier waves; e.g. 0021-0024 via db query --remote); no ledger row — do not re-apply |
| 0034_v122_final_result_review_privacy.sql | 1 | yes | 20261205004519 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| 0035_role_architecture_instructor_workspaces.sql | 76 | PARTIAL 71/76 | — | — | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | yes | NOT_APPLICABLE | ledger repair via 20261213130000 (no DDL re-run) |
| 0037_role_and_invitation_integrity.sql | 23 | PARTIAL 11/23 | — | 0035 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0038_course_review_revisions.sql | 10 | PARTIAL 6/10 | — | web-core (202611300001),0035,0037 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0039_course_media_integrity.sql | 12 | no | — | 0035,0038 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0040_atomic_lesson_blocks.sql | 3 | no | — | 0038 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0041_published_course_revision_drafts.sql | 6 | no | — | 0038 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0042_transactional_curriculum_reorder.sql | 2 | no | — | 0041 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0043_course_cover_draft_uploads.sql | 5 | no | — | 0039 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0044_publish_existing_course_revision_edits.sql | 6 | PARTIAL 1/6 | — | 0038,0041 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0045_full_course_revision_publication.sql | 8 | no | — | 0044 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:13) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0046_revision_learner_data_guards.sql | 2 | no | — | 0045 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0047_revision_lesson_media.sql | 9 | no | — | web-core (202611300001),0039,0045 | yes | none (body-only: drops:0 deletes:1) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0048_revision_assessment_history_guards.sql | 1 | no | — | 0046 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0049_learning_paths_schema_reconciliation.sql | 4 | no | — | 0035 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0050_lesson_start_tracking.sql | 1 | no | — | 0035 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0051_final_answer_options_rls.sql | 1 | no | — | 0015 | yes (guarded: DO/EXECUTE bodies) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0052_fix_quiz_bridge_search_path.sql | 2 | yes | — | 0014 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0053_least_privilege_execute.sql | 5 | PARTIAL 4/5 | — | 0035-0052,v16 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0054_fk_indexes_role_tables.sql | 6 | no | — | 0035,0037,0038 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH after 0053 (6 FK indexes). PROVEN ABSENT hosted: approved read-only P5 pg_indexes probe 2026-12-14 returned 0/6 names -> genuinely pending; step must run. V19-64 pre-apply correction (2026-12-14, proven applied nowhere first): statements are now CREATE INDEX IF NOT EXISTS, so a retry after partial failure cannot raise 42P07 or wedge step 19; the frozen preview bundle digest changes as a result. |
| 0055_support_request_idempotency.sql | 2 | no | — | 0021,0037 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0056_storage_bucket_parity.sql | 4 | no | — | storage,0035,0053 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0057_invite_delivery_release.sql | 1 | no | — | 0035,0037 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0058_invitation_delivery_uncertainty.sql | 1 | no | — | 0037,0057 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0059_catalog_policy_privileges.sql | 0 | n/a (no new objects) | — | 0049,0052,0053 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0060_security_definer_contract_hardening.sql | 0 | n/a (no new objects) | — | 0035,0053 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0056-0059 (privileges only) |
| 0061_invite_delivery_reconciliation.sql | 1 | no | 20261214090001 | 0037,0057,0058 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 20261213130000/150000 (staged key 20261214090001; invite-delivery reconcile RPC + authenticated EXECUTE; deps 0037,0057,0058). A04 audit hardened in-place (0061 applied nowhere): F2 status<>pending->not_pending (mirrors 0057), F1 NULL-or-in-flight delivery_requested_at->reconcile_too_soon, F4 email match filtered is_sso_user=false ORDER BY created_at DESC,id LIMIT 1, F3 delivered only when delivery_requested_at<=invited_at; F5 lower(email) seq-scan documented as accepted inherited cost (no index on Supabase-managed auth.users) |
| 0062_least_privilege_direct_dml.sql | 0 | n/a (no new objects) | 20261214090002 | 0061,0015 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0061, last (staged key 20261214090002; additive least-privilege REVOKE only; contact_messages to_regclass-guarded; final_answer_options deliberately untouched) |
| 0063_db1_atomic_contracts_and_cas.sql | 13 | PARTIAL 5/13 | 20261214090003 | 0003,0006,0015,0030,0034,0040,0045,0049,0062 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:2) | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0062, last (staged key 20261214090003; additive atomic v2 RPCs, CAS, operation_idempotency RLS lock, submit/enroll hardening) |
| 0064_revoke_final_answer_options_dml.sql | 0 | n/a (no new objects) | 20261214090004 | 0015,0035,0051,0062,0063 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0063, last (staged key 20261214090004; revokes INSERT/UPDATE/DELETE on final_answer_options after API2-RPC-1; SELECT retained for getFinalEditor RLS) |
| 0065_account_delete_service_grants.sql | 0 | n/a (no new objects) | 20261214090005 | web-core (202611300001),0064 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0064, last (staged key 20261214090005; grants INSERT on public.audit_logs to service_role for account-delete audit logging) |
| 0066_fix_publish_revision_saved_items.sql | 1 | no | 20261214090006 | 0022,0024,0045,0053 | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:13) | yes | DIRECT_SQL+LEDGER_INSERT | HELD pending owner approval (staged key 20261214090006; fixes 42P01 saved_items in api_publish_course_revision) |
| 0067_guard_direct_deletion_requests.sql | 4 | PARTIAL 2/4 | — | 0021 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | HELD pending owner approval (staged key 20261214090007; closes A02-D1 direct PostgREST deletion-request bypass; Edge deploy of patched account-delete MUST land in the same wave — capture predates the 0061-0066 ledger applications, so re-capture the ledger before apply) |
| 0068_learning_path_position_uniqueness.sql | 3 | no | — | 0049,0063 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | HELD pending owner approval (staged key 20261214090008; deterministic learning-path ordering: unique positions + insert-time position assignment; guards the api_save_learning_path_v2 position omission proven on hosted) |
| 20261213120000_v16_push_device_registry.sql | 5 | no | — | 0037 (replaces legacy v16 slot; content-independent) | yes | none | no | CLI | BATCH step after 0059/0060 (v16 slot) |
| 20261213130000_reconcile_0035_role_architecture.sql | 0 | n/a (no new objects) | — | 0035 objects only | n/a | none | yes | CLI | BATCH final numeric-pending step (ledger convergence); 0061/0062 stage after it (keys 20261214090001/2) |
| 20261213150000_hosted_only_parity_backfill.sql | 10 | PARTIAL 9/10 | — | web baseline + 0035 is_admin; hosted no-op | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | yes | CLI | BATCH after 20261213130000 (hosted no-op; faithful-restore recipe; see header for trigger approval item) |
| v13f_course_catalog_like_count.sql | 1 | yes | 20261205234901 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| v14_rate_limits.sql | 9 | PARTIAL 8/9 | 20261206112254 | — | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:2) | no | NOT_APPLICABLE | already applied hosted |
| v14_secure_catalog_views.sql | 1 | yes | 20261206101657 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_anon_access.sql | 35 | yes | 20261206131739 | — | no: unprotected CREATE POLICY p_courses_read_anon ; unprotected CREATE POLICY p_courses_read_auth ; unprotected CREATE POLICY p_courses_insert (+26) | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_anon_admin_and_support_cleanup.sql | 2 | yes | 20261206132044 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_fk_indexes_and_prune.sql | 7 | yes | 20261206131945 | — | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:2) | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_like_totals.sql | 4 | PARTIAL 3/4 | 20261206131629 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_policy_consolidation.sql | 3 | yes | 20261206131914 | — | no: unprotected CREATE POLICY support_requests_read ; unprotected CREATE POLICY support_requests_admin_update ; unprotected CREATE POLICY support_requests_admin_delete | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_advisor_rls_initplan.sql | 0 | n/a (no new objects) | 20261206131828 | — | n/a | none | no | NOT_APPLICABLE | already applied hosted |
| v14f_rate_limit_atomicity.sql | 10 | yes | 20261206120938 | — | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:2) | no | NOT_APPLICABLE | already applied hosted |
| v16_push_devices.sql | 5 | no | — | auth.users | yes | none | no | NOT_APPLICABLE | legacy — superseded in batch by 20261213120000; never push by this name |

## Deploy path legend (command shapes; nothing executed)

Tally: CLI 3 | DIRECT_SQL+LEDGER_INSERT 32 | NOT_APPLICABLE 46 (total 81).
Pending batch steps: 35 = numeric (DIRECT_SQL+LEDGER_INSERT) 32 + CLI (ledger-recorded) 3. (Was 28 before 0061/0062; the 29-vs-28 committed-package disagreement was a stale-manifest artifact, now derived by this generator.)
Explicit FAIL steps: 0. Unclassified review fallthrough rows: 0.

- **CLI** — timestamp-named local file, ledger-recorded by the CLI itself. Shape: `supabase migration list --remote` (read-check parity) then, after approval, `supabase db push`; the CLI inserts the `schema_migrations` row. Today only `20261213120000` and `20261213130000` qualify directly; the staged APPROVAL_PACKAGE copies (20261212090001-24) are the CLI-admissible twins of the numeric pending files.
- **DIRECT_SQL+LEDGER_INSERT** — numeric-named pending file (0037-0062, generic 0037-0099 classifier): CLI 3.6.0 cannot sequence it, so the batch applies its content in one transaction and records the ledger explicitly. Shape (approval-gated, per step): `BEGIN; SET LOCAL lock_timeout='5s'; <unwrapped body>; INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('<staged version>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;` — `<unwrapped body>` means the file's statements with its own transaction control removed by `unwrap()` (`scripts/db/prepare-atomic-preview.cjs:60-68`, case-insensitive; it throws on any file whose controls are not exactly a first `BEGIN;` / last `COMMIT;` pair). NEVER paste verbatim file content into the wrapper: an inner `COMMIT;` ends the runner transaction before the ledger insert, leaving body-applied/ledger-missing drift on retry or session loss (V19-80). `SET LOCAL lock_timeout='5s'` is part of the shape (V19-84): this chain's non-CONCURRENTLY `CREATE INDEX`/`ADD COLUMN` statements on `profiles/lessons/lesson_blocks/quizzes/mini_projects/support_requests` take ACCESS EXCLUSIVE until the step commits, so without it a step queues indefinitely behind live reads; with it the lock attempt fails fast (55P03) and the ENTIRE step rolls back — body and ledger row together. `node scripts/db/stage-hosted-batch.cjs --emit-batch` writes every step ready-to-run as `steps/<version>_<name>.sql` through this same rule. The shape matters for the derived wrapped-batch set (0037, 0038, 0039, 0040, 0041, 0042, 0043, 0044, 0045, 0046, 0047, 0048, 0053, 0055, 0056, 0057, 0058, 0059, 0060, 20261213130000, 20261213150000, 0061, 0062, 0063, 0064, 0065, 0066, 0067, 0068 — 29 of 29); the remaining 6 steps (0049, 0050, 0051, 0052, v16, 0054) are already control-free and are pasted as-is. Via MCP `execute_sql` or linked psql; never via `db push` under the numeric name.
- **NOT_APPLICABLE** — nothing to deploy: already applied hosted (ledger-mapped or verified present), replay-forbidden 0001-0011, local-only 0012/0013, superseded legacy `v16_push_devices.sql`, and 0035 whose repair runs through 20261213130000 instead of re-applying DDL.

## Atomicity plan (0052 / 0053 / 0059 + revision publications)

- 0052 (quiz-bridge definitions, working copy now RETAINS app_private USAGE — the two security_invoker catalog views depend on it) and 0059 (restores invoker privileges, scopes path policies) interlock: applying the old committed 0052 variant without 0053/0059 in the same transaction window risks a broken catalog view or a PUBLIC-readable policy gap. Staged-batch order (APPROVAL_PACKAGE.md): 0037→0052 → v16 slot (staged copy of the repack) → 0053 → 0054 → 0055 → 0056 → 0057 → 0058 → 0059 → 0060 → 20261213130000, each inside its own BEGIN/COMMIT, with 0052+0053+0059 treated as one no-interleave group; 0061 stages next (20261214090001), then 20261213150000, then 0062 last (20261214090002).
- A direct `supabase db push` of this repo instead sorts numeric files before the `20261213*` pair, so the v16 repack would land after 0060. Verified harmless: no pending migration, policy or deployed function references `push_devices`/`register_push_device`/`revoke_push_device` (the consuming Edge Function is undeployed).
- 0044/0045/0046 publication RPC replacements already run inside single transactions; the batch runner must not parallelise steps.
- Every pending numeric file is staged into the approval batch as a timestamped copy (20261212090001-20261212090024 + new 20261213* files) per `APPROVAL_PACKAGE.md`; hashes in `checksums.txt` bind content.

## Security-definer hardening verdict (0060)

- Hosted capture 2026-12-13: all 81 public SECURITY DEFINER routines already pin search_path; the local chain defines none unpinned (verified by `scripts/db/analyze-definer-hardening.cjs`). The 82 advisor warnings are the definer grants themselves, not mutable paths.
- 61 authenticated-executable SD routines audited contract-by-contract against `src/` + QA scripts + web repo + RLS policy expressions (`definer-hardening.json`, `contract-table.json`): 11 are called from hosted policies (keep EXECUTE; definer avoids RLS recursion), the rest have real app callers.
- REVOKE applied to exactly one orphan: `admin_assign_course_owner(text, uuid)` (zero callers anywhere; superseded by `admin_assign_course_instructor`). Rollback: single GRANT (documented in the file).
- Deliberately NOT converted to security_invoker: privacy-boundary RPCs (answer-key/final/quiz readers, revision publication) intentionally read rows/columns that RLS denies `authenticated`; invoker conversion changes semantics and can only be proven with hosted smoke writes, which this wave forbids. List: 47 api_* + admin_* family + 11 policy helpers + guard/trigger helpers retained as SD with pinned paths.

### Classification footnote

- For pending files 0037+ the `applied-hosted` column measures name-existence in the 2026-12-12 capture; PARTIAL/yes values there usually reflect routines or policies redefined from an EARLIER already-applied file (for example 0052 redefines the api_quiz_detail that 0014 created). Rollout decisions key off the ledger map and the batch ordering, not off that column alone.
- The 0035 row shows PARTIAL 71/76 because its 7 plain indexes are not covered by the FK-only index capture files; a live read-only MCP probe on 2026-12-13 found ALL 7 hosted (idx_profiles_role_status, idx_courses_owner_id, idx_courses_review_status, idx_course_assignments_instructor, idx_audit_events_created_at, idx_audit_events_entity, ux_instructor_invitations_pending_email). 0035 object equivalence is therefore fully verified.
- The 20261213150000 row shows PARTIAL 8/9 solely because `course_likes_course_id_idx` is absent from the 2026-12-12 FK-index capture files; the same live MCP probe (2026-12-13, V13-A03-5 `pg_indexes` read) confirmed it exists hosted. All 9 declared objects are live-verified; the file is a measured no-op on current hosted state.
- 0054 WAS the one step the captures could not classify (its 6 index names in no hosted capture; the FK-index capture files transport-failed) and the frozen P02 package carried it as silent step-19 UNKNOWN. RESOLVED 2026-12-14: the approved read-only P5 pg_indexes probe returned 0/6 names — genuinely not applied hosted — so 0054 is a normal proven BATCH step. The UNPROVEN mechanism above still applies to any future unclassifiable file.
- Classification method (audit fix V13-A03-6): idempotency/destructive heuristics run on body-stripped SQL — dollar-quoted DO/function bodies are removed before measuring, then re-added as an explicit `guarded: DO/EXECUTE bodies` / `body-only` label when the full text still trips a marker. This is why rows like 20261213150000 no longer show `bare CREATE TABLE`/`deletes:1` (its DDL is to_regclass-guarded and its only DELETE is inside the RPC body) and why function-body DROP/DELETE counts moved from top-level numbers to `body-only` labels. Row changes are diff-verifiable against the pre-fix snapshot.

## Restore fidelity

- Measured finding (A04 replay + live re-probe, 2026-12-13): the committed migration chain alone could NOT reproduce hosted state — the `course_likes` table family (table, 3 `course_likes_own_*` policies), `api_set_course_like(text,boolean)` and 3 `p_projects_write_ins/_upd/_del` policies existed ONLY hosted, in no committed migration of either repo (zero grep hits; live-only web v13 DDL per `docs/BACKEND.md`).
- Closed by `20261213150000_hosted_only_parity_backfill.sql`: every object backfilled verbatim from live catalog output, all creations name/table-guarded, verified a no-op on current hosted and idempotent under double replay in the harness (revision test now 19 PASS, including a dedicated assertion block).
- `active_courses` was a QA misreport: it does NOT exist hosted (to_regclass null; live public views are exactly `course_like_counts` + `v_course_catalog`) and appears in no repo migration — excluded from the backfill.
- Trigger divergence kept OUT of the backfill: hosted runs `trg_profiles_role_guard` (web core); pending 0037:51-53 intentionally drops it and installs `trg_profiles_guard_role` — that hosted-visible rename is a separate explicit-approval item, no DROP TRIGGER is embedded anywhere in the batch files.
- Still unverified for free: full index/sequence parity (no complete hosted index capture exists; FK+advisor captures only), and real-Postgres replay semantics (PGlite lacks production role/permission plumbing); both need the pooler credential or approved hosted probes.

## Docker-free hosted backup assessment (2026-12-13, real commands)

| route | status | evidence |
|---|---|---|
| `supabase db dump` / `db pull` | NOT_AVAILABLE | `docker --version` -> command not found; CLI dump requires Docker and no Docker/WSL install is approved. |
| direct `pg_dump`/`psql` (portable) | NOT_AVAILABLE (one-time credential setup closes it) | binaries verified present at `artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/` (pinned sha256 in preflight); `python scripts/db/preflight-hosted-connection.py` -> exit 2 `BLOCKED: Windows generic credential BEUN Academy:database-backup is absent`. No DB password exists in the repo/env; storing it in Windows Credential Manager is a user action. |
| Management API backup | NOT_AVAILABLE | `SUPABASE_ACCESS_TOKEN` not set in environment; creating one is a user action (account access). |
| Supabase MCP `execute_sql` (read-only) | LIVE | in-session probe `select count(*), max(version) from supabase_migrations.schema_migrations` -> 30 / 20261206132044, matching the 2026-12-12 captures. Schema-only logical backup works via catalog functions (`pg_get_functiondef`, `pg_get_viewdef`, `pg_get_constraintdef`, `pg_indexes`) — this is how the 22-definer-auth/24-policies-quals snapshots were produced. |

Consequence: a restore point BEFORE any hosted apply is achievable today as a schema-definition + grant + row-count dump over MCP (no Docker). Full physical/byte-accurate restore (Auth config, Storage objects, PITR) needs the Dashboard or the pooler credential; it must be part of the apply-approval conversation, not assumed. No hosted write was performed for this assessment.

## Local gate results (2026-12-13)

- `node scripts/db/test-course-revision-drafts.cjs` — 18/18 PASS, exit 0, selection widened to 0037-0060 + `20261213*` (0001-0011 stay excluded; 0007 columns such as `lesson_assets.updated_at` are absent by design).
- `node scripts/db/test-role-and-content.cjs` — 6 PASS, exit 0.
- `node scripts/db/test-migration-security-audit.cjs` — fresh-install replay (web baseline -> 0012-0035 -> v13 stub -> v13f/v14/v14f -> 0037-0062 + v16 repack/reconcile), 21 checks PASS, exit 0 (0062 privilege-denial checks 18-20 added in W1; the 21st is the W1.4 re-grant scan). This section's results are dated 2026-12-13; current default report path is scratch (`resolveReportPath`, V19-82: the artifacts evidence file is git-ignored, verify by hash).
- `npx jest __tests__/services/supabase-contract-usage.test.ts __tests__/services/assessment-rpc-privacy.test.ts __tests__/services/quiz-detail-rpc.test.ts __tests__/studio/curriculum-reorder-contract.test.ts --maxWorkers=2` — 4 suites / 14 tests PASS, exit 0.

## Needs-approval queue (nothing executed)

1. Hosted batch apply of `APPROVAL_PACKAGE.md` + the three new files (`20261213120000`, `20261213130000`, `0060`) in the documented order, after a pre-apply MCP schema dump as restore point. 0061 and 0062 stage after that set (keys 20261214090001/20261214090002); 0054 resolved by the read-only P5 probe (0/6 names hosted) and is a normal BATCH step.
2. `supabase migration list --remote` re-check + `get_advisors` delta after apply.
3. Pooler credential setup (user) to unlock real `pg_dump`; or Dashboard PITR confirmation.
4. Invitation Edge Function + SMTP; push credential rotation review (separate waves).

## Local gate results (V14.1, 2026-12-14, real commands)

- `node scripts/db/replay-to-real-pg.cjs` — `REAL-PG REHEARSAL: PASS`: initdb + loopback-only server on
  the pinned portable PostgreSQL 17.12, 65-file chain applied in the parity order, then `pg_dump
  --format=custom` -> `pg_restore` into a second database. Inventory identical before/restore
  (59/134/188/592/222/67/57) and the sorted `--schema-only` line sets match with 0 source-only and
  0 restored-only lines (per-run `\restrict` guard tokens excluded). Cluster stopped and deleted.
  Real-Postgres semantics for roles, grants, RLS and definer plumbing are therefore proven locally;
  **no hosted row was read into it and no hosted write occurred**.
- `BEUN_GRANT_DUMP=1 node scripts/db/test-restore-parity.cjs` — `verdict: PASS`, exit 0, plus the new
  `gapRegressionGates`: `courseLikeCountsView`, `appPrivateLikeLedger`, `appPrivateSelectOnly`,
  `appPrivateReach` all `true` (all four gate on real catalog state, and a failed gate appends to
  `verdict.gaps`, which flips the verdict to FAIL and exits 1 — verification scope was widened, not
  narrowed).
- Live read-only hosted probes (Supabase MCP): `pg_default_acl` (Supabase-provisioned default privileges
  for `anon`/`authenticated`/`service_role`/`postgres` in `public`), `information_schema.role_table_grants`
  grouped by grantee/privilege (984 rows) and the `app_private` ACLs. Decomposition and per-table
  reasoning: `artifacts/backup-20261213/GRANT_DELTA.md`.
- `python scripts/db/preflight-hosted-connection.py` — `BLOCKED: Windows generic credential
  BEUN Academy:database-backup is absent`. P01 stays BLOCKED_EXTERNAL: the toolchain is proven, the
  hosted password is the only missing input.
- `scripts/db/verify-migration-safety.cjs` header corrected: it no longer claims that no local Postgres
  exists on this machine, and points at the two replay scripts instead.

## Local gate results (V14.2, 2026-12-14, real commands)

- `node scripts/db/test-invite-delivery-lifecycle.cjs` — 12 sections PASS, exit 0. Four sections cover
  `0061`: an unsent uncertain claim reconciles to retryable, an in-flight claim is refused
  (`reconcile_too_soon`), a landed claim reconciles to the real `auth_user_id` and can never be
  re-sent, and a pre-existing account reconciles to promotion without stealing an identity. Written
  before the migration and observed failing with `function ... does not exist`.
- `node scripts/db/test-invite-delivery-security.cjs` — A04 independent 13-dimension harness, 13/13 PASS,
  exit 0. Wave-2 TDD: F1/F2/F3/F4 assertions were added first and observed RED against the pre-fix 0061
  (D7 fell through to `not_delivered`, D8 to `not_delivered`, D10/D13 to a wrong `delivered`), then GREEN
  after the in-place fix. F4 (SSO-address reuse) is validated via the `is_sso_user=false` filter because
  the fixture keeps `email UNIQUE`; hosted enforces uniqueness only `WHERE is_sso_user=false`, so the
  filter is the real production risk vector.
- `node scripts/db/replay-to-real-pg.cjs` — `REAL-PG REHEARSAL: PASS` with 0061 in the chain: 66 files
  applied, inventory `59/135/188/592/224/67/57` identical before and after `pg_dump -Fc` ->
  `pg_restore`, 0 source-only and 0 restored-only schema lines. The deltas against the V14.1 run are
  exactly the new function (+1 routine) and its grants (+2 routine grants). Cluster stopped and deleted.
- `node scripts/db/test-restore-parity.cjs` — `verdict: PASS`, exit 0; hosted-only tables and routines
  still `none`, so the replay remains a superset of hosted state.
- `node scripts/db/test-course-revision-drafts.cjs` — 19/19 PASS, exit 0.
- `node scripts/db/test-migration-security-audit.cjs` — `PASS - 16 checks`, exit 0. (Dated historical V14.2-run figure; the current chain replays at `PASS - 20 checks` / `PASS - 21 checks` after the 0062 and re-grant checks joined — see the W1/V19 sections, not this line.)
- `npx jest __tests__/services/instructor-admin-invite-error-mapping.test.ts
  __tests__/services/admin-invite-instructor-validation.test.ts
  __tests__/services/admin-invite-delivery.test.ts --runInBand` — 3 suites / 24 tests PASS, exit 0.
- `npx tsc --noEmit` — exit 0, no output. `npx eslint` over every changed TS/TSX/CJS file with
  `--max-warnings=0` — exit 0. `npx jest` for `translation-coverage` plus the two invite suites —
  3 suites / 16 tests PASS, exit 0. CORRECTION (2026-12-14, W1.5, per A04's 17 §6 disproof): the green
  `translation-coverage` run did **not** gate the three new Turkish `safeMessage` literals — the
  extractor regex at `__tests__/frontend/translation-coverage.test.ts:25` is case-sensitive over
  `label|title|description|placeholder|helperText|message` and `safeMessage` matches none of them, so
  those literals were invisible to the gate. They are exercised only by the two invite suites above.
  The blind spot is registered as **V19-62** and owned by A01 in the W6 pass; deliberately NOT fixed in
  this wave. Until then, translation-coverage green must not be read as "all user-visible strings gated".

## P02 exact live change list (28 steps; NOTHING executed)

`node scripts/db/stage-hosted-batch.cjs` and `node scripts/db/prepare-atomic-preview.cjs <tmpdir>` both
derive this list from tracked SQL and print SHA-256 per file. The rehearsal bundle is
`BEGIN; SET LOCAL lock_timeout='5s'; <29 unwrapped bodies> COMMIT;` with no ledger writes — local only.
Per hosted step the shape is `BEGIN; SET LOCAL lock_timeout='5s'; <unwrapped body>; INSERT INTO supabase_migrations.schema_migrations
(version,name) VALUES ('<version>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;` — the body comes from `unwrap()`
(`scripts/db/prepare-atomic-preview.cjs:60-68`, case-insensitive), never from a verbatim file paste, because **23 of the 29 steps carry their own transaction control**
(16 uppercase- + 7 lowercase-wrapped, incl. the timestamped twins `20261213130000`/`20261213150000`; derived in `:104`) and an inner `COMMIT;` would end the step transaction before the ledger insert (V19-80,
corrected here 2026-12-14; the pre-fix wording instructed pasting the raw file body verbatim and was the blocking finding of `24_W1_6_ACCEPTANCE.md` §4). The lock timeout is mandatory, not cosmetic (V19-84): the chain's non-`CONCURRENTLY` index/column DDL takes ACCESS EXCLUSIVE until the step commits, so without it a step can queue behind live reads; with it the lock fails fast (55P03) and the whole step — body and ledger row — rolls back together.
`stage-hosted-batch.cjs --emit-batch` writes each step ready-to-run under `batch/steps/`.

| # | version | file | path | effect on hosted |
|---|---|---|---|---|
| 1 | 20261212090001 | 0037_role_and_invitation_integrity.sql | DIRECT_SQL+LEDGER_INSERT | new columns/RPCs/policies; **drops and replaces the profiles role guard** |
| 2-12 | 20261212090002-090012 | 0038-0048 | DIRECT_SQL+LEDGER_INSERT | revision, media, block, reorder, cover, guard functions and triggers |
| 13 | 20261212090013 | 0049_learning_paths_schema_reconciliation.sql | DIRECT_SQL+LEDGER_INSERT | guarded rename block skips (hosted already `path_id`); adds 4 overlapping admin/published-gated policies, hosted already has 12 |
| 14-16 | 20261212090014-090016 | 0050, 0051, 0052 | DIRECT_SQL+LEDGER_INSERT | start-lesson RPC, `final_answer_options` RLS enable, quiz-bridge `search_path` |
| 17 | 20261212090017 | `20261213120000_v16_push_device_registry.sql` staged under this version | CLI | `push_devices` + 2 RPCs; renumbered so it lands **before** `0053`, otherwise the push RPCs keep default PUBLIC EXECUTE |
| 18 | 20261212090018 | 0053_least_privilege_execute.sql | DIRECT_SQL+LEDGER_INSERT | EXECUTE/policy narrowing (part of the -392 grant delta) |
| 19-23 | 20261212090019-090023 | 0054-0058 | DIRECT_SQL+LEDGER_INSERT | FK indexes, support idempotency, bucket parity, invite release/uncertainty |
| 24 | 20261212090024 | 0059_catalog_policy_privileges.sql | DIRECT_SQL+LEDGER_INSERT | restores invoker privileges; no-interleave group with 0052+0053 |
| 25 | 20261212090025 | 0060_security_definer_contract_hardening.sql | DIRECT_SQL+LEDGER_INSERT | privileges only; revokes the one orphan EXECUTE |
| 26 | 20261213130000 | reconcile 0035 role architecture | CLI | fail-closed guard then 0035 ledger row; no DDL |
| 27 | 20261213150000 | hosted-only parity backfill | CLI | measured no-op live; makes a from-scratch rebuild faithful |
| 28 | 20261214090001 | 0061_invite_delivery_reconciliation.sql | DIRECT_SQL+LEDGER_INSERT | one admin RPC + its `authenticated` EXECUTE grant; guards `is_admin`/status/90s-horizon, reads `auth.users` evidence (non-SSO only), updates only the locked `instructor_invitations` row, never writes `auth.users`; rollback is one REVOKE |

## W1 hand-appended entries (2026-12-14, A03 — additive; tooling since repaired, regeneration executed)

- `0062_least_privilege_direct_dml.sql` | depth 1 | applied: no | ledger row: staged `20261214090002` | deps: 0015 grants (+0004 lineage) | guarded: yes (to_regclass on contact_messages; REVOKE is re-run-safe by Postgres semantics) | new objects: none (privileges only) | rollback: yes (GRANT block documented in the file header) | **DIRECT_SQL+LEDGER_INSERT** | BATCH last, after 0061 (staged key 20261214090002): pure additive REVOKE surface — full direct-DML revoke on `answer_options`, `final_answers`, `practice_answers`, `practice_attempts` (+ `contact_messages`, guarded, hosted-absent, incl. anon); SELECT-only conversion on `final_attempts`, `mini_project_progress`, `notifications`; **`final_answer_options` NOT touched** (studio direct insert until the RPC layer; 0051 must not be widened to revoke `authenticated`). Default-privileges decision = option (a): NO platform default change (hosted `pg_default_acl` probe: postgres-created public tables already lack DML defaults; supabase_admin-created ones carry full DML; a narrow tightening is not provable safe for sibling-web/dashboard consumers) — the standing rule is enforced by `test-migration-security-audit.cjs` caller-backed write allowlist (new non-allowlisted authenticated-writable table fails the audit).
- `0051_final_answer_options_rls.sql` reconciliation entry (generated row above kept unchanged): live effect already present hosted — read-only probe 2026-12-14 observed `relrowsecurity=true` and no `anon`/`public` DML ACL; A04 measured 55/55 RLS. Batch apply for step 15 is therefore **ledger-row only** (`INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('20261212090015','0051_final_answer_options_rls') ON CONFLICT (version) DO NOTHING`); its DDL is guarded and re-run-safe but the ledger row is what closes repo↔hosted parity.
- Step-count consequence (CORRECTED 2026-12-14 W1.5 — the four pre-repair sub-claims that stood here were all false by then): the frozen P02 list above stays a **28-step artifact**; with 0062 the live batch is **29 steps** (0062 = step 29, staged `20261214090002`). The generator has been REPAIRED and the regeneration EXECUTED (`1bb2863`→`d08d9cf`): `PENDING_NUMERIC_RE` is now the generic `/^00(?:3[7-9]|[4-9]\d)_/`, which matches both 0061 and 0062; DEPS/MODES/STAGE_NOTES carry the tail entries and `stage-hosted-batch.cjs` derives them from the same source of truth; the tally prints the derived **75 = files on disk** (CLI 3 | DIRECT_SQL+LEDGER_INSERT 26 | NOT_APPLICABLE 46), pending 29 = 26 + 3. `--check` exits 0 and regeneration is a proven fixed point (`scripts/db/test-gen-rollout-manifest.cjs` R1–R15, including the machine cross-check that the P02 section's 28 reconstructed versions equal staged steps 1–28). No count was hand-edited to agree.
- Immutable preview anchor (V19-60, W1.6; corrected W1.8 per A04 `24` §1; digest MOVED W1.8-commit-2 — see below): the single LIVE digest claim for the current package is `bundle_sha256 = da34ab5057cce550d67ea23205c3bdf4ea14828cde2bd28e1889e630a93970ed` at `source_count 29`, `status HELD`, built by `node scripts/db/prepare-atomic-preview.cjs <empty temp dir>` at HEAD `3a8c32b`. The frozen approval anchor was previously `d5c9cb4b9674275173395a857cc44722a0c93527a3d64198af4d512f3977c34a` — **it changed BY DESIGN, not silently**: the V19-84 idempotency-guard commit `3a8c32b` edited the bytes of twelve staged migrations (0037-0040, 0042-0048, 0055; guard clauses only, semantics unchanged, proven re-run-safe by `node scripts/db/test-twice-apply.cjs` exit 0 with identical catalog snapshots across two full passes). Any approval bound to `d5c9cb4b…c34a` covers the PRE-GUARD bytes and must be re-issued against `da34ab50…3970ed`. The digest is CONTENT-derived: commits touching no staged migration never move it; staged-migration edits always do. Machine cross-checks: `test-gen-rollout-manifest.cjs` R12 (29/28 step-list agreement) + R14 (shape-vs-bytes agreement); full JSON: `.argon/w1/w18d-preview.txt`. Earlier waves quoted the 28-source bundle `9d5bc5e5…` — **superseded, not a mismatch**: it predates the deriveKeys generalisation (which added 0062) AND 0054's V19-64 guarded rewrite. CORRECTION (V19-83): the W1.6 claim "no tracked file cites it" was FALSE as written — `git grep 9d5bc5e5 HEAD` finds it **as an explicit supersession label** in `ROLLOUT_MANIFEST.md` (this very line), `22_W1_6_REPAIR.md`, `11_MASTER_HANDOFF.md` and `25_W1_7_DOC_SUPERSESSION.md`; no line cites it as a LIVE anchor, which is the property that matters. Any dated historical digest elsewhere stays history; verify against the value in this line.
- Gate-shape decisions (W1.6; W1.8 corrections inline): (1) `verify-migration-safety.cjs` accepts an unwrapped file only when every statement is individually re-run-safe (option (a)); 0054 passes that way. The original justification ("the apply procedure must run bodies through the `unwrap()` path") was **refuted by A04 `24` §4 as unimplemented at the time** (V19-80): the procedure text then instructed pasting file content verbatim and staging copied raw bytes. Now closed for real: this manifest's per-step shape (both here and `:104`) names the **unwrapped body**, `stage-hosted-batch.cjs --emit-batch` emits ready-to-run `batch/steps/*.sql` through the same `unwrap()`, R14 pins text↔bytes agreement for all 29 steps; the shape now also carries `SET LOCAL lock_timeout='5s'` (V19-84) and the wrapped set is **23** — 16 uppercase + 7 lowercase incl. the two wrapped timestamped twins — derived from real batch membership, not a class filter), and VMS/gen/unwrap share one case-insensitive control rule (V19-78; VMS additionally ignores deferred function bodies — V19-81 judgement). VMS remains an **advisory per-file linter, not a batch gate**. (2) The security audit no longer touches the fresh-install evidence file by default: plain runs write `.argon/w1/fresh-install-audit.json`; `artifacts/…/fresh-install-audit.json` updates only with explicit `--write-tracked` (guard test R13). Wording fix (V19-82): that artifacts file is **git-ignored, not tracked** (`.gitignore:82` = `/artifacts/`) — the guard protects evidence invisible to `git status`/`git diff`, so verify it by HASH (`a50d3379…2672d8`), never by `git diff`.
- Harness delta attested this session: `node scripts/db/test-migration-security-audit.cjs` = **20 checks PASS** exit 0 with 0062 in the chain (was 17; red observed pre-0062 at `final_answers: authenticated keeps direct DML`, exit 1); `verify-migration-safety.cjs 0062` exit 0; `replay-to-real-pg.cjs` `REAL-PG REHEARSAL: PASS` (pending-batch 26 files, was 25; PostgreSQL 17.12 physical dump+restore equality true); `test-restore-parity.cjs` verdict PASS (grant categories are PLATFORM_DRIFT-reported, not gated); `test-invite-delivery-security.cjs` exit 0; `test-course-revision-drafts.cjs` exit 0; new jest contract `__tests__/backend/migration-0062-direct-dml-privileges.test.ts` (4 tests) red→green observed.

