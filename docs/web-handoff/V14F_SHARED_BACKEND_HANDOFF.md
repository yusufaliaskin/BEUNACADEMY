# BEÜN Academy Shared Backend Handoff — V14F → v1.0.0

Project ref: `uyallpcykygkdcezpgym` · Date: 2026-12-06 · Mobile app source: `72e6d6f` + V14F rate-limit work (see final report for exact commit).
No secrets, tokens, user rows or connection strings are included.

## Ownership / migration rule

- Mobile owns the hosted migration history until a single shared owner is explicitly assigned.
- **No simultaneous hosted DDL** from Web and Mobile. Web changes must be additive and old-client compatible.
- Deploy order: compatible backend → clients → deprecation (if ever). Existing APK builds keep using the API.
- Canonical column types: `src/data/supabase/hosted.types.ts` (copied in this handoff package). The web project should generate its own types from the live schema and diff before applying anything.

## Applied migration history (live)

`202612020014 mobile_quiz_bridges`, `202612020015 mobile_missing_domains`, `20261202160158 fk_indexes_0016`, `20261203145826 mobile_video_position_0017`, `20261203150902 mobile_security_column_grants_0018`, `20261203150929 mobile_final_questions_read_policy_0019`, `20261203160142 questions_id_grant_0020`, `20261204165556 v11_study_sessions`, `20261204171945 v11_learning_path_seeds`, `20261204201937 v11_legal_public_read`, `20261204202350 v11_support_admin_update`, `20261204205359 v11_support_answered_status`, `20261204220802 v121_announcement_visibility`, `20261204231433 v1211_quiz_detail_security`, `20261205004519 v122_final_result_review_privacy`, `20261205163444 v13_course_likes`, `20261205164551 v13_course_likes_grants`, `20261205173919 v13_course_like_counts_published`, `20261205180746 v13_course_likes_rpc_only_writes`, `20261205203655 v13_notify_new_courses`, `20261205234901 v13f_course_catalog_like_count`, `20261206101657 v14_secure_catalog_views`, `20261206112254 v14_rate_limits`, `20261206120938 v14f_rate_limit_atomicity`, `20261206131629 v14f_advisor_like_totals`, `20261206131739 v14f_advisor_anon_access`, `20261206131828 v14f_advisor_rls_initplan`, `20261206131914 v14f_advisor_policy_consolidation`, `20261206131945 v14f_advisor_fk_indexes_and_prune`, `20261206132044 v14f_advisor_anon_admin_and_support_cleanup`.

## Shared data surface

| Group | Tables / views | Notes |
|-------|----------------|-------|
| Catalog | `courses`, `categories`, `course_modules`, `lessons`, `lesson_blocks`, `lesson_assets`, `quizzes`, `questions`, `answer_options`, `media_assets`, `course_revisions`, `publication_receipts` | Published rows only for anon/student; drafts visible to admins via RLS. |
| Public views | `v_course_catalog` (security_invoker), `course_like_counts` (security_invoker over internal totals) | Like totals live in `app_private.course_like_totals`, maintained by an AFTER trigger on `course_likes`; the view joins published courses only. `v_course_catalog` exposes `like_count`, `module_count`, `lesson_count`, `total_minutes`, `enrollments_count`, category relation and search vector. |
| Learning | `enrollments`, `course_progress`, `lesson_progress`, `learning_activity`, `learning_notes`, `lesson_bookmarks`, `lesson_highlights`, `course_bookmarks`, `mini_project_progress`, `study_sessions`, `study_plans`, `search_history`, `operation_idempotency` | Private, account-scoped RLS. |
| Assessment | `quiz_attempts`, `quiz_answers`, `quiz_receipts`, `final_attempts`, `final_answers`, `practice_attempts`, `practice_answers` | Server-side grading; answer keys never returned before submission. Unique `(profile_id, client_attempt_id)`. |
| Social | `course_likes` (own rows only), `course_like_counts` (public totals) | Likes written only through `api_set_course_like`; direct table writes revoked for clients. |
| Profile / prefs | `profiles`, `user_settings`, `user_privacy_preferences`, `user_legal_acceptances` | Theme (`system|light|dark`), language, goals, reading theme, reduced motion/transparency, haptics, glass mode, notification flags. |
| Support / legal / privacy | `support_requests`, `privacy_requests`, `legal_documents`, `notifications`, `notification_reads`, `announcements` | Own-row reads; admin updates audited; announcement visibility is server-side. |
| Admin/audit | `audit_logs`, `course_revisions`, `publication_receipts` | Admin RPCs enforce `is_admin()`; actor refs set null on account deletion. |

## Client-facing RPCs (signatures)

Auth/enrollment: `enroll_course_self(p_course text) → jsonb`, `complete_lesson_self(p_lesson text) → jsonb`, `record_study_session(p_minutes int, p_operation_id text, p_lesson_id text) → jsonb`. `public.course_enrollment_count` is authenticated-only; the catalog view uses `app_private.course_enrollment_count` internally. `public.is_admin` is authenticated-only and used by RLS; anon execute is revoked.

Likes: `api_set_course_like(p_course_id text, p_liked boolean) → jsonb` (auth required, published-only, idempotent, returns `{liked, likeCount}`).

Quiz: `api_quiz_intro(p_quiz text)`, `api_quiz_detail(p_quiz text)`, `api_quiz_start(p_quiz text, p_client_attempt text)`, `api_quiz_save(p_attempt uuid, p_question text, p_response jsonb)`, `api_quiz_state(p_attempt uuid)`, `api_quiz_submit(p_attempt uuid, p_answers jsonb)`, `api_quiz_result(p_attempt uuid)`, `api_quiz_receipt_by_client(p_client_attempt text)`, `api_quiz_attempt_json(p_attempt uuid)`, `api_practice_start(...)`, `api_practice_submit(...)` — all return `jsonb`.

Final: `api_final_intro(p_course text)`, `api_final_detail(p_course text)`, `api_final_start(p_course text, p_client_attempt text)`, `api_final_submit(p_attempt uuid, p_answers jsonb)`, `api_final_result(p_attempt uuid)`, `api_final_receipt_by_client(p_course text, p_client_attempt text)`, `api_course_completion(p_course text)`.

Other: `api_save_video_position(p_lesson text, p_position_seconds int, p_revision int)`, `api_project_progress(p_project text, p_checked int[])`, `is_enrolled(p_course text)`, `course_enrollment_count(p_course_id text)`.

Admin-only: `api_publish_course`, `api_restore_course`, `api_save_quiz_questions`, `api_studio_*`. All use `is_admin()`; do not expose admin keys in the web client bundle.

## Error semantics

`AUTH_REQUIRED`, `ENROLLMENT_REQUIRED`, `COURSE_NOT_FOUND`/`LESSON_NOT_FOUND`, `QUIZ_NOT_FOUND`/`FINAL_NOT_FOUND`, `ATTEMPT_NOT_FOUND`, `RATE_LIMITED` (client maps to “Çok fazla deneme…”, 60s cooldown, no auto-retry loop), `CONFLICT`, `VALIDATION`, `NETWORK`.

## Rate limits (server-side, V14F atomic)

Atomic transaction-scoped advisory lock per `user+bucket`; COUNT→INSERT is serialized. AFTER-INSERT triggers so idempotent no-ops (`ON CONFLICT DO NOTHING`) do not consume quota; likes also count deletes in a separate `course_unlikes` bucket. Ledger pruned per-key and globally (per-transaction sampled ≈1/101, max 500 rows, 7-day retention, `created_at` index). Admins bypass; service-role storage writes with no `auth.uid` are not user-limited.

| Bucket | Limit |
|--------|-------|
| course_likes / course_unlikes | 60/min each |
| support_requests | 5/hour |
| content_reports | 10/hour |
| enrollments | 30/min |
| quiz_attempts / final_attempts start | 10/min each |
| assessment_submit (quiz+final) | 20/min combined bucket |
| avatar_uploads | 10/hour |
| legacy | bookmarks 60/min, learning_notes/search_history unchanged |

Proven by a real 8-way parallel PostgREST QA test: 5 accepted, 3 `RATE_LIMITED`, 0 server errors; like/unlike double-calls produced one row-state change each.

## Storage

Buckets `avatars`, `course-covers`, `lesson-images`: public-read, 2 MB, MIME allowlist PNG/JPEG/WebP. `storage.objects` BEFORE INSERT/UPDATE trigger limits avatar uploads to 10/hour per owner when `auth.uid()` is non-null and `owner` is set; writes remain restricted to the avatar owner folder `avatars/<auth.uid()>/...`. Client additionally sniffs image magic bytes. Public avatar visibility must be stated accurately in the legal/privacy text; private-avatar migration is an institutional decision.

## Auth / consent / deletion

Email+password auth is the MVP path; Google/Apple are disabled until provider credentials are configured. Recovery uses PKCE callback with replay/expiry checks. Legal acceptance is stored per user/document version; do not fabricate acceptance. In-app deletion creates a `privacy_requests` row; real deletion requires server-side Storage cleanup + Admin API `deleteUser` (contract prepared, not enabled).

## Catalog/search/sort contract

Published-only, `v_course_catalog` invoker rights; anonymous SELECT policies no longer call `is_admin`, and anon cannot execute it. Draft=0 for anon/student. Deterministic order: `like_count DESC, published_at DESC, id ASC`. Cursor pagination is stable. Search matches title/subtitle/description/skills with Turkish normalization. Web must use the same view and not invent columns.

## GitHub release asset contract

Generator: `scripts/release/generate-update-manifest.mjs`. Manifest fields:
`versionName`, `versionCode`, `packageName` (`dev.beun.academy`), `channel: "stable"`, `apkFileName` (`BEUN-Academy-v<versionName>.apk`), `sha256`, `signingCertSha256`, `sizeBytes`, `minSdk`, `supportedAbis`, `publishedAt`, `releaseNotes[]`.

Web download page must read version/date/size/minSdk/ABI/SHA-256 from this manifest and link the APK from the **same immutable release tag**. Do not host a second APK copy. Workflow is manual; default creates a **draft** (`publish=false`), stable/latest requires explicit approval. `signingCertSha256` is displayed; the app still verifies the installed APK signer/package/version, not hash alone.

## Cross-client acceptance matrix

`PENDING_WEB_INTEGRATION`: web enroll → mobile view; mobile lesson complete → web progress; web like → mobile count; mobile profile/avatar → web; admin publish → both catalogs; attempts; legal consent; settings; private-data isolation. No fake PASS.
