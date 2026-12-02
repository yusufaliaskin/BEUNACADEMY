import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { AppError } from '@/contracts/errors';
import type { CanonicalQuizSubmission, QuizDetailDto, QuizDraft } from '@/contracts/models';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import {
  createAttemptSnapshot,
  lockAttemptForSubmit,
  setAttemptAnswer,
  snapshotToDraft,
} from '@/features/assessment/domain/attemptStateMachine';
import { mergePartialStudyPlans } from '@/features/calendar/domain/calendarValidation';
import { NodeSqliteDriver } from '@/storage';
import {
  assertNoDevSeedInProduction,
  classifyErrorRetry,
  createAppServices,
  createStructuredLogger,
  redactTelemetry,
  withRequestLifecycle,
  type StructuredLogEntry,
} from '@/services/integration';

const ROOT_DIR = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const SEED_FILE = path.join(ROOT_DIR, 'supabase', 'seed', 'dev_seed.sql');

const ALL_MIGRATIONS = [
  '0001_core_identity_and_catalog.sql',
  '0002_learning_quiz_and_gamification.sql',
  '0003_personal_notifications_and_sync_fields.sql',
  '0004_rls_grants_views_and_triggers.sql',
  '0005_storage_buckets_and_policies.sql',
  '0006_quiz_receipts_and_atomic_rpcs.sql',
  '0007_d4_security_patch.sql',
  '0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql',
] as const;

const STUDENT_A = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'student.a@beun.edu.tr',
  password: 'PasswordA!2026',
  displayName: 'Ayşe Demir',
} as const;

const STUDENT_B = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'student.b@beun.edu.tr',
  password: 'PasswordB!2026',
  displayName: 'Mehmet Kaya',
} as const;

const SUPABASE_STUB_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text UNIQUE,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user::text);
$$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  owner uuid,
  public boolean NOT NULL DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id) ON DELETE CASCADE,
  name text NOT NULL,
  owner uuid,
  owner_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket_id, name)
);

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN position('/' in name) = 0 THEN ARRAY[]::text[]
    ELSE (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  END;
$$;

REVOKE ALL ON SCHEMA auth FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;

REVOKE ALL ON SCHEMA storage FROM PUBLIC;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT SELECT ON storage.buckets TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
`;

const PGLITE_DIST_DIR = path.dirname(require.resolve('@electric-sql/pglite'));
let cachedPgliteArtifacts: {
  readonly pgliteWasmModule: WebAssembly.Module;
  readonly initdbWasmModule: WebAssembly.Module;
  readonly fsBundleBytes: Buffer;
} | null = null;

function getPgliteArtifacts() {
  if (!cachedPgliteArtifacts) {
    cachedPgliteArtifacts = {
      pgliteWasmModule: new WebAssembly.Module(
        fs.readFileSync(path.join(PGLITE_DIST_DIR, 'pglite.wasm')),
      ),
      initdbWasmModule: new WebAssembly.Module(
        fs.readFileSync(path.join(PGLITE_DIST_DIR, 'initdb.wasm')),
      ),
      fsBundleBytes: fs.readFileSync(path.join(PGLITE_DIST_DIR, 'pglite.data')),
    };
  }
  return cachedPgliteArtifacts;
}

async function bootPgliteWithMigrations(): Promise<PGlite> {
  const { pgliteWasmModule, initdbWasmModule, fsBundleBytes } = getPgliteArtifacts();
  const proc = process as unknown as { type?: string };
  const win = globalThis as unknown as {
    window?: {
      location?: { pathname?: string };
      encodeURIComponent?: typeof encodeURIComponent;
    };
  };
  const prevType = proc.type;
  const hadWindow = Boolean(win.window);
  const prevLocation = win.window?.location;
  const prevEncode = win.window?.encodeURIComponent;

  proc.type = 'renderer';
  if (win.window) {
    if (!win.window.location) {
      win.window.location = { pathname: '/pglite/' };
    }
    if (!win.window.encodeURIComponent) {
      win.window.encodeURIComponent = encodeURIComponent;
    }
  }

  let db: PGlite;
  try {
    db = new PGlite({
      pgliteWasmModule,
      initdbWasmModule,
      fsBundle: new Blob([new Uint8Array(fsBundleBytes)]),
    });
    await db.waitReady;
  } finally {
    if (prevType === undefined) {
      delete proc.type;
    } else {
      proc.type = prevType;
    }
    if (hadWindow && win.window) {
      win.window.location = prevLocation;
      win.window.encodeURIComponent = prevEncode;
    }
  }
  await db.exec(SUPABASE_STUB_SQL);
  for (const file of ALL_MIGRATIONS) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.exec(sql);
  }
  const seedSql = fs.readFileSync(SEED_FILE, 'utf8');
  await db.exec(seedSql);

  for (const user of [STUDENT_A, STUDENT_B]) {
    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES ($1::uuid, $2, $3::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [user.id, user.email, JSON.stringify({ display_name: user.displayName })],
    );
  }

  return db;
}

type RpcFaultMode =
  | { readonly type: 'network_before_exec' }
  | { readonly type: 'lost_response_after_commit' };

interface FilterClause {
  readonly kind: 'eq' | 'neq' | 'in' | 'is_null' | 'gte' | 'lte';
  readonly column: string;
  readonly value: unknown;
}

const RPC_SIGNATURES: Record<
  string,
  { readonly params: readonly string[]; readonly returnsRow: boolean }
> = {
  enroll_in_course: { params: ['p_course_id'], returnsRow: true },
  enroll_in_course_v2: { params: ['p_course_id', 'p_operation_id'], returnsRow: true },
  mark_lesson_started: { params: ['p_lesson_id'], returnsRow: true },
  mark_lesson_started_v2: { params: ['p_lesson_id', 'p_operation_id'], returnsRow: true },
  save_video_position_v2: {
    params: ['p_lesson_id', 'p_position_seconds', 'p_revision', 'p_last_position_json'],
    returnsRow: true,
  },
  complete_lesson_v2: { params: ['p_lesson_id', 'p_operation_id'], returnsRow: false },
  submit_quiz_verified: {
    params: ['p_quiz_id', 'p_quiz_version', 'p_client_attempt_id', 'p_request_hash', 'p_answers'],
    returnsRow: false,
  },
  read_verified_receipt: { params: ['p_client_attempt_id'], returnsRow: false },
  set_bookmark_v2: {
    params: ['p_item_type', 'p_item_id', 'p_desired_state', 'p_expected_revision', 'p_operation_id'],
    returnsRow: true,
  },
  current_streak: { params: ['p_profile'], returnsRow: false },
  longest_streak: { params: ['p_profile'], returnsRow: false },
};

const JSON_COLUMNS = new Set([
  'outcomes_json',
  'prerequisites_json',
  'skills_json',
  'payload_json',
  'last_position_json',
  'interests_json',
  'response_json',
  'outcomes',
]);

function normalizePostgresValue(val: unknown): unknown {
  if (val instanceof Date) {
    return val.toISOString();
  }
  return val;
}

function normalizeRowDates<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = normalizePostgresValue(v);
  }
  return out as T;
}

/**
 * Real PGlite-backed SupabaseClient adapter executing every table query and RPC
 * inside Postgres transactions with `SET LOCAL ROLE` and `auth.uid()` RLS context.
 */
function createPgliteSupabaseClient(db: PGlite) {
  let activeSession: {
    user: { id: string; email: string; email_confirmed_at: string };
    access_token: string;
    refresh_token: string;
    expires_at: number;
  } | null = null;

  const authListeners = new Set<(event: string, session: typeof activeSession) => void>();
  const rpcFaults = new Map<string, RpcFaultMode>();

  const credentials = new Map<string, { id: string; email: string; password: string }>([
    [STUDENT_A.email, { id: STUDENT_A.id, email: STUDENT_A.email, password: STUDENT_A.password }],
    [STUDENT_B.email, { id: STUDENT_B.id, email: STUDENT_B.email, password: STUDENT_B.password }],
  ]);

  async function runAsCurrentRole<T>(
    fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>,
  ): Promise<T> {
    const role = activeSession ? 'authenticated' : 'anon';
    const uid = activeSession?.user.id ?? '';
    return db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role};`);
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [uid]);
      await tx.query(`SELECT set_config('request.jwt.claim.role', $1, true);`, [role]);
      return fn(tx);
    });
  }

  function assertSafeIdent(ident: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) {
      throw new Error(`Unsafe SQL identifier: ${ident}`);
    }
    return ident;
  }

  function buildWhere(filters: readonly FilterClause[], startParamIndex: number) {
    if (filters.length === 0) {
      return { sql: '', params: [] as unknown[] };
    }
    const parts: string[] = [];
    const params: unknown[] = [];
    let idx = startParamIndex;

    for (const f of filters) {
      const col = assertSafeIdent(f.column);
      if (f.kind === 'is_null') {
        parts.push(`${col} IS NULL`);
      } else if (f.kind === 'eq') {
        parts.push(`${col} = $${idx++}`);
        params.push(f.value);
      } else if (f.kind === 'neq') {
        parts.push(`${col} <> $${idx++}`);
        params.push(f.value);
      } else if (f.kind === 'gte') {
        parts.push(`${col} >= $${idx++}`);
        params.push(f.value);
      } else if (f.kind === 'lte') {
        parts.push(`${col} <= $${idx++}`);
        params.push(f.value);
      } else if (f.kind === 'in') {
        const arr = Array.isArray(f.value) ? f.value : [];
        if (arr.length === 0) {
          parts.push('FALSE');
        } else {
          const placeholders = arr.map(() => `$${idx++}`).join(', ');
          parts.push(`${col} IN (${placeholders})`);
          params.push(...arr);
        }
      }
    }

    return { sql: ` WHERE ${parts.join(' AND ')}`, params };
  }

  function createQueryBuilder(table: string) {
    const safeTable = assertSafeIdent(table);
    let mode: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let selectCols = '*';
    let payloadData: Record<string, unknown> | null = null;
    let conflictTarget: string | null = null;
    const filters: FilterClause[] = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let wantSingle: 'none' | 'maybe' | 'single' = 'none';

    const execute = async (): Promise<{ data: unknown; error: unknown }> => {
      try {
        return await runAsCurrentRole(async (tx) => {
          if (mode === 'select') {
            const cols =
              selectCols.trim() === '*'
                ? '*'
                : selectCols
                    .split(',')
                    .map((c) => assertSafeIdent(c.trim()))
                    .join(', ');
            const where = buildWhere(filters, 1);
            let sql = `SELECT ${cols} FROM public.${safeTable}${where.sql}`;
            if (orderCol) {
              sql += ` ORDER BY ${assertSafeIdent(orderCol)} ${orderAsc ? 'ASC' : 'DESC'}`;
            }
            if (rangeFrom !== null && rangeTo !== null) {
              const limit = Math.max(0, rangeTo - rangeFrom + 1);
              sql += ` LIMIT ${limit} OFFSET ${Math.max(0, rangeFrom)}`;
            }
            const res = await tx.query<Record<string, unknown>>(sql, where.params);
            const rows = res.rows.map(normalizeRowDates);
            if (wantSingle === 'maybe') {
              return { data: rows[0] ?? null, error: null };
            }
            if (wantSingle === 'single') {
              if (rows.length !== 1) {
                return { data: null, error: { code: 'PGRST116', message: 'Row count != 1' } };
              }
              return { data: rows[0], error: null };
            }
            return { data: rows, error: null };
          }

          if (mode === 'insert' && payloadData) {
            const keys = Object.keys(payloadData).map(assertSafeIdent);
            const vals = keys.map((k) => {
              const v = payloadData![k];
              return JSON_COLUMNS.has(k) && v !== null && typeof v === 'object'
                ? JSON.stringify(v)
                : v;
            });
            const placeholders = keys.map((k, i) =>
              JSON_COLUMNS.has(k) ? `$${i + 1}::jsonb` : `$${i + 1}`,
            );
            const sql = `INSERT INTO public.${safeTable} (${keys.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
            const res = await tx.query<Record<string, unknown>>(sql, vals);
            const rows = res.rows.map(normalizeRowDates);
            return {
              data: wantSingle === 'none' ? rows : (rows[0] ?? null),
              error: null,
            };
          }

          if (mode === 'upsert' && payloadData) {
            const keys = Object.keys(payloadData).map(assertSafeIdent);
            const vals = keys.map((k) => {
              const v = payloadData![k];
              return JSON_COLUMNS.has(k) && v !== null && typeof v === 'object'
                ? JSON.stringify(v)
                : v;
            });
            const placeholders = keys.map((k, i) =>
              JSON_COLUMNS.has(k) ? `$${i + 1}::jsonb` : `$${i + 1}`,
            );
            const conflictCols = (conflictTarget ?? 'id')
              .split(',')
              .map((c) => assertSafeIdent(c.trim()))
              .join(', ');
            const updates = keys.map((k) => `${k} = EXCLUDED.${k}`).join(', ');
            const sql = `INSERT INTO public.${safeTable} (${keys.join(', ')}) VALUES (${placeholders.join(', ')}) ON CONFLICT (${conflictCols}) DO UPDATE SET ${updates} RETURNING *`;
            const res = await tx.query<Record<string, unknown>>(sql, vals);
            const rows = res.rows.map(normalizeRowDates);
            return {
              data: wantSingle === 'none' ? rows : (rows[0] ?? null),
              error: null,
            };
          }

          if (mode === 'update' && payloadData) {
            const keys = Object.keys(payloadData).map(assertSafeIdent);
            const vals: unknown[] = [];
            const setClauses = keys.map((k, i) => {
              const v = payloadData![k];
              const serialized =
                JSON_COLUMNS.has(k) && v !== null && typeof v === 'object'
                  ? JSON.stringify(v)
                  : v;
              vals.push(serialized);
              return JSON_COLUMNS.has(k) ? `${k} = $${i + 1}::jsonb` : `${k} = $${i + 1}`;
            });
            const where = buildWhere(filters, keys.length + 1);
            const sql = `UPDATE public.${safeTable} SET ${setClauses.join(', ')}${where.sql} RETURNING *`;
            const res = await tx.query<Record<string, unknown>>(sql, [...vals, ...where.params]);
            const rows = res.rows.map(normalizeRowDates);
            if (wantSingle === 'maybe') {
              return { data: rows[0] ?? null, error: null };
            }
            return { data: rows, error: null };
          }

          return { data: null, error: { code: 'UNKNOWN', message: 'Unsupported builder mode' } };
        });
      } catch (caught) {
        const pgErr = caught as { code?: string; message?: string };
        return {
          data: null,
          error: {
            code: pgErr.code ?? 'UNKNOWN',
            message: pgErr.message ?? String(caught),
          },
        };
      }
    };

    const builder = {
      select(cols = '*') {
        selectCols = cols;
        return builder;
      },
      insert(row: Record<string, unknown>) {
        mode = 'insert';
        payloadData = row;
        return builder;
      },
      update(patch: Record<string, unknown>) {
        mode = 'update';
        payloadData = patch;
        return builder;
      },
      upsert(row: Record<string, unknown>, opts?: { onConflict?: string }) {
        mode = 'upsert';
        payloadData = row;
        conflictTarget = opts?.onConflict ?? null;
        return builder;
      },
      eq(column: string, value: unknown) {
        filters.push({ kind: 'eq', column, value });
        return builder;
      },
      neq(column: string, value: unknown) {
        filters.push({ kind: 'neq', column, value });
        return builder;
      },
      in(column: string, value: readonly unknown[]) {
        filters.push({ kind: 'in', column, value });
        return builder;
      },
      is(column: string, value: null) {
        if (value === null) {
          filters.push({ kind: 'is_null', column, value: null });
        }
        return builder;
      },
      gte(column: string, value: unknown) {
        filters.push({ kind: 'gte', column, value });
        return builder;
      },
      lte(column: string, value: unknown) {
        filters.push({ kind: 'lte', column, value });
        return builder;
      },
      order(column: string, opts?: { ascending?: boolean }) {
        orderCol = column;
        orderAsc = opts?.ascending ?? true;
        return builder;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return builder;
      },
      maybeSingle() {
        wantSingle = 'maybe';
        return execute();
      },
      single() {
        wantSingle = 'single';
        return execute();
      },
      then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
        onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  const client = {
    auth: {
      async getSession() {
        return { data: { session: activeSession }, error: null };
      },
      async signInWithPassword(input: { email: string; password: string }) {
        const user = credentials.get(input.email.trim().toLowerCase());
        if (!user || user.password !== input.password) {
          return {
            data: { session: null, user: null },
            error: { status: 400, message: 'Invalid login credentials' },
          };
        }
        activeSession = {
          user: {
            id: user.id,
            email: user.email,
            email_confirmed_at: '2026-01-01T00:00:00Z',
          },
          access_token: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${user.id}.sig`,
          refresh_token: `refresh_${user.id}_secret`,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        };
        for (const listener of authListeners) {
          listener('SIGNED_IN', activeSession);
        }
        return { data: { session: activeSession, user: activeSession.user }, error: null };
      },
      async signOut() {
        activeSession = null;
        for (const listener of authListeners) {
          listener('SIGNED_OUT', null);
        }
        return { error: null };
      },
      onAuthStateChange(cb: (event: string, session: typeof activeSession) => void) {
        authListeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners.delete(cb);
              },
            },
          },
        };
      },
    },
    from(table: string) {
      return createQueryBuilder(table);
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      const fault = rpcFaults.get(fnName);
      if (fault?.type === 'network_before_exec') {
        rpcFaults.delete(fnName);
        return { data: null, error: { message: 'TypeError: Network request failed' } };
      }

      const sig = RPC_SIGNATURES[fnName];
      if (!sig) {
        return { data: null, error: { code: 'P0002', message: `Unknown RPC ${fnName}` } };
      }

      const params: unknown[] = [];
      const placeholders = sig.params.map((pName, idx) => {
        const raw = args[pName] ?? null;
        if (pName === 'p_answers' || pName === 'p_last_position_json') {
          params.push(raw === null ? null : JSON.stringify(raw));
          return `$${idx + 1}::jsonb`;
        }
        params.push(raw);
        return `$${idx + 1}`;
      });

      const sql = sig.returnsRow
        ? `SELECT row_to_json(r) AS result FROM public.${assertSafeIdent(fnName)}(${placeholders.join(', ')}) AS r`
        : `SELECT public.${assertSafeIdent(fnName)}(${placeholders.join(', ')}) AS result`;

      try {
        const result = await runAsCurrentRole(async (tx) => {
          const res = await tx.query<{ result: unknown }>(sql, params);
          return res.rows[0]?.result ?? null;
        });

        if (fault?.type === 'lost_response_after_commit') {
          rpcFaults.delete(fnName);
          return {
            data: null,
            error: { status: 504, message: 'Gateway Timeout after server commit' },
          };
        }

        return { data: result, error: null };
      } catch (caught) {
        const pgErr = caught as { code?: string; message?: string };
        return {
          data: null,
          error: {
            code: pgErr.code ?? 'UNKNOWN',
            message: pgErr.message ?? String(caught),
          },
        };
      }
    },
  };

  return {
    supabase: client as unknown as SupabaseClient<Database>,
    injectNextRpcFault(fnName: string, fault: RpcFaultMode) {
      rpcFaults.set(fnName, fault);
    },
  };
}

function buildAllCorrectAnswers(quiz: QuizDetailDto): CanonicalQuizSubmission['answers'] {
  const answers: Record<string, CanonicalQuizSubmission['answers'][string]> = {};
  for (const q of quiz.questions) {
    switch (q.type) {
      case 'single': {
        const opt = q.options.find((o) => o.label === 'Token');
        answers[q.id] = { type: 'single', selectedOptionId: opt!.id };
        break;
      }
      case 'multiple': {
        const ids = q.options
          .filter((o) => o.label === 'Sınıflandırma' || o.label === 'Regresyon')
          .map((o) => o.id);
        answers[q.id] = { type: 'multiple', selectedOptionIds: ids };
        break;
      }
      case 'boolean': {
        const opt = q.options.find((o) => o.label === 'Doğru');
        answers[q.id] = { type: 'boolean', selectedOptionId: opt!.id };
        break;
      }
      case 'fill': {
        // Turkish Unicode capitalization test: İSTANBUL -> istanbul
        answers[q.id] = { type: 'fill', text: '  İSTANBUL  ' };
        break;
      }
      case 'ordering': {
        const byPos = [...q.items]
          .sort((a, b) => a.position - b.position)
          .map((o) => o.id);
        answers[q.id] = { type: 'ordering', orderedOptionIds: byPos };
        break;
      }
      case 'matching': {
        const pairs: Record<string, string> = {};
        for (const prompt of q.prompts) {
          if (prompt.label === 'Embedding') pairs[prompt.id] = 'Sayısal dizi temsili';
          if (prompt.label === 'Token') pairs[prompt.id] = 'Metin alt birimi';
          if (prompt.label === 'Context Window') pairs[prompt.id] = 'Bağlam penceresi';
        }
        answers[q.id] = { type: 'matching', pairs };
        break;
      }
      case 'image': {
        answers[q.id] = {
          type: 'image',
          selection: { kind: 'region', regionId: 'reg-hidden' },
        };
        break;
      }
    }
  }
  return answers;
}

describe('B4 — Domain Integration, Hardening & End-to-End Student Journey (PGlite + NodeSqlite)', () => {
  const tempDirs: string[] = [];
  const activeServices: { dispose(): Promise<void> }[] = [];
  let pg!: PGlite;

  beforeEach(async () => {
    pg = await bootPgliteWithMigrations();
  });

  afterEach(async () => {
    while (activeServices.length > 0) {
      const svc = activeServices.pop();
      if (svc) {
        await svc.dispose();
      }
    }
    if (pg) {
      await pg.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function trackServices<T extends { dispose(): Promise<void> }>(svc: T): T {
    activeServices.push(svc);
    return svc;
  }

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-b4-'));
    tempDirs.push(dir);
    return dir;
  }

  test('1. Security Hardening: assertNoDevSeedInProduction & redactTelemetry mask all PII, tokens, secrets, and quiz answers', async () => {
    // Prod seed guard
    expect(() => assertNoDevSeedInProduction({ NODE_ENV: 'production' })).toThrow(AppError);
    expect(() =>
      assertNoDevSeedInProduction({ NODE_ENV: 'development', EXPO_PUBLIC_APP_ENV: 'production' }),
    ).toThrow(AppError);
    expect(() => assertNoDevSeedInProduction({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertNoDevSeedInProduction({ NODE_ENV: 'test' })).not.toThrow();

    const dbDir = makeTempDir();
    const { supabase } = createPgliteSupabaseClient(pg);
    expect(() =>
      createAppServices({
        client: supabase,
        dbBaseDir: dbDir,
        openSqliteDriver: NodeSqliteDriver.open,
        env: { NODE_ENV: 'production' },
        devSeed: { courses: [] },
      }),
    ).toThrow(AppError);

    // Telemetry PII / secret / quiz answer redaction
    const logs: StructuredLogEntry[] = [];
    const logger = createStructuredLogger((entry) => logs.push(entry));
    const fakeJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMTExIn0.signature123456';

    logger.error(
      'quiz.submit.failed',
      new AppError({
        code: 'UNKNOWN',
        messageKey: 'quiz.unknownOutcome',
        safeMessage: 'Sınav gönderim sonucu belirsiz.',
        correlationId: 'cor_test_1',
        causeCode: 'REQUEST_TIMEOUT',
      }),
      {
        email: STUDENT_A.email,
        password: STUDENT_A.password,
        access_token: 'tok_access_secret',
        refresh_token: 'tok_refresh_secret',
        service_role: 'sb_secret_live_key_12345',
        authorization: `Bearer ${fakeJwt}`,
        callbackUrl: 'beunacademy://auth/callback?code=pkce_secret_code_99&state=xyz',
        p_answers: {
          'q-single': { type: 'single', selectedOptionId: 'ao-single-1' },
          'q-fill': { type: 'fill', text: 'gizli öğrenci cevabı' },
        },
        note: `Contact ${STUDENT_A.email} with ${fakeJwt}`,
      },
    );

    expect(logs).toHaveLength(1);
    const serialized = JSON.stringify(logs[0]);
    expect(serialized).not.toContain(STUDENT_A.email);
    expect(serialized).not.toContain(STUDENT_A.password);
    expect(serialized).not.toContain('tok_access_secret');
    expect(serialized).not.toContain('tok_refresh_secret');
    expect(serialized).not.toContain('sb_secret_live_key_12345');
    expect(serialized).not.toContain(fakeJwt);
    expect(serialized).not.toContain('pkce_secret_code_99');
    expect(serialized).not.toContain('ao-single-1');
    expect(serialized).not.toContain('gizli öğrenci cevabı');
    expect(serialized).toContain('cor_test_1');
    expect(serialized).toContain('UNKNOWN');

    const redactedDirect = redactTelemetry({
      email: 'a@beun.edu.tr',
      is_correct: true,
      match_key: 'reg-hidden',
    });
    expect(redactedDirect.email).toBe('[REDACTED]');
    expect(redactedDirect.is_correct).toBe('[REDACTED]');
    expect(redactedDirect.match_key).toBe('[REDACTED]');
  });

  test('2. Request Lifecycle: timeout yields UNKNOWN without key rotation, and account transition aborts in-flight requests', async () => {
    const { supabase } = createPgliteSupabaseClient(pg);
    const services = createAppServices({
      client: supabase,
      env: { NODE_ENV: 'test' },
    });

    await services.transitionAccount(STUDENT_A.id);

    const timeoutRes = await withRequestLifecycle(
      {
        accountScope: services.accountScope,
        timeoutMs: 25,
        correlationId: 'cor_timeout_1',
      },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return { ok: true as const, data: 'late' };
      },
    );

    expect(timeoutRes.ok).toBe(false);
    if (!timeoutRes.ok) {
      expect(timeoutRes.error.code).toBe('UNKNOWN');
      expect(timeoutRes.error.causeCode).toBe('REQUEST_TIMEOUT');
      const retry = classifyErrorRetry(timeoutRes.error);
      expect(retry.retryable).toBe(true);
      expect(retry.rotateIdempotencyKey).toBe(false);
    }

    const abortPromise = withRequestLifecycle(
      {
        accountScope: services.accountScope,
        timeoutMs: 5000,
      },
      async ({ signal }) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (signal.aborted) {
          return {
            ok: false as const,
            error: new AppError({
              code: 'NETWORK',
              messageKey: 'error.aborted',
              safeMessage: 'İptal edildi',
              retryable: false,
              causeCode: 'ABORT_ERR',
            }),
          };
        }
        return { ok: true as const, data: 'done' };
      },
    );

    await services.transitionAccount(STUDENT_B.id);
    const abortRes = await abortPromise;
    expect(abortRes.ok).toBe(false);
    if (!abortRes.ok) {
      expect(abortRes.error.causeCode).toBe('ABORT_ERR');
    }

    await services.dispose();
  });

  test('2a. account changes invalidate scope before cleanup awaits and latest target retains the true outgoing account', async () => {
    const { supabase } = createPgliteSupabaseClient(pg);
    const openedDbPaths: string[] = [];
    const services = trackServices(createAppServices({
      client: supabase,
      dbBaseDir: makeTempDir(),
      openSqliteDriver: async (filePath) => {
        openedDbPaths.push(filePath);
        return NodeSqliteDriver.open(filePath);
      },
      env: { NODE_ENV: 'test' },
    }));
    await services.transitionAccount(STUDENT_A.id);
    const epochA = services.accountScope.getEpoch();

    let releaseFirstPause!: () => void;
    let markFirstPauseStarted!: () => void;
    const firstPauseStarted = new Promise<void>((resolve) => { markFirstPauseStarted = resolve; });
    const firstPauseGate = new Promise<void>((resolve) => { releaseFirstPause = resolve; });
    const pauseSpy = jest.spyOn(services.downloadManager, 'pauseAllForAccount').mockImplementation(async () => {
      if (pauseSpy.mock.calls.length === 1) {
        markFirstPauseStarted();
        await firstPauseGate;
      }
    });
    const clearSpy = jest.spyOn(services.cacheEngine, 'clearUserScope').mockResolvedValue(0);

    const transitionB = services.transitionAccount(STUDENT_B.id);
    await firstPauseStarted;
    const epochB = services.accountScope.getEpoch();
    expect(services.accountScope.getAccountId()).toBe(STUDENT_B.id);
    expect(epochB).toBeGreaterThan(epochA);

    const accountC = '33333333-3333-4333-8333-333333333333' as typeof STUDENT_B.id;
    const transitionC = services.transitionAccount(accountC);
    const epochC = services.accountScope.getEpoch();
    expect(services.accountScope.getAccountId()).toBe(accountC);
    expect(epochC).toBeGreaterThan(epochB);

    const bridgeDuringTransition = await services.getLessonCompletionIntent(accountC, 'lesson-in-flight');
    expect(bridgeDuringTransition.ok).toBe(false);
    expect(services.dbManager?.getActiveAccountId()).toBe(STUDENT_A.id);
    expect(openedDbPaths.some((filePath) => filePath.includes('33333333'))).toBe(false);

    releaseFirstPause();
    await Promise.all([transitionB, transitionC]);
    expect(services.accountScope.getAccountId()).toBe(accountC);
    expect(services.dbManager?.getActiveAccountId()).toBe(accountC);
    expect(openedDbPaths.some((filePath) => filePath.includes('22222222'))).toBe(false);
    expect(openedDbPaths.some((filePath) => filePath.includes('33333333'))).toBe(true);
    expect(pauseSpy.mock.calls.map(([accountId]) => accountId)).toEqual([STUDENT_A.id, STUDENT_A.id]);
    expect(clearSpy.mock.calls).toEqual([[`user:${STUDENT_A.id}`]]);

    const sameAccountEpoch = services.accountScope.getEpoch();
    await services.transitionAccount(accountC);
    expect(services.accountScope.getEpoch()).toBe(sameAccountEpoch);
  });

  test('2b. failed account transition stays bridge-closed and same-account retry restores the runtime', async () => {
    const { supabase } = createPgliteSupabaseClient(pg);
    let targetOpenAttempts = 0;
    const services = trackServices(createAppServices({
      client: supabase,
      dbBaseDir: makeTempDir(),
      openSqliteDriver: async (filePath) => {
        if (filePath.includes(STUDENT_B.id)) {
          targetOpenAttempts += 1;
          if (targetOpenAttempts === 1) throw new Error('transient account database open failure');
        }
        return NodeSqliteDriver.open(filePath);
      },
      env: { NODE_ENV: 'test' },
    }));

    await services.transitionAccount(STUDENT_A.id);
    await expect(services.transitionAccount(STUDENT_B.id)).rejects.toThrow(
      'transient account database open failure',
    );
    expect(services.accountScope.getAccountId()).toBe(STUDENT_B.id);
    expect(services.dbManager?.getActiveAccountId()).toBeNull();
    expect((await services.getLessonCompletionIntent(STUDENT_B.id, 'lesson-retry')).ok).toBe(false);

    await expect(services.transitionAccount(STUDENT_B.id)).resolves.toBeUndefined();
    expect(targetOpenAttempts).toBe(2);
    expect(services.dbManager?.getActiveAccountId()).toBe(STUDENT_B.id);
    expect((await services.getLessonCompletionIntent(STUDENT_B.id, 'lesson-retry')).ok).toBe(true);
  });

  test('3. Full End-to-End Student Journey (Auth -> Turkish Search -> Course -> Enroll -> Lesson/Video -> Offline Quiz Draft + Restart -> Lost-Response Replay -> Receipt/XP -> Lesson Complete -> Progress -> Bookmark -> Calendar DST/Merge -> Logout & Cross-Account Isolation)', async () => {
    const dbDir = makeTempDir();
    const logs: StructuredLogEntry[] = [];
    const { supabase } = createPgliteSupabaseClient(pg);

    const services = trackServices(
      createAppServices({
        client: supabase,
        dbBaseDir: dbDir,
        openSqliteDriver: NodeSqliteDriver.open,
        env: { NODE_ENV: 'test' },
        pushEnabled: true,
        onTelemetry: (entry) => logs.push(entry),
      }),
    );

    // 1) Student A Sign In & Push Token Registration
    const signInARes = await services.signInWithPassword({
      email: STUDENT_A.email,
      password: STUDENT_A.password,
    });
    expect(signInARes.ok).toBe(true);
    if (!signInARes.ok) throw signInARes.error;
    expect(signInARes.data.user.id).toBe(STUDENT_A.id);
    expect(services.accountScope.getAccountId()).toBe(STUDENT_A.id);
    expect(services.dbManager?.getActiveAccountId()).toBe(STUDENT_A.id);

    const pushRegRes = await services.registerPushToken({
      token: 'expo-push-token-student-a',
      platform: 'android',
    });
    expect(pushRegRes.ok).toBe(true);

    // 2) Turkish Catalog Search (unpublished course-draft-301 must stay hidden)
    const searchRes = await services.catalog.listCourses({ query: 'yapay zeka' });
    expect(searchRes.ok).toBe(true);
    if (!searchRes.ok) throw searchRes.error;
    expect(searchRes.data.items.some((c) => c.id === 'course-ai-101')).toBe(true);
    expect(searchRes.data.items.some((c) => c.id === 'course-draft-301')).toBe(false);

    // 3) Course Detail + Idempotent Enrollment (2 retries with same operationId -> 1 DB row)
    const courseRes = await services.catalog.getCourse('yapay-zeka-temelleri');
    expect(courseRes.ok).toBe(true);
    if (!courseRes.ok) throw courseRes.error;
    expect(courseRes.data.enrollment).toBeNull();

    const enrollOpId = 'op-enroll-a-1';
    const enroll1 = await services.learning.enroll({
      courseId: 'course-ai-101',
      operationId: enrollOpId,
    });
    const enroll2 = await services.learning.enroll({
      courseId: 'course-ai-101',
      operationId: enrollOpId,
    });
    expect(enroll1.ok).toBe(true);
    expect(enroll2.ok).toBe(true);

    const enrollRows = await pg.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.enrollments WHERE profile_id = $1 AND course_id = $2`,
      [STUDENT_A.id, 'course-ai-101'],
    );
    expect(enrollRows.rows[0]?.cnt).toBe('1');

    // 4) Lesson Start (mark_lesson_started_v2) & immediate Video Checkpoint (MUST NOT mark lesson completed)
    const startRes = await services.learning.markLessonStarted({
      lessonId: 'lesson-ai-intro',
      operationId: 'op-start-intro-1',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) throw startRes.error;
    expect(startRes.data.revision).toBe(1);
    expect(startRes.data.status).toBe('in_progress');

    // Replay same operationId -> returns same revision (idempotent, no spurious bump)
    const startReplay = await services.learning.markLessonStarted({
      lessonId: 'lesson-ai-intro',
      operationId: 'op-start-intro-1',
    });
    expect(startReplay.ok).toBe(true);
    if (startReplay.ok) {
      expect(startReplay.data.revision).toBe(1);
    }

    // Same operationId + different lessonId -> CONFLICT
    const startConflict = await services.learning.markLessonStarted({
      lessonId: 'lesson-ai-quiz',
      operationId: 'op-start-intro-1',
    });
    expect(startConflict.ok).toBe(false);
    if (!startConflict.ok) {
      expect(startConflict.error.code).toBe('CONFLICT');
    }

    // Use revision returned directly by markLessonStarted (without waiting for getLesson refresh!)
    const baseRevision = startRes.data.revision;

    const vidRev1 = await services.learning.saveVideoPosition({
      lessonId: 'lesson-ai-intro',
      positionSeconds: 42,
      revision: baseRevision + 1,
    });
    expect(vidRev1.ok).toBe(true);
    if (vidRev1.ok) {
      expect(vidRev1.data.positionSeconds).toBe(42);
      expect(vidRev1.data.revision).toBe(2);
    }

    // Stale revision 2 after revision 3 must not regress position 90 -> 15
    const vidRev2 = await services.learning.saveVideoPosition({
      lessonId: 'lesson-ai-intro',
      positionSeconds: 90,
      revision: baseRevision + 2,
    });
    expect(vidRev2.ok).toBe(true);
    const vidStale = await services.learning.saveVideoPosition({
      lessonId: 'lesson-ai-intro',
      positionSeconds: 15,
      revision: baseRevision + 1,
    });
    expect(vidStale.ok).toBe(true);
    if (vidStale.ok) {
      expect(vidStale.data.positionSeconds).toBe(90);
    }

    const lpBeforeComplete = await pg.query<{ status: string }>(
      `SELECT status FROM public.lesson_progress WHERE profile_id = $1 AND lesson_id = $2`,
      [STUDENT_A.id, 'lesson-ai-intro'],
    );
    expect(lpBeforeComplete.rows[0]?.status).toBe('in_progress');

    // Complete first view-based lesson
    const completeIntro = await services.learning.completeLesson({
      lessonId: 'lesson-ai-intro',
      operationId: 'op-complete-intro-1',
    });
    expect(completeIntro.ok).toBe(true);
    if (completeIntro.ok) {
      expect(completeIntro.data.xpAwarded).toBe(15);
      expect(completeIntro.data.courseProgress.percent).toBe(50);
    }

    // quiz_pass lesson cannot be completed directly before passing quiz
    const prematureQuizLesson = await services.learning.completeLesson({
      lessonId: 'lesson-ai-quiz',
      operationId: 'op-premature-quiz-lesson',
    });
    expect(prematureQuizLesson.ok).toBe(false);
    if (!prematureQuizLesson.ok) {
      expect(prematureQuizLesson.error.code).toBe('FORBIDDEN');
    }

    // 5) Load 7-type Quiz (verify zero answer keys AND zero pre-submit explanations exposed) & Save Durable Offline Draft in SQLite
    const quizRes = await services.assessment.getQuiz('quiz-ai-basics');
    expect(quizRes.ok).toBe(true);
    if (!quizRes.ok) throw quizRes.error;
    const quizDetail = quizRes.data;
    expect(quizDetail.questions).toHaveLength(7);
    const serializedQuiz = JSON.stringify(quizDetail);
    expect(serializedQuiz).not.toContain('is_correct');
    expect(serializedQuiz).not.toContain('ao-fill-1');
    expect(serializedQuiz).not.toContain('Sayısal dizi temsili"is_correct');
    expect(serializedQuiz).not.toContain('Metinler token birimlerine ayrılır.');
    expect(serializedQuiz).not.toContain('explanation');

    const allAnswers = buildAllCorrectAnswers(quizDetail);
    let snap = createAttemptSnapshot({
      accountId: STUDENT_A.id,
      quiz: quizDetail,
      clientAttemptId: 'attempt-e2e-a-1',
    });
    for (const [qId, ans] of Object.entries(allAnswers)) {
      const next = setAttemptAnswer(snap, quizDetail, qId, ans);
      expect(next.ok).toBe(true);
      if (next.ok) snap = next.data;
    }
    expect(snap.state).toBe('READY');

    const saveDraftRes = await services.assessment.saveDraft(snapshotToDraft(snap));
    expect(saveDraftRes.ok).toBe(true);

    // Simulate App Restart (dispose services & reopen fresh AppServices on same disk dbDir!)
    await services.dispose();

    const { supabase: supabaseRestart, injectNextRpcFault: injectFaultRestart } =
      createPgliteSupabaseClient(pg);
    const servicesAfterRestart = trackServices(
      createAppServices({
        client: supabaseRestart,
        dbBaseDir: dbDir,
        openSqliteDriver: NodeSqliteDriver.open,
        env: { NODE_ENV: 'test' },
        pushEnabled: true,
        onTelemetry: (entry) => logs.push(entry),
      }),
    );

    const signInRestart = await servicesAfterRestart.signInWithPassword({
      email: STUDENT_A.email,
      password: STUDENT_A.password,
    });
    expect(signInRestart.ok).toBe(true);

    // Draft MUST survive restart from disk SQLite!
    const restoredDraftRes = await servicesAfterRestart.assessment.loadDraft('quiz-ai-basics', 1);
    expect(restoredDraftRes.ok).toBe(true);
    if (!restoredDraftRes.ok) throw restoredDraftRes.error;
    expect(restoredDraftRes.data).not.toBeNull();
    expect(restoredDraftRes.data!.clientAttemptId).toBe('attempt-e2e-a-1');
    expect(Object.keys(restoredDraftRes.data!.answers)).toHaveLength(7);

    // 6) Lock immutable submission & simulate Lost-Response after Postgres commit!
    const restoredSnap = createAttemptSnapshot({
      accountId: STUDENT_A.id,
      quiz: quizDetail,
      draft: restoredDraftRes.data,
    });
    const lockRes = lockAttemptForSubmit(restoredSnap, quizDetail);
    expect(lockRes.ok).toBe(true);
    if (!lockRes.ok) throw lockRes.error;
    const lockedSubmission = lockRes.data.submission;

    // Server commits quiz_attempts + quiz_receipts + award_xp, then response drops (HTTP 504)
    injectFaultRestart('submit_quiz_verified', { type: 'lost_response_after_commit' });
    const lostSubmitRes = await servicesAfterRestart.assessment.submitQuiz(lockedSubmission);
    expect(lostSubmitRes.ok).toBe(false);
    if (!lostSubmitRes.ok) {
      expect(lostSubmitRes.error.code).toBe('UNKNOWN');
    }

    // Must be queued in Student A's SQLite outbox with the EXACT same clientAttemptId & requestHash
    const outboxSnap = await servicesAfterRestart.getSyncCoordinator()!.getStatusSnapshot();
    expect(outboxSnap.pendingCount).toBe(1);

    // Altered payload with same clientAttemptId MUST be rejected with CONFLICT (23505)
    const alteredAnswers: CanonicalQuizSubmission['answers'] = {
      ...lockedSubmission.answers,
      'q-fill': { type: 'fill', text: 'ankara' },
    };
    const alteredSubmission: CanonicalQuizSubmission = {
      ...lockedSubmission,
      answers: alteredAnswers,
      requestHash: computeQuizRequestHash({
        quizId: lockedSubmission.quizId,
        quizVersion: lockedSubmission.quizVersion,
        answers: alteredAnswers,
      }),
    };
    const conflictRes = await servicesAfterRestart.assessment.submitQuiz(alteredSubmission);
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.error.code).toBe('CONFLICT');
    }

    // Lost-response replay via readReceipt + SyncCoordinator.syncOnce()
    const receiptRes = await servicesAfterRestart.assessment.readReceipt('attempt-e2e-a-1');
    expect(receiptRes.ok).toBe(true);
    if (!receiptRes.ok) throw receiptRes.error;
    expect(receiptRes.data).not.toBeNull();
    expect(receiptRes.data!.passed).toBe(true);
    expect(receiptRes.data!.score).toBe(90);
    expect(receiptRes.data!.maxScore).toBe(90);
    expect(receiptRes.data!.xpAwarded).toBe(50);
    expect(receiptRes.data!.lessonCompleted).toBe(true);
    // Explanations are revealed ONLY post-verification in receipt outcomes
    expect(receiptRes.data!.outcomes.find((o) => o.questionId === 'q-single')?.explanation).toBe(
      'Metinler token birimlerine ayrılır.',
    );

    // 0008 fix: ach-quiz-master unlocks immediately in the same submit_quiz_verified transaction!
    const quizAchRows = await pg.query<{ achievement_id: string }>(
      `SELECT achievement_id FROM public.user_achievements WHERE profile_id = $1`,
      [STUDENT_A.id],
    );
    expect(quizAchRows.rows.map((r) => r.achievement_id)).toContain('ach-quiz-master');

    const syncSummary = await servicesAfterRestart.syncNow();
    expect(syncSummary).not.toBeNull();
    expect(syncSummary!.verifiedCount).toBe(1);

    const minutesOutbox = servicesAfterRestart.getActiveOutbox()!;
    await minutesOutbox.enqueue({ operationId: 'study-pending', accountId: STUDENT_A.id,
      entityId: STUDENT_A.id, kind: 'study_minutes', payload: { minutes: 5 }, payloadHash: 'test-hash', revision: 1 });
    const minutesSummary = await servicesAfterRestart.syncNow();
    expect(minutesSummary?.verifiedCount).toBe(0);
    expect(minutesSummary?.retryableCount).toBe(1);

    const localReceipt = await servicesAfterRestart
      .getActiveLocalStore()!
      .getVerifiedReceipt('attempt-e2e-a-1');
    expect(localReceipt?.xpAwarded).toBe(50);

    // Authoritative XP check: lesson-ai-intro (15) + daily mission (20) + first-lesson achievement (25)
    // + quiz-ai-basics (50) + lesson-ai-quiz (30) + course completion bonus (50) + ach-quiz-master (40) = 230 XP, 0 duplicates
    const xpRows = await pg.query<{ event_key: string; amount: number }>(
      `SELECT event_key, amount FROM public.xp_transactions WHERE profile_id = $1 ORDER BY created_at ASC`,
      [STUDENT_A.id],
    );
    const eventKeys = xpRows.rows.map((r) => r.event_key);
    expect(new Set(eventKeys).size).toBe(eventKeys.length);
    expect(eventKeys).toContain('lesson:lesson-ai-intro:done');
    expect(eventKeys).toContain('quiz:quiz-ai-basics:passed:v1');
    expect(eventKeys).toContain('lesson:lesson-ai-quiz:done');
    expect(eventKeys).toContain('course:course-ai-101:done');
    expect(eventKeys).toContain('achievement:ach-quiz-master');
    const totalXp = xpRows.rows.reduce((sum, r) => sum + r.amount, 0);
    expect(totalXp).toBe(230);

    // 7) Progress Summary + Course Detail 100%
    const progressRes = await servicesAfterRestart.personal.getProgressSummary();
    expect(progressRes.ok).toBe(true);
    if (!progressRes.ok) throw progressRes.error;
    expect(progressRes.data.level.totalXp).toBe(230);
    expect(progressRes.data.level.level).toBe(3);

    const completedCourseRes = await servicesAfterRestart.catalog.getCourse('course-ai-101');
    expect(completedCourseRes.ok).toBe(true);
    if (completedCourseRes.ok) {
      expect(completedCourseRes.data.progress?.percent).toBe(100);
    }

    // 8) Saved / Bookmarks (Desired-State idempotency)
    const bm1 = await servicesAfterRestart.personal.setBookmark({
      itemType: 'course',
      itemId: 'course-ai-101',
      desiredState: true,
      expectedRevision: 0,
      operationId: 'op-bm-a-1',
    });
    const bmReplay = await servicesAfterRestart.personal.setBookmark({
      itemType: 'course',
      itemId: 'course-ai-101',
      desiredState: true,
      expectedRevision: 0,
      operationId: 'op-bm-a-1',
    });
    expect(bm1.ok).toBe(true);
    expect(bmReplay.ok).toBe(true);
    const listBm = await servicesAfterRestart.personal.listBookmarks();
    expect(listBm.ok).toBe(true);
    if (listBm.ok) {
      expect(listBm.data).toHaveLength(1);
      expect(listBm.data[0]?.itemId).toBe('course-ai-101');
    }

    // 9) Calendar DST-aware Save + Partial Range Query
    const planRes = await servicesAfterRestart.personal.saveStudyPlan({
      title: 'Yapay Zeka Tekrarı',
      courseId: 'course-ai-101',
      startsAtUtc: '2026-03-29T01:30:00.000Z',
      durationMinutes: 45,
      timezone: 'Europe/Istanbul',
      status: 'planned',
      expectedRevision: 0,
      operationId: 'op-plan-a-1',
    });
    expect(planRes.ok).toBe(true);

    const plansInRange = await servicesAfterRestart.personal.listStudyPlans({
      fromUtc: '2026-03-29T00:00:00.000Z',
      toUtc: '2026-03-30T00:00:00.000Z',
    });
    expect(plansInRange.ok).toBe(true);
    if (plansInRange.ok) {
      expect(plansInRange.data).toHaveLength(1);
      expect(plansInRange.data[0]?.timezone).toBe('Europe/Istanbul');

      // Partial range merge MUST preserve out-of-range local plans
      const outOfRangePlan = {
        ...plansInRange.data[0]!,
        id: 'local-april-plan',
        startsAtUtc: '2026-04-10T10:00:00.000Z',
        title: 'Nisan Planı',
      };
      const merged = mergePartialStudyPlans(
        [plansInRange.data[0]!, outOfRangePlan],
        plansInRange.data,
        '2026-03-29T00:00:00.000Z',
        '2026-03-30T00:00:00.000Z',
      );
      expect(merged.map((p) => p.id)).toContain('local-april-plan');
    }

    // CatalogRepository.enroll idempotency & payload-conflict check via enroll_in_course_v2
    const catalogEnroll1 = await servicesAfterRestart.catalog.enroll({
      courseId: 'course-rn-201',
      operationId: 'op-cat-enroll-1',
    });
    const catalogEnroll2 = await servicesAfterRestart.catalog.enroll({
      courseId: 'course-rn-201',
      operationId: 'op-cat-enroll-1',
    });
    expect(catalogEnroll1.ok).toBe(true);
    expect(catalogEnroll2.ok).toBe(true);
    const rnEnrollRows = await pg.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.enrollments WHERE profile_id = $1 AND course_id = $2`,
      [STUDENT_A.id, 'course-rn-201'],
    );
    expect(rnEnrollRows.rows[0]?.cnt).toBe('1');

    const catalogEnrollConflict = await servicesAfterRestart.catalog.enroll({
      courseId: 'course-ai-101',
      operationId: 'op-cat-enroll-1',
    });
    expect(catalogEnrollConflict.ok).toBe(false);
    if (!catalogEnrollConflict.ok) {
      expect(catalogEnrollConflict.error.code).toBe('CONFLICT');
    }

    // 10) Save a private note for Student A (must stay isolated from Student B)
    const noteRes = await servicesAfterRestart.learning.saveNote({
      lessonId: 'lesson-ai-intro',
      body: 'Student A özel ders notu',
      expectedRevision: 0,
      operationId: 'op-note-a-1',
    });
    expect(noteRes.ok).toBe(true);

    // 11) Secure Logout & Switch to Student B -> Cross-Account Isolation Proof
    const signOutRes = await servicesAfterRestart.signOutAndCleanup({
      pushToken: 'expo-push-token-student-a',
    });
    expect(signOutRes.ok).toBe(true);
    expect(servicesAfterRestart.accountScope.getAccountId()).toBeNull();
    expect(servicesAfterRestart.dbManager?.getActiveAccountId()).toBeNull();

    // Push device token must be deactivated on logout
    const deviceRows = await pg.query<{ active: boolean }>(
      `SELECT active FROM public.user_devices WHERE profile_id = $1 AND push_token = $2`,
      [STUDENT_A.id, 'expo-push-token-student-a'],
    );
    expect(deviceRows.rows[0]?.active).toBe(false);

    // Sign in as Student B
    const signInBRes = await servicesAfterRestart.signInWithPassword({
      email: STUDENT_B.email,
      password: STUDENT_B.password,
    });
    expect(signInBRes.ok).toBe(true);
    expect(servicesAfterRestart.accountScope.getAccountId()).toBe(STUDENT_B.id);
    expect(servicesAfterRestart.dbManager?.getActiveAccountId()).toBe(STUDENT_B.id);

    // Student B CANNOT see Student A's SQLite draft, receipt, outbox, server notes, bookmarks, calendar, or receipt!
    const draftB = await servicesAfterRestart.assessment.loadDraft('quiz-ai-basics', 1);
    expect(draftB.ok).toBe(true);
    if (draftB.ok) expect(draftB.data).toBeNull();

    const receiptB = await servicesAfterRestart.assessment.readReceipt('attempt-e2e-a-1');
    expect(receiptB.ok).toBe(true);
    if (receiptB.ok) expect(receiptB.data).toBeNull();

    const notesB = await servicesAfterRestart.learning.listNotes('lesson-ai-intro');
    expect(notesB.ok).toBe(true);
    if (notesB.ok) expect(notesB.data).toHaveLength(0);

    const bookmarksB = await servicesAfterRestart.personal.listBookmarks();
    expect(bookmarksB.ok).toBe(true);
    if (bookmarksB.ok) expect(bookmarksB.data).toHaveLength(0);

    const plansB = await servicesAfterRestart.personal.listStudyPlans({
      fromUtc: '2026-03-01T00:00:00.000Z',
      toUtc: '2026-04-01T00:00:00.000Z',
    });
    expect(plansB.ok).toBe(true);
    if (plansB.ok) expect(plansB.data).toHaveLength(0);

    const localReceiptB = await servicesAfterRestart
      .getActiveLocalStore()!
      .getVerifiedReceipt('attempt-e2e-a-1');
    expect(localReceiptB).toBeNull();

    const outboxB = await servicesAfterRestart.getSyncCoordinator()!.getStatusSnapshot();
    expect(outboxB.pendingCount).toBe(0);
    expect(outboxB.inFlightCount).toBe(0);
    expect(outboxB.conflictCount).toBe(0);
    expect(outboxB.terminalErrorCount).toBe(0);
    const outboxRecordB = await servicesAfterRestart
      .getActiveOutbox()!
      .getRecord('attempt-e2e-a-1', STUDENT_B.id);
    expect(outboxRecordB).toBeNull();

    // Separate per-account SQLite files exist on disk
    expect(fs.existsSync(servicesAfterRestart.dbManager!.getPublicDbPath())).toBe(true);
    expect(fs.existsSync(servicesAfterRestart.dbManager!.getAccountDbPath(STUDENT_A.id))).toBe(true);
    expect(fs.existsSync(servicesAfterRestart.dbManager!.getAccountDbPath(STUDENT_B.id))).toBe(true);

    // Cross-account draft spoofing rejected
    const forgedDraft: QuizDraft = {
      accountId: STUDENT_A.id,
      quizId: 'quiz-ai-basics',
      quizVersion: 1,
      clientAttemptId: 'forged-attempt',
      state: 'DRAFT',
      answers: {},
      updatedAt: new Date().toISOString(),
    };
    const forgedRes = await servicesAfterRestart.assessment.saveDraft(forgedDraft);
    expect(forgedRes.ok).toBe(false);
    if (!forgedRes.ok) expect(forgedRes.error.code).toBe('FORBIDDEN');

    // Verify all telemetry logs captured during entire E2E flow contain 0 PII / secrets / quiz answers
    const allLogsJson = JSON.stringify(logs);
    expect(allLogsJson).not.toContain(STUDENT_A.email);
    expect(allLogsJson).not.toContain(STUDENT_B.email);
    expect(allLogsJson).not.toContain(STUDENT_A.password);
    expect(allLogsJson).not.toContain(STUDENT_B.password);
    expect(allLogsJson).not.toContain('ao-single-1');
    expect(allLogsJson).not.toContain('reg-hidden');

    await servicesAfterRestart.dispose();
  });

  test('4. AppServices shares AccountScopeManager across B3/Studio repositories and cancels in-flight requests on account switch', async () => {
    const resolvers: ((val: unknown) => void)[] = [];
    const delayedClient = {
      auth: {
        getSession: jest.fn(
          () =>
            new Promise((resolve) => {
              resolvers.push(resolve);
            }),
        ),
      },
      from: jest.fn(),
      storage: { from: jest.fn() },
    } as unknown as SupabaseClient<Database>;

    const services = trackServices(
      createAppServices({
        client: delayedClient,
        env: { NODE_ENV: 'test' },
      }),
    );

    await services.transitionAccount(STUDENT_A.id);

    const pCal = services.calendar.listStudyPlans({
      fromUtc: '2026-11-01T00:00:00Z',
      toUtc: '2026-11-30T23:59:59Z',
    });
    const pNotif = services.notifications.listNotifications();
    const pDl = services.downloads.listDownloadEntitlements('course-ai-101');
    const pStudio = services.studio.listManagedCourses();
    const pPersonal = services.personal.listStudyPlans({
      fromUtc: '2026-11-01T00:00:00Z',
      toUtc: '2026-11-30T23:59:59Z',
    });

    await services.transitionAccount(STUDENT_B.id);
    for (const resolve of resolvers) {
      resolve({
        data: {
          session: {
            user: { id: STUDENT_A.id, email: STUDENT_A.email, email_confirmed_at: null },
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      });
    }

    const settled = await Promise.all([pCal, pNotif, pDl, pStudio, pPersonal]);
    for (const res of settled) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('NETWORK');
        expect(res.error.causeCode).toBe('ABORT_ERR');
      }
    }
  });
});
