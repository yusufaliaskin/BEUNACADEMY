/**
 * V19.1 W1 (A03): static contract for migration 0062_least_privilege_direct_dml.sql.
 * Complements the live-replay checks in scripts/db/test-migration-security-audit.cjs:
 * this file pins the TEXT of the additive revoke so a future edit that silently
 * widens or narrows the grant surface fails in the normal jest gate too.
 * Scope source: docs/qoder-v19-discovery/14_W1_PRIVILEGE_DEPENDENCY_MAP.md §5.
 */
import fs from 'fs';
import path from 'path';

const MIGRATIONS = path.resolve(__dirname, '../../supabase/migrations');

function find0062(): { file: string; sql: string } {
  const file = fs.readdirSync(MIGRATIONS).find((n) => /^0062_.*\.sql$/.test(n));
  if (!file) throw new Error('migration 0062_*.sql is missing — W1 least-privilege revoke not authored');
  return { file, sql: fs.readFileSync(path.join(MIGRATIONS, file), 'utf8') };
}

const revokeFor = (sql: string, table: string, roles: string) => {
  const re = new RegExp(`REVOKE\\s+([A-Z,\\s]+)\\s+ON\\s+public\\.${table}\\s+FROM\\s+${roles}\\s*'?\\s*;`, 'i');
  const m = sql.match(re);
  return m ? (m[1] ?? '').toUpperCase().replace(/\s+/g, '') : null;
};

describe('migration 0062 least-privilege direct DML (V19.1 W1)', () => {
  test('0062 exists and is a single-transaction additive revoke-only migration', () => {
    const { sql } = find0062();
    expect((sql.match(/^BEGIN;$/gm) || []).length).toBe(1);
    expect((sql.match(/^COMMIT;$/gm) || []).length).toBe(1);
    // Additive privilege tightening only, measured on non-comment code lines:
    // no GRANT, no DDL, no data statements, no platform default-privilege change.
    const code = sql.replace(/^\s*--.*$/gm, '');
    expect(code).not.toMatch(/^\s*GRANT\b/im);
    expect(code).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bALTER\s+DEFAULT\s+PRIVILEGES\b/i);
    expect(code).not.toMatch(/\bDELETE\s+FROM\b/i);
  });

  test('full direct-DML revoke on the five caller-less tables', () => {
    const { sql } = find0062();
    for (const table of ['answer_options', 'final_answers', 'practice_answers', 'practice_attempts']) {
      expect(revokeFor(sql, table, 'authenticated')).toBe('SELECT,INSERT,UPDATE,DELETE');
    }
    expect(revokeFor(sql, 'contact_messages', 'authenticated,\\s+anon')).toBe('SELECT,INSERT,UPDATE,DELETE');
  });

  test('SELECT-only conversion keeps client reads alive on three tables', () => {
    const { sql } = find0062();
    for (const table of ['final_attempts', 'mini_project_progress', 'notifications']) {
      expect(revokeFor(sql, table, 'authenticated')).toBe('INSERT,UPDATE,DELETE');
    }
  });

  test('final_answer_options is deliberately NOT touched (studio direct insert until RPC migration)', () => {
    const code = find0062().sql.replace(/^\s*--.*$/gm, '');
    expect(code).not.toMatch(/REVOKE[^;]*\bfinal_answer_options\b/i);
    expect(code).not.toMatch(/GRANT[^;]*\bfinal_answer_options\b/i);
    // And the historical 0051 file stays untouched by this wave's contract.
    const s0051 = fs.readFileSync(path.join(MIGRATIONS, '0051_final_answer_options_rls.sql'), 'utf8');
    expect(s0051).toMatch(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.final_answer_options\s+FROM\s+PUBLIC,\s*anon/i);
    expect(s0051).not.toMatch(/REVOKE[^;]*FROM[^;]*authenticated/i);
  });
});
