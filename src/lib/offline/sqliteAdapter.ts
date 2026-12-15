import { OfflineError, type SqliteAdapter, type SqliteBindValue, type SqliteRunResult } from './types';

export async function createExpoSqliteAdapter(dbName = 'beun_offline.db'): Promise<SqliteAdapter> {
  const SQLite = await import('expo-sqlite');
  const db = await SQLite.openDatabaseAsync(dbName);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      const res = await db.runAsync(sql, [...params]);
      return { changes: res.changes, lastInsertRowId: res.lastInsertRowId };
    },
    getFirstAsync: <T = Record<string, unknown>>(sql: string, params: readonly SqliteBindValue[] = []) =>
      db.getFirstAsync<T>(sql, [...params]),
    getAllAsync: <T = Record<string, unknown>>(sql: string, params: readonly SqliteBindValue[] = []) =>
      db.getAllAsync<T>(sql, [...params]),
    withTransactionAsync: async <T>(fn: () => Promise<T>): Promise<T> => {
      let out!: T;
      await db.withTransactionAsync(async () => {
        out = await fn();
      });
      return out;
    },
    closeAsync: () => db.closeAsync(),
  };
}

export interface MemorySqliteAdapter extends SqliteAdapter {
  setFailWrites(fail: boolean): void;
}

/**
 * Deterministic in-memory SQLite-semantics adapter for Jest unit tests where native
 * expo-sqlite JSI bindings are absent. Supports PRAGMA user_version, DDL, CRUD,
 * transactions with rollback, and simulated write/disk-full failures.
 */
export function createMemorySqliteAdapter(): MemorySqliteAdapter {
  let userVersion = 0;
  let failWrites = false;
  let tables = new Map<string, Record<string, SqliteBindValue>[]>();

  const ensureWriteAllowed = () => {
    if (failWrites) {
      throw new OfflineError('OFFLINE_WRITE_FAILED', 'Simulated SQLite disk-full / I/O write failure');
    }
  };

  const snapshot = () => {
    const copy = new Map<string, Record<string, SqliteBindValue>[]>();
    for (const [k, rows] of tables.entries()) {
      copy.set(
        k,
        rows.map((r) => ({ ...r })),
      );
    }
    return { userVersion, tables: copy };
  };

  const restore = (snap: { userVersion: number; tables: Map<string, Record<string, SqliteBindValue>[]> }) => {
    userVersion = snap.userVersion;
    tables = snap.tables;
  };

  const getTable = (name: string): Record<string, SqliteBindValue>[] => {
    let t = tables.get(name);
    if (!t) {
      t = [];
      tables.set(name, t);
    }
    return t;
  };

  const execAsync = async (sql: string): Promise<void> => {
    const stmts = sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of stmts) {
      const pragmaMatch = /^PRAGMA\s+user_version\s*=\s*(\d+)$/i.exec(s);
      if (pragmaMatch) {
        ensureWriteAllowed();
        userVersion = Number(pragmaMatch[1]);
        continue;
      }
      const createMatch = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/i.exec(s);
      if (createMatch) {
        ensureWriteAllowed();
        getTable(createMatch[1]!);
      }
    }
  };

  const filterRows = (
    rows: Record<string, SqliteBindValue>[],
    whereClause: string | undefined,
    params: readonly SqliteBindValue[],
    paramOffset: number,
  ): { matched: Record<string, SqliteBindValue>[]; consumed: number } => {
    if (!whereClause) return { matched: rows, consumed: 0 };
    const parts = whereClause.split(/\s+AND\s+/i).map((p) => p.trim());
    let idx = paramOffset;
    const predicates = parts.map((part) => {
      const eqMatch = /^([a-zA-Z0-9_]+)\s*=\s*\?$/.exec(part);
      if (eqMatch) {
        const col = eqMatch[1]!;
        const val = params[idx++] ?? null;
        return (r: Record<string, SqliteBindValue>) => r[col] === val;
      }
      const litEqMatch = /^([a-zA-Z0-9_]+)\s*=\s*'([^']*)'$/.exec(part);
      if (litEqMatch) {
        const col = litEqMatch[1]!;
        const lit = litEqMatch[2]!;
        return (r: Record<string, SqliteBindValue>) => r[col] === lit;
      }
      const lteMatch = /^([a-zA-Z0-9_]+)\s*<=\s*\?$/.exec(part);
      if (lteMatch) {
        const col = lteMatch[1]!;
        const val = Number(params[idx++]);
        return (r: Record<string, SqliteBindValue>) => Number(r[col]) <= val;
      }
      const ltMatch = /^([a-zA-Z0-9_]+)\s*<\s*\?$/.exec(part);
      if (ltMatch) {
        const col = ltMatch[1]!;
        const val = Number(params[idx++]);
        return (r: Record<string, SqliteBindValue>) => Number(r[col]) < val;
      }
      const inMatch = /^([a-zA-Z0-9_]+)\s+IN\s*\(([^)]+)\)$/i.exec(part);
      if (inMatch) {
        const col = inMatch[1]!;
        const vals = inMatch[2]!.split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
        return (r: Record<string, SqliteBindValue>) => vals.includes(String(r[col]));
      }
      return () => true;
    });
    return {
      matched: rows.filter((r) => predicates.every((fn) => fn(r))),
      consumed: idx - paramOffset,
    };
  };

  const runAsync = async (sql: string, params: readonly SqliteBindValue[] = []): Promise<SqliteRunResult> => {
    ensureWriteAllowed();
    const s = sql.replace(/\s+/g, ' ').trim();

    const insertMatch = /^INSERT(?:\s+OR\s+(REPLACE|IGNORE))?\s+INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/i.exec(
      s,
    );
    if (insertMatch) {
      const mode = insertMatch[1]?.toUpperCase();
      const tblName = insertMatch[2]!;
      const cols = insertMatch[3]!.split(',').map((c) => c.trim());
      const tbl = getTable(tblName);
      const row: Record<string, SqliteBindValue> = {};
      cols.forEach((c, i) => {
        row[c] = params[i] ?? null;
      });
      const pkCols =
        tblName === 'offline_drafts'
          ? ['account_id', 'draft_type', 'entity_id']
          : tblName === 'offline_outbox'
            ? ['operation_id']
            : tblName === 'offline_schema_meta'
              ? ['version']
              : ['id'];
      const existingIdx = tbl.findIndex((r) => pkCols.every((pk) => r[pk] === row[pk]));
      if (existingIdx >= 0) {
        if (mode === 'IGNORE') return { changes: 0, lastInsertRowId: 0 };
        if (mode === 'REPLACE') {
          tbl[existingIdx] = row;
          return { changes: 1, lastInsertRowId: existingIdx + 1 };
        }
        throw new Error(`UNIQUE constraint failed on ${tblName}`);
      }
      tbl.push(row);
      return { changes: 1, lastInsertRowId: tbl.length };
    }

    const updateMatch = /^UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i.exec(s);
    if (updateMatch) {
      const tbl = getTable(updateMatch[1]!);
      const setClauses = updateMatch[2]!.split(',').map((c) => c.trim());
      let pIdx = 0;
      const setters = setClauses.map((clause) => {
        const [rawCol, rawExpr] = clause.split('=').map((x) => x.trim());
        const col = rawCol ?? '';
        const expr = rawExpr ?? '';
        if (expr === '?') {
          const val = params[pIdx++] ?? null;
          return (r: Record<string, SqliteBindValue>) => {
            r[col] = val;
          };
        }
        if (expr.toUpperCase() === 'NULL') {
          return (r: Record<string, SqliteBindValue>) => {
            r[col] = null;
          };
        }
        const incMatch = /^([a-zA-Z0-9_]+)\s*\+\s*1$/.exec(expr);
        if (incMatch) {
          const incCol = incMatch[1]!;
          return (r: Record<string, SqliteBindValue>) => {
            r[col] = Number(r[incCol] ?? 0) + 1;
          };
        }
        const strLit = /^'([^']*)'$/.exec(expr);
        if (strLit) {
          const lit = strLit[1]!;
          return (r: Record<string, SqliteBindValue>) => {
            r[col] = lit;
          };
        }
        return () => {};
      });
      const { matched } = filterRows(tbl, updateMatch[3], params, pIdx);
      for (const r of matched) {
        for (const fn of setters) fn(r);
      }
      return { changes: matched.length, lastInsertRowId: 0 };
    }

    const deleteMatch = /^DELETE\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+))?$/i.exec(s);
    if (deleteMatch) {
      const tblName = deleteMatch[1]!;
      const tbl = getTable(tblName);
      const { matched } = filterRows(tbl, deleteMatch[2], params, 0);
      const matchedSet = new Set(matched);
      tables.set(
        tblName,
        tbl.filter((r) => !matchedSet.has(r)),
      );
      return { changes: matched.length, lastInsertRowId: 0 };
    }

    throw new Error(`Unsupported memory SQL: ${s}`);
  };

  const getAllAsync = async <T = Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<T[]> => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^PRAGMA\s+user_version$/i.test(s)) {
      return [{ user_version: userVersion } as unknown as T];
    }
    const selMatch = /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i.exec(
      s,
    );
    if (!selMatch) {
      throw new Error(`Unsupported memory SELECT: ${s}`);
    }
    const tbl = getTable(selMatch[2]!);
    const { matched } = filterRows(tbl, selMatch[3], params, 0);
    const out = matched.map((r) => ({ ...r }));
    if (selMatch[4]) {
      const orderCols = selMatch[4].split(',').map((o) => {
        const [col, dir] = o.trim().split(/\s+/);
        return { col: col ?? '', desc: (dir || '').toUpperCase() === 'DESC' };
      });
      out.sort((a, b) => {
        for (const { col, desc } of orderCols) {
          const av = a[col] ?? 0;
          const bv = b[col] ?? 0;
          if (av < bv) return desc ? 1 : -1;
          if (av > bv) return desc ? -1 : 1;
        }
        return 0;
      });
    }
    if (selMatch[5]) {
      return out.slice(0, Number(selMatch[5])) as unknown as T[];
    }
    return out as unknown as T[];
  };

  const getFirstAsync = async <T = Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<T | null> => {
    const rows = await getAllAsync<T>(sql, params);
    return rows[0] ?? null;
  };

  const withTransactionAsync = async <T>(fn: () => Promise<T>): Promise<T> => {
    const snap = snapshot();
    try {
      return await fn();
    } catch (err) {
      restore(snap);
      throw err;
    }
  };

  return {
    execAsync,
    runAsync,
    getFirstAsync,
    getAllAsync,
    withTransactionAsync,
    closeAsync: async () => {},
    setFailWrites: (fail: boolean) => {
      failWrites = fail;
    },
  };
}
