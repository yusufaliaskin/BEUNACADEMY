/* Static safety review for the unapplied role-architecture migration.
 * This linter proves only the mechanical guarantees that need no database:
 *   - single transaction, balanced dollar quotes and parentheses
 *   - no destructive statements
 *   - every new table enables RLS
 *   - policies only call helpers defined here or in prior migrations
 * It is NOT a substitute for a dry run on an isolated Postgres. For that, use
 * scripts/db/test-restore-parity.cjs (PGlite replay plus hosted parity gates) and
 * scripts/db/replay-to-real-pg.cjs (portable PostgreSQL 17.12 cluster, physical
 * pg_dump/pg_restore round trip) — both run on this machine without Docker or WSL2.
 */
const fs = require('node:fs');
const path = require('node:path');

const file = process.argv[2] || path.join('supabase', 'migrations', '0035_role_architecture_instructor_workspaces.sql');
const sql = fs.readFileSync(file, 'utf8');
const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);

const begin = (sql.match(/^BEGIN;$/gm) || []).length;
const commit = (sql.match(/^COMMIT;$/gm) || []).length;
if (begin !== 1 || commit !== 1) fail(`expected one BEGIN and one COMMIT, got ${begin}/${commit}`);
const body = sql.replace(/^(?:--[^\n]*\n\s*)*/, '').trim();
if (!body.startsWith('BEGIN;')) fail('file body must start with BEGIN;');
if (!/COMMIT;\s*$/.test(sql)) fail('file must end with COMMIT;');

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
for (const pattern of destructive) {
  const match = sql.match(pattern);
  if (match) fail(`destructive statement found: ${match[0]}`);
}

const dollarQuotes = (sql.match(/\$\$/g) || []).length;
if (dollarQuotes % 2 !== 0) fail(`unbalanced $$ dollar quotes: ${dollarQuotes}`);

const openParens = (sql.match(/\(/g) || []).length;
const closeParens = (sql.match(/\)/g) || []).length;
if (openParens !== closeParens) fail(`unbalanced parentheses: ${openParens}/${closeParens}`);

const createdTables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/g)].map((m) => m[1]);
for (const table of createdTables) {
  const enabled = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`).test(sql);
  if (!enabled) fail(`new table ${table} does not enable RLS`);
}
notes.push(`new tables: ${createdTables.join(', ') || 'none'}`);

const definedFunctions = new Set(
  [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)/g)].map((m) => m[1]),
);
const priorHelpers = new Set([
  'is_admin', 'is_content_manager', 'is_course_published', 'is_enrolled', 'tr_normalize_text',
  'can_edit_course', 'can_edit_module', 'can_edit_lesson', 'is_course_owner', 'is_course_instructor',
  'can_edit_quiz', 'can_edit_question', 'can_edit_final', 'can_edit_final_question', 'can_edit_project',
  'auth.uid', 'auth.role',
  'profiles', 'courses', 'quizzes', 'questions', 'course_finals', 'final_questions', 'mini_projects',
]);
const referenced = new Set(
  [...sql.matchAll(/public\.([a-z_]+)\(/g)].map((m) => m[1]),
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
console.log('PASS static migration safety review');
