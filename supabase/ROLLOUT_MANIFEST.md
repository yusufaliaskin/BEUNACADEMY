# BEÜN Academy — Supabase rollout manifest

Generated: 2026-12-13T20:46:55.374Z by `scripts/db/gen-rollout-manifest.cjs` (re-runnable, read-only).
Evidence: `artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/` catalog captures (55 tables, 89 routines, 156+ policies, RLS on every table) + `hosted-2026-12-13/` definer/capture set + `hosted-ledger-map.json`.
Hosted project: `uyallpcykygkdcezpgym` (production). NOTHING in this manifest has been applied; every hosted step needs explicit user approval.

## CLI filename defect and the batch key space

- Supabase CLI 3.6.0 lists only `<timestamp>_name.sql` files; numeric `00xx_*` files are listed with an empty remote column and `v13f_/v14_/v14f_/v16_` files are skipped entirely.
- The 30 hosted ledger rows (timestamped versions) correspond to local files only via object evidence (see `HOSTED_LEDGER_MAP.md`; 25 mapped, 5 web-owned v13 rows, 0 mismatches).
- `v16_push_devices.sql` (legacy name) is therefore not deployable through the ledger. Fix: `20261213120000_v16_push_device_registry.sql` is a byte-equivalent, already-idempotent repack with a CLI-recognised version; the legacy file stays untouched for history. `stage-hosted-batch.cjs` should now select the repacked file.
- DECISION (audit 2026-12-13): `0060_security_definer_contract_hardening.sql` stays numeric under `DIRECT_SQL+LEDGER_INSERT`, together with the rest of the pending numeric chain (0037–0061). Renaming only 0060 would split one batch across two ledger semantics (CLI-applied 0060 but CLI-skipped predecessors) with no parity gain; a direct `db push` today would still not apply its predecessors. If a pure-CLI route is ever chosen, every pending numeric file must be repacked to timestamps, not just 0060.
- `0035` was applied hosted with NO ledger row (all 3 tables + 28 functions + the 0035 storage policies verified present). Fix: `20261213130000_reconcile_0035_role_architecture.sql` re-verifies every object catalog-guarded (policies checked across `public` + `storage`; the guard list is 37 because 0039 retires `course_media_update`), aborts the batch on any mismatch (fail-closed), and inserts the `0035` ledger row ON CONFLICT DO NOTHING. Rollback: delete rows `0035`, `20261213130000` from `supabase_migrations.schema_migrations`; no schema was created or dropped.

## Per-migration rollout table

Columns: applied-hosted = object evidence vs 2026-12-12 capture (not filename). ledger = hosted `schema_migrations` version mapped to this file. deploy path = see legend below. mode = rollout action.

| file | objects | applied-hosted | ledger | depends-on | idempotent | destructive | tx | deploy path | mode |
|---|---|---|---|---|---|---|---|---|---|
| 0001_core_identity_and_catalog.sql | 21 | PARTIAL 13/21 | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0002_learning_quiz_and_gamification.sql | 31 | PARTIAL 11/31 | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0003_personal_notifications_and_sync_fields.sql | 17 | PARTIAL 4/17 | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0004_rls_grants_views_and_triggers.sql | 70 | PARTIAL 3/70 | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0005_storage_buckets_and_policies.sql | 12 | no | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0006_quiz_receipts_and_atomic_rpcs.sql | 14 | PARTIAL 1/14 | — | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0007_d4_security_patch.sql | 4 | PARTIAL 1/4 | — | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql | 3 | no | — | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0009_question_explanation_confidentiality.sql | 0 | n/a (no new objects) | — | — | n/a | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0010_record_study_minutes_v2.sql | 1 | no | — | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0011_text_download_manifest.sql | 1 | no | — | — | yes | none | no | NOT_APPLICABLE | NEVER replay vs hosted/web baseline (proven failures: 0002 client_attempt_id, 0004 13 absent tables) |
| 0012_lesson_video_versions.sql | 6 | no | — | — | no: bare CREATE TABLE ; bare CREATE INDEX ; unprotected CREATE TRIGGER lesson_video_versions_immutable | none | no | NOT_APPLICABLE | local-only; excluded from batch (no client callers) |
| 0013_text_manifest_rich_blocks.sql | 1 | no | — | — | yes | none | no | NOT_APPLICABLE | local-only; excluded from batch (no client callers) |
| 0014_quiz_mobile_bridges.sql | 2 | yes | 202612020014 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
| 0015_mobile_missing_domains.sql | 44 | PARTIAL 35/44 | 202612020015 | — | yes (guarded: DO/EXECUTE bodies) | none | no | NOT_APPLICABLE | already applied hosted |
| 0016_fk_indexes.sql | 40 | yes | 20261202160158 | — | yes | none | no | NOT_APPLICABLE | already applied hosted |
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
| 0035_role_architecture_instructor_workspaces.sql | 76 | PARTIAL 71/76 | — | — | yes (guarded: DO/EXECUTE bodies) | none (body-only: drops:0 deletes:1) | no | NOT_APPLICABLE | ledger repair via 20261213130000 (no DDL re-run) |
| 0037_role_and_invitation_integrity.sql | 23 | PARTIAL 11/23 | — | 0035 | no: bare CREATE INDEX ; bare CREATE FUNCTION ; unprotected CREATE POLICY courses_assigned_instructor_update (+1) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0038_course_review_revisions.sql | 10 | PARTIAL 6/10 | — | 0035,0037 | no: bare CREATE FUNCTION ; unprotected CREATE TRIGGER trg_course_history ; unprotected CREATE TRIGGER trg_curriculum_edit (+10) | none (body-only: drops:0 deletes:1) | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0039_course_media_integrity.sql | 12 | no | — | 0035,0038 | no: bare CREATE INDEX ; bare CREATE FUNCTION ; unprotected CREATE POLICY course_media_no_client_overwrite (+3) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0040_atomic_lesson_blocks.sql | 3 | no | — | 0038 | no: bare CREATE FUNCTION ; unprotected CREATE TRIGGER trg_direct_lesson_blocks_version ; unprotected CREATE TRIGGER trg_lesson_blocks_version | none (body-only: drops:0 deletes:1) | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0041_published_course_revision_drafts.sql | 6 | no | — | 0038 | yes (guarded: DO/EXECUTE bodies) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0042_transactional_curriculum_reorder.sql | 2 | no | — | 0041 | no: bare CREATE FUNCTION | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0043_course_cover_draft_uploads.sql | 5 | no | — | 0039 | no: bare CREATE FUNCTION ; unprotected CREATE POLICY storage_course_covers_draft_insert ; unprotected CREATE POLICY storage_course_covers_scope_insert (+2) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0044_publish_existing_course_revision_edits.sql | 6 | PARTIAL 1/6 | — | 0038,0041 | no: bare CREATE FUNCTION | none (body-only: drops:0 deletes:1) | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0045_full_course_revision_publication.sql | 8 | no | — | 0044 | no: bare CREATE FUNCTION | none (body-only: drops:0 deletes:13) | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0046_revision_learner_data_guards.sql | 2 | no | — | 0045 | no: bare CREATE FUNCTION ; unprotected CREATE TRIGGER trg_revision_lesson_references ; unprotected CREATE TRIGGER trg_revision_asset_references | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0047_revision_lesson_media.sql | 9 | no | — | 0039,0045 | no: bare CREATE TABLE ; bare CREATE INDEX ; bare CREATE FUNCTION (+2) | none (body-only: drops:0 deletes:1) | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0048_revision_assessment_history_guards.sql | 1 | no | — | 0046 | no: unprotected CREATE TRIGGER trg_revision_quiz_references ; unprotected CREATE TRIGGER trg_revision_question_references ; unprotected CREATE TRIGGER trg_revision_final_references (+2) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0049_learning_paths_schema_reconciliation.sql | 4 | no | — | 0035 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0050_lesson_start_tracking.sql | 1 | no | — | 0035 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0051_final_answer_options_rls.sql | 1 | no | — | 0015 | yes (guarded: DO/EXECUTE bodies) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0052_fix_quiz_bridge_search_path.sql | 2 | yes | — | 0014 | yes | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0053_least_privilege_execute.sql | 5 | PARTIAL 4/5 | — | 0035-0052,v16 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0054_fk_indexes_role_tables.sql | 6 | no | — | 0035,0037,0038 | no: bare CREATE INDEX | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0055_support_request_idempotency.sql | 2 | no | — | 0021,0037 | no: bare CREATE INDEX ; bare ADD COLUMN | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0056_storage_bucket_parity.sql | 4 | no | — | storage,0035,0053 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0057_invite_delivery_release.sql | 1 | no | — | 0035,0037 | yes (guarded: DO/EXECUTE bodies) | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0058_invitation_delivery_uncertainty.sql | 1 | no | — | 0037,0057 | yes (guarded: DO/EXECUTE bodies) | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0059_catalog_policy_privileges.sql | 0 | n/a (no new objects) | — | 0049,0052,0053 | n/a | none | no | DIRECT_SQL+LEDGER_INSERT | BATCH step (pending; order per stage-hosted-batch.cjs) |
| 0060_security_definer_contract_hardening.sql | 0 | n/a (no new objects) | — | 0035,0053 | n/a | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0056-0059 (privileges only) |
| 0061_invite_delivery_reconciliation.sql | 1 | no | — | 0037,0057,0058 | yes | none | yes | DIRECT_SQL+LEDGER_INSERT | BATCH after 0060 (admin reconciliation RPC + its authenticated grant). A04 audit hardened in-place (0061 applied nowhere): F2 status<>'pending'->not_pending (mirrors 0057), F1 NULL-or-in-flight delivery_requested_at->reconcile_too_soon, F4 email match filtered `is_sso_user=false ORDER BY created_at DESC,id LIMIT 1`, F3 delivered only when `delivery_requested_at<=invited_at`; F5 lower(email) seq-scan documented as accepted inherited cost (no index on Supabase-managed auth.users) |
| 20261213120000_v16_push_device_registry.sql | 5 | no | — | 0037 (replaces legacy v16 slot; content-independent) | yes | none | no | CLI | BATCH step after 0059/0060 (v16 slot) |
| 20261213130000_reconcile_0035_role_architecture.sql | 0 | n/a (no new objects) | — | 0035 objects only | n/a | none | yes | CLI | BATCH final step (ledger convergence) |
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

Tally: CLI 3 | DIRECT_SQL+LEDGER_INSERT 24 | NOT_APPLICABLE 46 (total 73).

- **CLI** — timestamp-named local file, ledger-recorded by the CLI itself. Shape: `supabase migration list --remote` (read-check parity) then, after approval, `supabase db push`; the CLI inserts the `schema_migrations` row. Today only `20261213120000`, `20261213130000` and `20261213150000` qualify directly; the staged APPROVAL_PACKAGE copies (20261212090001-25) are the CLI-admissible twins of the numeric pending files.
- **DIRECT_SQL+LEDGER_INSERT** — numeric-named pending file (0037–0061): CLI 3.6.0 cannot sequence it, so the batch applies its content in one transaction and records the ledger explicitly. Shape (approval-gated, per step): `BEGIN; <file content>; INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('<staged timestamp 202612120900NN>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;` via MCP `execute_sql` or linked psql; never via `db push` under the numeric name.
- **NOT_APPLICABLE** — nothing to deploy: already applied hosted (ledger-mapped or verified present), replay-forbidden 0001–0011, local-only 0012/0013, superseded legacy `v16_push_devices.sql`, and 0035 whose repair runs through 20261213130000 instead of re-applying DDL.

## Atomicity plan (0052 / 0053 / 0059 + revision publications)

- 0052 (quiz-bridge definitions, working copy now RETAINS app_private USAGE — the two security_invoker catalog views depend on it) and 0059 (restores invoker privileges, scopes path policies) interlock: applying the old committed 0052 variant without 0053/0059 in the same transaction window risks a broken catalog view or a PUBLIC-readable policy gap. Staged-batch order (APPROVAL_PACKAGE.md): 0037→0052 → v16 slot (staged copy of the repack) → 0053 → 0054 → 0055 → 0056 → 0057 → 0058 → 0059 → 0060 → 20261213130000 → 20261213150000 → 0061 (staged 20261214090001), each inside its own BEGIN/COMMIT, with 0052+0053+0059 treated as one no-interleave group.
- A direct `supabase db push` of this repo instead sorts numeric files before the `20261213*` trio, so the v16 repack would land after 0060. Operationally harmless — no pending migration, policy or deployed function references `push_devices`/`register_push_device`/`revoke_push_device` (the consuming Edge Function is undeployed) — but then `0053` would have already run and the two push RPCs would keep their default PUBLIC EXECUTE, which is why the batch stages v16 at `20261212090017` instead of relying on repo sort order.
- 0044/0045/0046 publication RPC replacements already run inside single transactions; the batch runner must not parallelise steps.
- Every pending numeric file is staged into the approval batch as a timestamped copy (20261212090001-20261212090025 + the `20261213*` trio) per `APPROVAL_PACKAGE.md`; hashes in `checksums.txt` bind content.

## Security-definer hardening verdict (0060)

- Hosted capture 2026-12-13: all 81 public SECURITY DEFINER routines already pin search_path; the local chain defines none unpinned (verified by `scripts/db/analyze-definer-hardening.cjs`). The 82 advisor warnings are the definer grants themselves, not mutable paths.
- 61 authenticated-executable SD routines audited contract-by-contract against `src/` + QA scripts + web repo + RLS policy expressions (`definer-hardening.json`, `contract-table.json`): 11 are called from hosted policies (keep EXECUTE; definer avoids RLS recursion), the rest have real app callers.
- REVOKE applied to exactly one orphan: `admin_assign_course_owner(text, uuid)` (zero callers anywhere; superseded by `admin_assign_course_instructor`). Rollback: single GRANT (documented in the file).
- Deliberately NOT converted to security_invoker: privacy-boundary RPCs (answer-key/final/quiz readers, revision publication) intentionally read rows/columns that RLS denies `authenticated`; invoker conversion changes semantics and can only be proven with hosted smoke writes, which this wave forbids. List: 47 api_* + admin_* family + 11 policy helpers + guard/trigger helpers retained as SD with pinned paths.

### Classification footnote

- For pending files 0037+ the `applied-hosted` column measures name-existence in the 2026-12-12 capture; PARTIAL/yes values there usually reflect routines or policies redefined from an EARLIER already-applied file (for example 0052 redefines the api_quiz_detail that 0014 created). Rollout decisions key off the ledger map and the batch ordering, not off that column alone.
- The 0035 row shows PARTIAL 71/76 because its 7 plain indexes are not covered by the FK-only index capture files; a live read-only MCP probe on 2026-12-13 found ALL 7 hosted (idx_profiles_role_status, idx_courses_owner_id, idx_courses_review_status, idx_course_assignments_instructor, idx_audit_events_created_at, idx_audit_events_entity, ux_instructor_invitations_pending_email). 0035 object equivalence is therefore fully verified.
- The 20261213150000 row shows PARTIAL 8/9 solely because `course_likes_course_id_idx` is absent from the 2026-12-12 FK-index capture files; the same live MCP probe (2026-12-13, V13-A03-5 `pg_indexes` read) confirmed it exists hosted. All 9 declared objects are live-verified; the file is a measured no-op on current hosted state.
- Classification method (audit fix V13-A03-6): idempotency/destructive heuristics run on body-stripped SQL — dollar-quoted DO/function bodies are removed before measuring, then re-added as an explicit `guarded: DO/EXECUTE bodies` / `body-only` label when the full text still trips a marker. This is why rows like 20261213150000 no longer show `bare CREATE TABLE`/`deletes:1` (its DDL is to_regclass-guarded and its only DELETE is inside the RPC body) and why function-body DROP/DELETE counts moved from top-level numbers to `body-only` labels. Row changes are diff-verifiable against the pre-fix snapshot.

## Restore fidelity

- Measured finding (A04 replay + live re-probe, 2026-12-13): the committed migration chain alone could NOT reproduce hosted state — the `course_likes` table family (table, 3 `course_likes_own_*` policies), `api_set_course_like(text,boolean)`, the `course_like_counts` view and 3 `p_projects_write_ins/_upd/_del` policies existed ONLY hosted, in no committed migration of either repo (zero grep hits; live-only web v13 DDL per `docs/BACKEND.md`).
- Closed by `20261213150000_hosted_only_parity_backfill.sql`: all 10 objects backfilled verbatim from live catalog output, every creation name/table-guarded, verified a no-op on current hosted and idempotent under double replay in the harness (revision test now 19 PASS, including a dedicated assertion block). Without the `course_like_counts` block the chain aborts at `v14_secure_catalog_views.sql`, so the backfill is a hard prerequisite of any from-scratch rebuild, not cosmetic.
- `active_courses` was a QA misreport: it does NOT exist hosted (to_regclass null; live public views are exactly `course_like_counts` + `v_course_catalog`) and appears in no repo migration — excluded from the backfill.
- Trigger divergence kept OUT of the backfill: hosted runs `trg_profiles_role_guard BEFORE UPDATE OF role -> prevent_profile_role_escalation()` (measured live); pending **0037:51-55 does embed `DROP TRIGGER IF EXISTS` for both legacy names** and then creates `trg_profiles_guard_role BEFORE INSERT OR UPDATE -> guard_profile_role()` in the same file. This is the one hosted-visible destructive step in the batch; it widens coverage rather than removing it, is safe for signup because `handle_new_user` is postgres-owned SECURITY DEFINER, and needs a post-apply QA smoke check on `role`/`account_status` writes.
- Isolated restore parity is now executed, not asserted: `node scripts/db/test-restore-parity.cjs` replays 65 committed files into a fresh PGlite and diffs hosted ⊆ replay using `scripts/db/restore-parity-fingerprint.sql` -> `verdict: PASS`, exit 0. Zero hosted-only tables and routines remain; views and sequences digests are byte-identical; local-only tables are exactly `lesson_video_versions`, `push_devices`, `user_levels`, `user_preferences`.
- Index and sequence parity are measured from the live catalog (158 hosted indexes, 1 sequence; `hosted-schema-fingerprint.json`). The PGlite gap is closed: `node scripts/db/replay-to-real-pg.cjs` applies the same 65-file chain on a disposable real PostgreSQL 17.12 cluster and reproduces the identical inventory (59 tables, 134 routines, 188 policies, 592 table grants, 222 routine grants, 67 triggers, 57 RLS-enabled), then verifies a physical `pg_dump -Fc` -> `pg_restore` round trip. That is rehearsal evidence on repository-derived schema only — NOT a hosted data backup. The +392 `table_grants` delta is fully decomposed (V14.1, see `artifacts/backup-20261213/GRANT_DELTA.md`): 417 hosted rows are `TRIGGER`/`TRUNCATE`/`REFERENCES` materialized by Supabase's provisioned `ALTER DEFAULT PRIVILEGES` for `anon`/`authenticated`/`service_role`, 28 replay rows are `postgres`-grantee rows for the 4 tables hosted does not have yet, and 3 rows are this batch's own least-privilege narrowing. None of it is a privilege gap. The live ACL must still be captured alongside the batch.
- Data is outside restore fidelity: 1,218 rows over 39 tables, the `auth` tables (4 users, 149 refresh tokens, email provider only) and 13 Storage objects (5,874,486 B) exist in no migration. `hosted-guard-state.json` additionally proves the `0049` rename block is a hosted no-op (hosted already has `path_id`, `PRIMARY KEY (path_id, course_id)`, `learning_path_courses_path_id_fkey`), so those 5 rows are not rewritten by the batch.

## Docker-free hosted backup assessment (2026-12-13, real commands)

| route | status | evidence |
|---|---|---|
| `supabase db dump` / `db pull` | NOT_AVAILABLE | `docker --version` -> command not found; CLI dump requires Docker and no Docker/WSL install is approved. |
| direct `pg_dump`/`psql` (portable) | NOT_AVAILABLE (one-time credential setup closes it) | binaries verified present at `artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/` (pinned sha256 in preflight); `python scripts/db/preflight-hosted-connection.py` -> exit 2 `BLOCKED: Windows generic credential BEUN Academy:database-backup is absent`. No DB password exists in the repo/env; storing it in Windows Credential Manager is a user action. |
| Management API backup | NOT_AVAILABLE | `SUPABASE_ACCESS_TOKEN` not set in environment; creating one is a user action (account access). |
| Supabase MCP `execute_sql` (read-only) | LIVE | in-session probe `select count(*), max(version) from supabase_migrations.schema_migrations` -> 30 / 20261206132044, matching the 2026-12-12 captures. Schema-only logical backup works via catalog functions (`pg_get_functiondef`, `pg_get_viewdef`, `pg_get_constraintdef`, `pg_indexes`) — this is how the 22-definer-auth/24-policies-quals snapshots were produced. |

Consequence: a restore point BEFORE any hosted apply is achievable today as a schema-definition + grant + row-count dump over MCP (no Docker). Full physical/byte-accurate restore (Auth config, Storage objects, PITR) needs the Dashboard or the pooler credential; it must be part of the apply-approval conversation, not assumed. No hosted write was performed for this assessment.

## Local gate results (2026-12-13)

- `node scripts/db/test-course-revision-drafts.cjs` — 19/19 PASS, exit 0 (re-run 2026-12-13 after the parity-backfill edit), selection widened to 0037-0060 + `20261213*` (0001-0011 stay excluded; 0007 columns such as `lesson_assets.updated_at` are absent by design).
- `node scripts/db/test-restore-parity.cjs` — `verdict: PASS`, exit 0 (65 files replayed into an isolated PGlite; hosted ⊆ replay).
- `node scripts/db/test-role-and-content.cjs` — 6 PASS, exit 0.
- `node scripts/db/test-migration-security-audit.cjs` — fresh-install replay (web baseline -> 0012-0035 -> v13 stub -> v13f/v14/v14f -> 0037-0061 + v16 repack/reconcile), 17 checks PASS, exit 0; `BEUN_SKIP_0061=1` reproduces a FAIL on the dedicated 0061 reconciliation check, proving it guards that migration.
- `npx jest __tests__/services/supabase-contract-usage.test.ts __tests__/services/assessment-rpc-privacy.test.ts __tests__/services/quiz-detail-rpc.test.ts __tests__/studio/curriculum-reorder-contract.test.ts --maxWorkers=2` — 4 suites / 14 tests PASS, exit 0.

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
- `node scripts/db/test-migration-security-audit.cjs` — `PASS - 16 checks`, exit 0.
- `npx jest __tests__/services/instructor-admin-invite-error-mapping.test.ts
  __tests__/services/admin-invite-instructor-validation.test.ts
  __tests__/services/admin-invite-delivery.test.ts --runInBand` — 3 suites / 24 tests PASS, exit 0.
- `npx tsc --noEmit` — exit 0, no output. `npx eslint` over every changed TS/TSX/CJS file with
  `--max-warnings=0` — exit 0. `npx jest` for `translation-coverage` plus the two invite suites —
  3 suites / 16 tests PASS, exit 0, so the three new Turkish `safeMessage` literals are gated.

## P02 exact live change list (28 steps; NOTHING executed)

`node scripts/db/stage-hosted-batch.cjs` and `node scripts/db/prepare-atomic-preview.cjs <tmpdir>` both
derive this list from tracked SQL and print SHA-256 per file. The rehearsal bundle is
`BEGIN; SET LOCAL lock_timeout='5s'; <28 bodies> COMMIT;` with no ledger writes — local only.
Per hosted step the shape is `BEGIN; <file body>; INSERT INTO supabase_migrations.schema_migrations
(version,name) VALUES ('<version>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;`.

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

## Needs-approval queue (nothing executed)

1. **Before any hosted write** — one-time credential setup, then a real dump. Nothing else is missing:
   the pinned portable client is verified working (`psql`/`pg_dump` 17.12, and
   `node scripts/db/replay-to-real-pg.cjs` proves initdb + `pg_dump -Fc` + `pg_restore` on this machine).
   1. Control plane project settings -> Connect -> Session pooler (NOT the transaction pooler, which
      cannot serve `pg_dump`): host `aws-1-eu-west-1.pooler.supabase.com`, port `5432`,
      database `postgres`, username `postgres.uyallpcykygkdcezpgym`, plus the session-pooler database
      password set in Dashboard -> Settings -> Data API.
   2. Store that password as a **generic credential** in Windows Credential Manager named
      `BEUN Academy:database-backup`, user `postgres.uyallpcykygkdcezpgym`, using the GUI or
      `cmdkey /generic:"BEUN Academy:database-backup" /user:"postgres.uyallpcykygkdcezpgym" /pass:<password>`
      (prefix the command with a space so it stays out of shell history). Never paste the password into
      chat, a file, a committed env or any printed output; the scripts read it from the credential store
      only and print no value.
   3. `python scripts/db/preflight-hosted-connection.py` must then print the read-only PASS line, and a
      real `pg_dump --format=custom --schema=public` plus a Storage object inventory must be captured
      into `artifacts/`. `supabase db dump` and Docker are not needed.
   4. The same dump is then restored into the disposable local cluster by the rehearsal script and
      compared, which is what "verified restore" means before any step of P02 runs.
2. Production write approval for the 28 steps above in this exact order, one transaction each, ledger
   insert inside the same transaction, stopping on the first mismatch, and never adding a ledger row
   for a step whose schema effect was not verified read-only afterwards.
3. `supabase migration list --remote` re-check, `get_advisors` delta, and
   `artifacts/verification/hosted-migration-manifest/post-deploy-verification.sql` (now also checks the
   single consolidated profiles guard, the parity objects and the 13-table row baseline) after apply.
4. Invitation Edge Function + SMTP; push credential rotation review (separate waves).

## W1 hand-appended entries (2026-12-14, A03 — additive; regeneration deferred to the generator-repair step)

- `0062_least_privilege_direct_dml.sql` | depth 1 | applied: no | ledger row: staged `20261214090002` | deps: 0015 grants (+0004 lineage) | guarded: yes (to_regclass on contact_messages; REVOKE is re-run-safe by Postgres semantics) | new objects: none (privileges only) | rollback: yes (GRANT block documented in the file header) | **DIRECT_SQL+LEDGER_INSERT** | BATCH last, after 0061 (staged key 20261214090002): pure additive REVOKE surface — full direct-DML revoke on `answer_options`, `final_answers`, `practice_answers`, `practice_attempts` (+ `contact_messages`, guarded, hosted-absent, incl. anon); SELECT-only conversion on `final_attempts`, `mini_project_progress`, `notifications`; **`final_answer_options` NOT touched** (studio direct insert until the RPC layer; 0051 must not be widened to revoke `authenticated`). Default-privileges decision = option (a): NO platform default change (hosted `pg_default_acl` probe: postgres-created public tables already lack DML defaults; supabase_admin-created ones carry full DML; a narrow tightening is not provable safe for sibling-web/dashboard consumers) — the standing rule is enforced by `test-migration-security-audit.cjs` caller-backed write allowlist (new non-allowlisted authenticated-writable table fails the audit).
- `0051_final_answer_options_rls.sql` reconciliation entry (generated row above kept unchanged): live effect already present hosted — read-only probe 2026-12-14 observed `relrowsecurity=true` and no `anon`/`public` DML ACL; A04 measured 55/55 RLS. Batch apply for step 15 is therefore **ledger-row only** (`INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('20261212090015','0051_final_answer_options_rls') ON CONFLICT (version) DO NOTHING`); its DDL is guarded and re-run-safe but the ledger row is what closes repo↔hosted parity.
- Step-count consequence: the frozen P02 list above stays a **28-step artifact**; with 0062 the pending live batch is **29 steps** (0062 = step 29). `gen-rollout-manifest.cjs` regeneration remains DEFERRED to the generator-repair step (line-172 regex `/^00(?:3[7-9]|[45][0-9]|60)_/` matches neither 0061 nor 0062; DEPS/MODES entries missing; tally prints 73 vs 75 files on disk after 0062). Counts were not edited to agree; this section is the authoritative delta until regeneration.
- Harness delta attested this session: `node scripts/db/test-migration-security-audit.cjs` = **20 checks PASS** exit 0 with 0062 in the chain (was 17; red observed pre-0062 at `final_answers: authenticated keeps direct DML`, exit 1); `verify-migration-safety.cjs 0062` exit 0; `replay-to-real-pg.cjs` `REAL-PG REHEARSAL: PASS` (pending-batch 26 files, was 25; PostgreSQL 17.12 physical dump+restore equality true); `test-restore-parity.cjs` verdict PASS (grant categories are PLATFORM_DRIFT-reported, not gated); `test-invite-delivery-security.cjs` exit 0; `test-course-revision-drafts.cjs` exit 0; new jest contract `__tests__/backend/migration-0062-direct-dml-privileges.test.ts` (4 tests) red→green observed.

