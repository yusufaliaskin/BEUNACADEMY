/* Static safety review for one migration file.
 * THIS IS AN ADVISORY PER-FILE LINTER, NOT A BATCH GATE (V19-80 acceptance,
 * A04 24 §3): exit 0 means "nothing this linter can see is wrong", never
 * "safe to apply" — it does not model catalog state or dynamic SQL.
 * Proven mechanical guarantees, no database needed:
 *   - single transaction (case-insensitive — the SAME rule as
 *     gen-rollout-manifest.cjs isTransactional, V19-78), OR unwrapped-but-fully-
 *     guarded re-run-safe statements under the per-step batch wrapper
 *     (W1.6; see verify block below)
 *   - balanced dollar quotes (raw) and parentheses (comment+string-stripped)
 *   - no destructive statements — scanned on COMMENT-STRIPPED text with string
 *     literals PRESERVED (V19-79 rule: comments are inert, an EXECUTE '…'
 *     payload is not; so a rollback note in a header no longer dooms a clean
 *     file, while a DROP TABLE inside a string literal still fails)
 *   - every new table enables RLS
 *   - policies only call helpers defined here or in any prior migration
 *     (allowlist derived from supabase/migrations/**, V19-80 acceptance item 3;
 *     the stale hard-coded list is gone)
 *     the stale hard-coded list is gone; cross-repo table ownership such as
 *     web-core-owned public.course_revisions in 202611300001_web_core.sql is
 *     out of scope by design for this single-file linter — V19-89)
 * It is NOT a substitute for a dry run on an isolated Postgres. For that, use
 * scripts/db/test-restore-parity.cjs (PGlite replay plus hosted parity gates) and
 * scripts/db/replay-to-real-pg.cjs (portable PostgreSQL 17.12 cluster, physical
 * pg_dump/pg_restore round trip) — both run on this machine without Docker or WSL2.
 */
const fs = require('node:fs');
const path = require('node:path');
const pre = require('./prepare-atomic-preview.cjs'); // dollar/quote-aware top-level splitter

const root = path.resolve(__dirname, '../..');
const migDir = path.join(root, 'supabase', 'migrations');
const file = process.argv[2] || path.join('supabase', 'migrations', '0035_role_architecture_instructor_workspaces.sql');
const sql = fs.readFileSync(file, 'utf8');
const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
const stripLiterals = (s) => stripComments(s).replace(/'(?:''|[^'])*'/gs, "''").replace(/"(?:""|[^"])*"/gs, '""');

// Migration-time executable text: top-level statements with the DEFERRED
// dollar-quoted bodies of CREATE FUNCTION/PROCEDURE removed (they run at call
// time, not apply time — V19-81 judgement: `20261213150000`'s
// `delete from public.course_likes` at :86 is ordinary `api_set_course_like`
// logic inside its body, never a migration data delete). DO-block bodies and
// everything else STAY (they execute at apply time). A file this lexer cannot
// parse is not "clean" — it fails loudly.
let execText = sql;
try {
  execText = pre.statements(sql).map((s) =>
    /create\s+(?:or\s+replace\s+)?(?:function|procedure)/i.test(stripComments(s))
      ? s.replace(/\$\w*\$[\s\S]*?\$\w*\$/g, ' ')
      : s).join(' ');
} catch (e) { fail('unlexable SQL (unterminated quote/statement): ' + e.message); }

// V19-78: one case-insensitive transaction-control rule, shared with the
// generator (gen.isTransactional) and preview unwrap() (already /i at
// prepare-atomic-preview.cjs:62-64). Uppercase-only counting let lowercase
// wrappers classify as "unwrapped" in the manifest-vs-VMS pair (0060) and let
// a lowercase begin; without commit; pass as "re-run-safe" (A04 synthetic (h)).
const begin = (stripComments(execText).match(/^\s*begin\s*;/gim) || []).length;
const commit = (stripComments(execText).match(/^\s*commit\s*;/gim) || []).length;
const strippedExec = stripComments(execText);
const body = sql.replace(/^(?:(?:\/\*[\s\S]*?\*\/|--[^\n]*)\s*)*/, '').trim();
// W1.6 option (a): accept EITHER a proper wrapper (one top-level BEGIN;/COMMIT;
// pair bookending the body) OR an unwrapped file whose statements are all
// individually re-run-safe. Rationale: the documented per-step batch shape is
// `BEGIN; <unwrapped body>; ledger INSERT; COMMIT;` (V19-80: the body is the
// UNWRAPPED one), so an in-file wrapper is redundant — applied verbatim, the
// file's own COMMIT ends the runner's transaction before the ledger insert.
// A file that is neither wrapped nor fully guarded remains FAIL (non-atomic
// AND retry-unsafe = the wedge class V19-64 removed).
const wrapped = begin === 1 && commit === 1 && /^\s*begin\s*;/i.test(body) && /commit\s*;\s*$/i.test(strippedExec.trimEnd());
// V19-88 (W1.8d): a wrapper protects ATOMICITY, not re-run-safety — a retry after
// a partial commit re-executes a wrapped file's body too, so bare CREATE TRIGGER /
// unpaired CREATE POLICY / unguarded ADD CONSTRAINT / bare CREATE VIEW / bare
// table-index-column DDL hard-error there exactly as they do unwrapped (26 of the
// 39 objects in V19-84's census sat in classes this linter could not see). These
// PRECISE guards run on BOTH branches. Text-scoped heuristics (name-keyed
// pairing, file-level catalog-guard presence) — advisory linter, not a catalog
// model. The coarse :77/:82 rules stay unwrapped-only: CREATE OR REPLACE FUNCTION
// with an identical signature IS re-runnable, which is the V19-84 accepted form.
function preciseReRunIssues(lower) {
  const out = [];
  // V19-88b (W1.8d sweep evidence): pairing is NAME-KEYED FILE-WIDE, the same
  // semantics as the trigger rule below — two window-only misses proved this
  // linter variant wrong on files the twice-apply rehearsal passed twice:
  //  - 0039 groups four `drop policy if exists` lines BEFORE multi-line policy
  //    bodies, so a later create sits >320 chars from its own drop;
  //  - 20261213150000 `create table public.course_likes` sits inside
  //    `if to_regclass('public.course_likes') is null then` (DO block), and its
  //    three policy texts are single-quoted literals EXECUTED only when a
  //    `pg_policies … policyname = r.name` loop finds them absent.
  // File-wide name pairing assumes the guard precedes the create (advisory
  // text-scope rule, not a catalog model — rehearsal remains the authority).
  const regGuarded = new Set([...lower.matchAll(/to_regclass\(\s*'(?:public|app_private)\.([a-z_0-9]+)'\s*\)\s+is\s+null/g)].map((m) => m[1]));
  const bareTbl = [...lower.matchAll(/create\s+table\s+(?!if\s+not\s+exists\s+)(?:(?:public|app_private)\.)?([a-z_0-9]+)/g)].map((m) => m[1]).filter((n) => !regGuarded.has(n));
  if (bareTbl.length) out.push('bare CREATE TABLE: ' + bareTbl.join(', '));
  if (/create\s+(?:unique\s+)?index\s+(?!if\s+not\s+exists|concurrently)/.test(lower)) out.push('bare CREATE INDEX');
  if (/alter\s+table[^;]*add\s+column\s+(?!if\s+not\s+exists)/.test(lower)) out.push('bare ADD COLUMN');
  if (lower.split(';').some((s) => /insert\s+into/.test(s) && !/on\s+conflict/.test(s))) out.push('INSERT without ON CONFLICT');
  const tn = [...lower.matchAll(/create\s+trigger\s+([a-z_0-9]+)/g)].map((m) => m[1]);
  const td = new Set([...lower.matchAll(/drop\s+trigger\s+if\s+exists\s+([a-z_0-9]+)/g)].map((m) => m[1]));
  const unpairedT = [...new Set(tn.filter((n) => !td.has(n)))];
  if (unpairedT.length) out.push('unpaired CREATE TRIGGER: ' + unpairedT.join(', '));
  const droppedPol = new Set([...lower.matchAll(/drop\s+policy\s+if\s+exists\s+([a-z_0-9]+)/g)].map((m) => m[1]));
  const loopGuard = /pg_policies[\s\S]{0,600}policyname\s*=\s*r\.name/.test(lower);
  for (const m of lower.matchAll(/create\s+(?:or\s+replace\s+)?policy\s+([a-z_0-9]+)/g)) {
    const n = m[1];
    if (droppedPol.has(n)) continue; // file-wide unconditional pre-drop (V19-88b)
    if (loopGuard && lower[m.index - 1] === "'") continue; // dynamic EXECUTE under pg_policies loop guard
    const window = lower.slice(Math.max(0, m.index - 320), m.index);
    if (!new RegExp(`pg_policies[\\s\\S]{0,240}${n}\\b`).test(window) &&
      !new RegExp(`policyname\\s*=\\s*'${n}'`).test(window)) { out.push('unpaired CREATE POLICY: ' + n); break; }
  }
  if (/add\s+constraint/.test(lower) && !/pg_constraint|to_regclass|if\s+not\s+exists/.test(lower)) out.push('ADD CONSTRAINT without a catalog guard');
  if (/create\s+view\b/.test(lower) && !/create\s+or\s+replace\s+view/.test(lower) && !/to_regclass|if\s+not\s+exists/.test(lower)) out.push('bare CREATE VIEW without a catalog guard');
  return out;
}
const preciseIssues = preciseReRunIssues(strippedExec.toLowerCase());
if (!wrapped) {
  const c = strippedExec.toLowerCase();
  const unguarded = [];
  if (/create\s+table\s+(?!if\s+not\s+exists)/.test(c)) unguarded.push('bare CREATE TABLE');
  if (/create\s+(?:unique\s+)?index\s+(?!if\s+not\s+exists|concurrently)/.test(c)) unguarded.push('bare CREATE INDEX');
  if (/create\s+(?:or\s+replace\s+)?function/.test(c)) unguarded.push('CREATE FUNCTION (needs the in-file transaction or a proven guard)');
  if (/alter\s+table[^;]*add\s+column\s+(?!if\s+not\s+exists)/.test(c)) unguarded.push('bare ADD COLUMN');
  // V19-80 acceptance item 3(a): INSERT ON CONFLICT is judged PER STATEMENT —
  // one guarded INSERT no longer whitelists every INSERT in the file (A04 (g)).
  if (c.split(';').some((s) => /insert\s+into/.test(s) && !/on\s+conflict/.test(s))) unguarded.push('INSERT without ON CONFLICT');
  if (/create\s+policy/.test(c) || /drop\s+policy\s+(?!if\s+exists)/.test(c)) unguarded.push('CREATE POLICY (needs the in-file transaction pairing it with its guards)');
  for (const p of preciseIssues) if (!unguarded.some((u) => u.startsWith(p.split(':')[0]))) unguarded.push(p);
  if (begin + commit > 0) unguarded.push(`unbalanced transaction control (${begin}/${commit})`);
  if (unguarded.length) fail(`not wrapped in BEGIN;/COMMIT; AND not re-run-safe: ${unguarded.join(', ')}`);
  else notes.push('unwrapped but re-run-safe (all statements guarded); transaction comes from the per-step batch shape BEGIN;<unwrapped body>;ledger INSERT;COMMIT;');
} else {
  if (preciseIssues.length) fail(`wrapped but not re-run-safe (V19-88): ${preciseIssues.join(', ')}`);
  notes.push('wrapped: one case-insensitive top-level BEGIN;/COMMIT; pair bookending the body (V19-78 shared rule); V19-88 precise re-run guard scan clean');
}

const destructive = [
  /\bDROP\s+TABLE\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\s+public\.(?!course_assignments\b)/i,
  /\bDROP\s+COLUMN\b/i,
  // The only permitted drop is the documented is_admin(uuid) ambiguity fix, executed
  // after every dependent policy/function has been rebuilt against is_admin_uuid.
  /DROP\s+FUNCTION\s+(?!IF\s+EXISTS\s+public\.is_admin\(uuid\))/i,
  /\bDROP\s+SCHEMA\b/i,
  /\bALTER\s+TYPE\b/i,
];
// V19-79 + V19-81: comment-stripped, string-preserving, function-body-free
// scan (see header rules). DO-block statements remain — they run at apply time.
const destructiveText = strippedExec;
for (const pattern of destructive) {
  const match = destructiveText.match(pattern);
  if (match) fail(`destructive statement found: ${match[0]}`);
}

const dollarQuotes = (sql.match(/\$\$/g) || []).length;
if (dollarQuotes % 2 !== 0) fail(`unbalanced $$ dollar quotes: ${dollarQuotes}`);

// V19-80 acceptance item 3(c): parens counted on comment+string-stripped text;
// raw counting reported phantom mismatches (0052 30/33 etc, A04 24 §3).
const openParens = (stripLiterals(execText).match(/\(/g) || []).length;
const closeParens = (stripLiterals(execText).match(/\)/g) || []).length;
if (openParens !== closeParens) fail(`unbalanced parentheses: ${openParens}/${closeParens}`);

const createdTables = [...strippedExec.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/gi)].map((m) => m[1]);
for (const table of createdTables) {
  const enabled = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`, 'i').test(strippedExec);
  if (!enabled) fail(`new table ${table} does not enable RLS`);
}
notes.push(`new tables: ${createdTables.join(', ') || 'none'}`);

const definedFunctions = new Set(
  [...strippedExec.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z_]+)/gi)].map((m) => m[1]),
);
// V19-80 acceptance item 3(b): the allowlist is DERIVED from every other
// migration in supabase/migrations/** (functions AND tables — policies/RPCs
// reference both), not from a hand-maintained snapshot that alone flagged
// 16 of 29 staged candidates for helpers that genuinely exist (A04 24 §3).
// The static seed covers only non-migration objects (auth schema helpers).
const priorHelpers = new Set(['auth.uid', 'auth.role']);
for (const f of fs.readdirSync(migDir)) {
  if (!f.endsWith('.sql') || path.join(migDir, f) === path.resolve(file)) continue;
  const t = stripComments(fs.readFileSync(path.join(migDir, f), 'utf8'));
  for (const m of t.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP\s+)?FUNCTION\s+(?:public|app_private)\.([a-z_]+)/gi)) priorHelpers.add(m[1]);
  for (const m of t.matchAll(/CREATE\s+(?:TEMP\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public|app_private)\.([a-z_]+)/gi)) priorHelpers.add(m[1]);
}
// V19-81 acceptance follow-up: `REFERENCES public.t(col)` is a TABLE FK clause,
// not a function call — the naive `public\.([a-z_]+)\(` scan flagged 0047's
// `REFERENCES public.course_revisions(id)` as an unknown helper. Real finding
// kept in the record: no migration creates course_revisions (it predates the
// chain — hosted-only drift, same class as 20261213150000 backfills). The linter
// only claims "unknown FUNCTION", never "unknown object".
// V19-81 + V19-89: `REFERENCES public.t(col)` is a TABLE FK clause, not a
// function call — the naive `public\.([a-z_]+)\(` scan flagged 0047's
// `REFERENCES public.course_revisions(id)` as an unknown helper. Note (V19-89):
// public.course_revisions is created in the sibling web-core baseline
// (`../BEUN Academy Web/supabase/migrations/202611300001_web_core.sql:371`),
// not hosted-only drift. This linter only claims "unknown FUNCTION", never
// cross-repo table existence.
const referenced = new Set(
  [...strippedExec.matchAll(/(\bREFERENCES\s+)?public\.([a-z_]+)\(/gi)]
    .filter((m) => !m[1])
    .map((m) => m[2]),
);
const unknown = [...referenced].filter((name) => !definedFunctions.has(name) && !priorHelpers.has(name));
if (unknown.length) fail(`policies/RPCs reference unknown helpers: ${unknown.join(', ')}`);

const tableGrants = [...sql.matchAll(/GRANT\s+[^;]+\s+ON\s+public\.([a-z_]+)\s+TO\s+authenticated;/gi)].map((m) => m[1]);
for (const table of createdTables) {
  if (!tableGrants.includes(table)) notes.push(`note: new table ${table} has no explicit GRANT in this file (verify prior grants)`);
}

const functionGrants = new Set(
  [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\(/g)].map((m) => m[1]),
);
for (const fn of definedFunctions) {
  if (!functionGrants.has(fn)) notes.push(`note: ${fn} has no explicit EXECUTE grant in this file`);
}

const rlsTables = [...sql.matchAll(/CREATE POLICY [a-z_]+ ON public\.([a-z_]+)/g)].map((m) => m[1]);
for (const table of new Set(rlsTables)) {
  if (!new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`).test(sql) &&
    !/known: prior migrations/.test('')) {
    notes.push(`note: policy added on ${table}; confirm RLS was enabled by a prior migration`);
  }
}

console.log(`Migration: ${file}`);
console.log(`Lines: ${sql.split('\n').length}; policies: ${rlsTables.length}; functions: ${definedFunctions.size}`);
for (const note of notes) console.log(`NOTE ${note}`);
if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure}`);
  process.exit(1);
}
console.log('PASS static migration safety review (ADVISORY per-file linter — not a batch gate; see header)');
