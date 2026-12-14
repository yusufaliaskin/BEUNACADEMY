# 27 — W1.8d approval-package regeneration + V19-87 closure evidence (A03, 2026-12-14)

Tracks the package work A04's acceptance (`26_W1_8_ACCEPTANCE.md` @ 9eea2fc) required:
the artifact the operator follows must match the accepted tooling. `artifacts/**` is
git-ignored, so this file is the TRACKED proof. Nothing here opened a hosted
connection; no apply, no push, no approval action taken.

HEAD while gates ran: `882bea6` (working tree dirty only in `scripts/db/*` with the
final gate-script content; `git diff HEAD -- supabase/migrations` empty, so the
frozen anchor was never at risk).

## 1. Delivered artifacts

- Batch directory (THE apply artifact):
  `artifacts/verification/hosted-migration-manifest/batch-preview-2026-12-14T16-27-01-590Z/`
  — 29 `migrations/` verbatim copies + 29 `steps/` ready-to-run files.
  Byte-identical (`diff -r` exit 0 on both subdirs) to the intermediate
  `batch-preview-2026-12-14T16-20-00-826Z/` emitted before the final VMS-only edits;
  older dirs (incl. `batch-SUPERSEDED-22steps`, the 27-file dir) preserved untouched.
- Root `MANIFEST.json`: `generatedAt 2026-12-14T16:27:01.602Z`, 29 migration entries,
  **29/29 entries carry a valid 64-hex `stepSha256`**.
- `APPROVAL_PACKAGE.md` (rewritten): sha256
  `d25fd4d58cd55a7ea966ae184bf734c4e1c0700f06bef3f44c327f6ca730a5d4`
  (pre dir-rename content `6cfe8f0c4febde8f70ca1b8440e9b23542679332ba37f6f0d785d3f876b7023a`).
- Anchor: live bundle `da34ab5057cce550d67ea23205c3bdf4ea14828cde2bd28e1889e630a93970ed`,
  source_count 29, status HELD — re-attested by `prepare-atomic-preview` this run.
  Old `d5c9cb4b…c34a` appears exactly once, as a supersession label.
- Package now agrees with `supabase/ROLLOUT_MANIFEST.md:104/:225` on the step shape;
  27→29 everywhere; `migrations/` relabelled "verbatim source copies — NOT the apply
  artifact (23 of 29 contain an inner COMMIT;)"; `supabase db push --linked --yes`
  DEMOTED (executes verbatim files; CLI 3.6.0 per-file transaction semantics NOT
  VERIFIED — limited to the three timestamped twins with `ON CONFLICT` self-heal);
  `ledger-inserts.sql` FALLBACK ONLY; V19-89 advisory added (web-core baseline
  creates `public.course_revisions`; mobile-only replay fails `0016:14` 42P01 — an
  ORDER problem, not drift); §7b splits the five approval decisions with repo
  citations (`supabase/functions/admin-invite-instructor/index.ts:49-52`, `:35`).

## 2. Content gate (V19-87 remedy) — R16 in `test-gen-rollout-manifest.cjs`

NOT mtime: R16 resolves the newest `batch-preview-*/`, asserts `steps/` exists, is
the 29-member derived set of `stage.allEntries()` (not a hard-coded list), and every
file's sha256 equals fresh `stage.stepSql()` output; batch-local MANIFEST stepSha256
parity checked when present. Proven red-then-green earlier this phase (stale dir →
`FAIL … has NO steps/`; post-emit → PASS). W1.8d sweep logs below ran at the final
script content.

## 3. V19-88b — two sweep reds adjudicated, then fixed in the LINTER (not silenced)

The strengthened wrapped-branch scan (V19-88) flagged 0039 and 20261213150000:
- `0039: FAIL unpaired CREATE POLICY: course_media_write` — FALSE POSITIVE:
  `DROP POLICY IF EXISTS course_media_write ON storage.objects;` sits at
  `0039:52`, four grouped drops ahead of multi-line policy bodies; the create at
  `:58` is >320 chars from its drop (window heuristic).
- `20261213150000: FAIL bare CREATE TABLE, unpaired CREATE POLICY:
  course_likes_own_read` — FALSE POSITIVE ×2: the create table is inside
  `if to_regclass('public.course_likes') is null then` (`:50-51`); the policy texts
  at `:110/:112/:114` are single-quoted literals EXECUTED only after a
  `pg_policies … policyname = r.name` existence check (`:123-127`).
Authority for "false positive": `test-twice-apply.cjs` applies both files TWICE
against one PGlite catalog with identical snapshots (exit 0, §4) — runtime-proven
re-run-safe; the text heuristics were wrong.

Fix (commit below): `preciseReRunIssues` pairing became NAME-KEYED FILE-WIDE for
`drop policy if exists` (same semantics as the trigger rule), `to_regclass('<t>')
is null` exempts that table name, and a quoted-literal `create policy` under a
`pg_policies…policyname = r.name` loop guard is exempted. Rule still bites:
negative control (0039 copy with `:82` `DROP TRIGGER IF EXISTS
trg_linked_course_media` neutered by comment) → exit 1
`FAIL wrapped but not re-run-safe (V19-88): unpaired CREATE TRIGGER:
trg_linked_course_media`. Migration bytes were NOT touched, so the anchor stands.
Post-fix sweep: 24 exit 0 / 5 exit 1 — identical red set to the pre-W1.8c baseline
(0049, 0050, 0051, 0052, `20261213120000` v16 repack; pre-existing conservative
unwrapped-file lints, unchanged by this work).

## 4. Gate record (separate redirections; exit read from `$?`; never piped)

All at HEAD `882bea6` with the final dirty-script tree unless noted.

| Command | Exit | Log (.argon/w1/) | sha256 (first 16) |
|---|---|---|---|
| `node --check` ×3 edited scripts | 0 | inline | — |
| `verify-migration-safety.cjs` ×29 | 24×0 / 5×1 (baseline set, §3) | `w18f-vms-*.txt` | index below |
| control: 0039 trigger-drop neuter | 1 (expected FAIL) | `w18f-vms-negative-control.txt` | `b4a07e4da8244a5d` |
| `test-gen-rollout-manifest.cjs` (pre-emit) | 0 — PASS 16 checks | `w18f-testgen-1.txt` | `b022dd79a84fd620` |
| `stage-hosted-batch.cjs --emit-batch` | 0 | `w18f-emit.txt` | `b60c03ce53ceac22` |
| `test-gen-rollout-manifest.cjs` (pins newest dir) | 0 — PASS 16 | `w18f-testgen-2.txt` | `b022dd79a84fd620` (identical log) |
| `test-twice-apply.cjs` + `BEUN_TWICE_APPLY_REPORT=.argon/w1/w18f-twice-report.json` | 0 — PASS pass1/pass2/identical snapshots, ledger 30 = 29 staged + in-file 0035 self-record | `w18f-twice.txt` / report also at `%TEMP%\w18f-twice-report.json` | `ee13a0023559ace7` / report `737fe529f4d4eac3` |
| `prepare-atomic-preview.cjs "%TEMP%\w18f-prev"` | 0 → `da34ab50…3970ed`, 29, HELD | `w18f-preview.txt` | `7a7889e1e06197d8` |
| sweep index (29 per-log sha256 lines) | — | `w18f-vms-sweep-index.txt` | `014cd3f48377b216` |

## 5. Verbatim excerpt — APPROVAL_PACKAGE.md §7 (apply) as shipped

```text
**PRIMARY (approved) procedure — the `steps/` files.** Run each file in
`batch-preview-2026-12-14T16-27-01-590Z/steps/<version>_<name>.sql` **whole, in batch order A→F**, via the
Supabase MCP `execute_sql` tool or a linked read-verified psql session. One file = one transaction, exactly
the shape published in `supabase/ROLLOUT_MANIFEST.md` §P02 (`:104`):

BEGIN; SET LOCAL lock_timeout='5s'; <unwrapped body>; INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('<staged version>','<stem>') ON CONFLICT (version) DO NOTHING; COMMIT;

- `<unwrapped body>` = the source file's statements with its own `BEGIN;/COMMIT;` removed by `unwrap()`
  (`scripts/db/prepare-atomic-preview.cjs:60-68`, case-insensitive); leading `--` rationale is carried into
  the step file (V19-79).
- `SET LOCAL lock_timeout='5s'` (V19-84): ACCESS-EXCLUSIVE DDL fails fast (55P03) instead of queueing behind
  live reads, and the ENTIRE step — body and ledger row — rolls back together.
- Retry safety: every step is idempotency-guarded (V19-84) and the ledger insert is `ON CONFLICT (version)
  DO NOTHING`, so re-running any step after a partial commit or lost session cannot wedge and cannot
  double-record — proven by `node scripts/db/test-twice-apply.cjs` (exit 0, identical catalog snapshots across
  two full 29-step passes against one database).
- After each sub-batch run its section of `post-deploy-verification.sql` before starting the next.

**DEMOTE: `npx supabase db push`.** Not the primary path: push executes the **verbatim** `migrations/` copies
(inner `COMMIT;` included), and CLI 3.6.0's per-file transaction semantics are **NOT VERIFIED** (A04,
`26_W1_8_ACCEPTANCE.md`) — unproven, not safe. If a CLI route is ever chosen, limit it to the three
timestamped twins (`20261213120000` v16 repack — unwrapped; `20261213130000`/`20261213150000` — fully
guarded); those are CLI-admissible by name, and a re-push after a lost ledger write self-heals because their
DDL is guarded and any direct ledger inserts are `ON CONFLICT DO NOTHING`. Never push from the repository
root (0001–0011 would be offered to a database that already holds their objects).

**FALLBACK ONLY: `ledger-inserts.sql`.** Recovery bookkeeping for a step whose body committed but whose
ledger row did not (cannot happen on the `steps/` path — both are in one transaction). Past it ONLY as the
exact subset of missing versions, never wholesale after raw file content.
```

## 6. Clean-HEAD confirmation (post-commit)

Commit A: `9675220` (scripts + docs 12/27; `git diff 882bea6..9675220 -- supabase/migrations`
empty). Gates re-run at `9675220`, all separate redirections:

| Command | Exit | Log (.argon/w1/) | sha256 (first 16) |
|---|---|---|---|
| `gen-rollout-manifest.cjs --check` | 0 — CHECK PASS: no drift | `w18g-check.txt` | `5f4bfe1c0fd4d1be` |
| `test-gen-rollout-manifest.cjs` | 0 — PASS 16 | `w18g-testgen.txt` | `b022dd79a84fd620` (identical to w18f) |
| `verify-migration-safety.cjs` 0039 | 0 | `w18g-vms-0039.txt` | `0eb3e86397da4f03` |
| `verify-migration-safety.cjs` 20261213150000 | 0 | `w18g-vms-150000.txt` | `3ebbf0a4fd723b9b` |
| `test-twice-apply.cjs` (report `%TEMP%\w18g-twice-report.json`, copy in .argon/w1/) | 0 — identical snapshots | `w18g-twice.txt` | `ee13a0023559ace7` (identical to w18f) |
| `prepare-atomic-preview.cjs "%TEMP%\w18g-prev"` | 0 → `da34ab50…3970ed` / 29 / HELD | `w18g-preview.txt` | `1b616d5fd590c20e` |

(`stage-hosted-batch.cjs --check-only` was probed once at HEAD, is NOT a supported
gate flag, exited 1 mid-JSON, and its log was deleted; no gate depends on it.)
This addendum itself is commit B (docs-only; no gate-affecting file changed in it,
`git diff 9675220..<B> -- supabase scripts artifacts` empty by construction).

## 7. Not done / parked (by design)

No hosted connection, apply, push or approval action; `26_W1_8_ACCEPTANCE.md` and
`08_COMPLETE_GAP_REGISTER.md` untouched (A04 owns); `src/features/**` untouched;
T4 fixture question (`supabase/tests/role-and-content-fixtures.sql:21`) parked;
no dependency installs; `docs/antigravity-discovery/` (someone else's untracked
dir) left alone. Approvals must be re-bound to `da34ab50…3970ed` before apply.
