# Web Agent Delta — V14F only

Apply nothing automatically. Read `V14F_SHARED_BACKEND_HANDOFF.md` and diff the live schema first.

## Changed since the previous shared snapshot

1. **`v14f_rate_limit_atomicity`** (migration `20261206120938`):
   - `app_private.enforce_write_rate_limit` now takes a transaction-scoped advisory lock per user+bucket before COUNT/INSERT.
   - New `course_unlikes` bucket; likes/support/reports/enrollments/assessment starts/avatar uploads use AFTER-INSERT triggers (idempotent retries do not consume quota).
   - Client-visible behavior: over-limit writes fail with `RATE_LIMITED`; normal usage is unchanged. No table/RPC signature change.
2. **`v14_rate_limits`** (migration `20261206112254`): first server-side limits and 7-day ledger pruning.
3. **`v14_secure_catalog_views`** (migration `20261206101657`): `v_course_catalog` is `security_invoker`; anon/student cannot read drafts; admin can. `course_like_counts` remains published-only aggregate.
4. Release manifest now includes `signingCertSha256`; release workflow creates a draft unless `publish=true`.
5. Advisor remediation migrations `20261206131629`–`20261206132044`: like totals move to an internal table with invoker view; anon cannot execute `is_admin`; authenticated RLS policies use scalar-subquery `auth.uid()`; admin ALL policies are split; six FK indexes added; global prune sampling varies per transaction.

## No change

No table/column/RPC signature changes. RLS behavior is equivalent for authorized users; anon draft access stays denied and anon `is_admin` execution is revoked. Like totals remain public for published courses. No Web source code was modified.

## Web actions required

- Add the app-facing rate-limit message/cooldown; do not auto-retry in a loop.
- Link the download page to the immutable release tag’s `update-manifest.json` + APK + `SHA256SUMS.txt`; show `signingCertSha256`.
- Keep the public deletion-request URL/legal text as external approvals; do not publish unapproved text.
- Run the cross-client matrix before claiming integration PASS.
