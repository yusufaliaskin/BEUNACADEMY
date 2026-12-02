import { AppError } from '@/contracts/errors';
import { openExpoDatabase } from './expoDatabase';

export type SqliteBindValue = string | number | null | Uint8Array;

export interface SqliteRunResult {
  readonly changes: number;
  readonly lastInsertRowid: number;
}

export interface SqliteExecutor {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqliteBindValue[]): Promise<SqliteRunResult>;
  get<T extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqliteBindValue[],
  ): Promise<T | null>;
  all<T extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqliteBindValue[],
  ): Promise<readonly T[]>;
}

export interface SqliteDriver extends SqliteExecutor {
  readonly path: string;
  withTransaction<T>(fn: (tx: SqliteExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function isSqliteFullError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const msg = error.message.toUpperCase();
  const code =
    'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.toUpperCase()
      : '';
  return (
    code.includes('SQLITE_FULL') ||
    msg.includes('SQLITE_FULL') ||
    msg.includes('DATABASE OR DISK IS FULL')
  );
}

export function mapSqliteError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (isSqliteFullError(error)) {
    return new AppError({
      code: 'UNKNOWN',
      messageKey: 'storage.disk_full',
      safeMessage: 'Cihaz depolama alanı dolu olduğu için işlem tamamlanamadı.',
      retryable: false,
      causeCode: 'SQLITE_FULL',
    });
  }
  const message = error instanceof Error ? error.message : 'SQLite error';
  return new AppError({
    code: 'UNKNOWN',
    messageKey: 'storage.sqlite_error',
    safeMessage: 'Yerel veritabanı işlemi başarısız oldu.',
    retryable: false,
    details: { reason: message.slice(0, 120) },
  });
}

function normalizeRow<T extends Record<string, unknown>>(row: unknown): T | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  return { ...(row as Record<string, unknown>) } as T;
}

interface NodeSqliteStatement {
  run(...params: SqliteBindValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: SqliteBindValue[]): unknown;
  all(...params: SqliteBindValue[]): unknown[];
}

interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatement;
  close(): void;
}

/**
 * Real file/memory SQLite driver backed by Node v26 built-in `node:sqlite`.
 * Used for deterministic integration tests without JS array mocks.
 */
export class NodeSqliteDriver implements SqliteDriver {
  readonly path: string;
  private readonly db: NodeSqliteDatabase;
  private closed = false;
  private inTransaction = false;

  private constructor(filePath: string, db: NodeSqliteDatabase) {
    this.path = filePath;
    this.db = db;
  }

  static async open(filePath: string): Promise<NodeSqliteDriver> {
    // Builtin lookup avoids a static `require('node:sqlite')` that Metro would try to
    // resolve for app bundles, and works inside Jest's transformed module scope.
    const getBuiltinModule = (globalThis as {
      process?: { getBuiltinModule?: (id: string) => unknown };
    }).process?.getBuiltinModule;
    const sqlite = (getBuiltinModule
      ? getBuiltinModule('node:sqlite')
      : ((0, eval)('require') as (id: string) => unknown)('node:sqlite')) as {
      DatabaseSync: new (path: string) => NodeSqliteDatabase;
    };
    const db = new sqlite.DatabaseSync(filePath);
    const driver = new NodeSqliteDriver(filePath, db);
    await driver.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return driver;
  }

  static mapError(error: unknown): AppError {
    return mapSqliteError(error);
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new AppError({
        code: 'UNKNOWN',
        messageKey: 'storage.db_closed',
        safeMessage: 'Yerel veritabanı bağlantısı kapalı.',
        retryable: false,
      });
    }
  }

  async exec(sql: string): Promise<void> {
    this.assertOpen();
    try {
      this.db.exec(sql);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async run(sql: string, params: readonly SqliteBindValue[] = []): Promise<SqliteRunResult> {
    this.assertOpen();
    try {
      const stmt = this.db.prepare(sql);
      const res = stmt.run(...params);
      return {
        changes: Number(res.changes),
        lastInsertRowid: Number(res.lastInsertRowid),
      };
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async get<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<T | null> {
    this.assertOpen();
    try {
      const stmt = this.db.prepare(sql);
      const row = stmt.get(...params);
      return normalizeRow<T>(row);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async all<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<readonly T[]> {
    this.assertOpen();
    try {
      const stmt = this.db.prepare(sql);
      const rows = stmt.all(...params);
      return rows
        .map((r) => normalizeRow<T>(r))
        .filter((r): r is T => r !== null);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async withTransaction<T>(fn: (tx: SqliteExecutor) => Promise<T>): Promise<T> {
    this.assertOpen();
    if (this.inTransaction) {
      return fn(this);
    }
    this.inTransaction = true;
    try {
      this.db.exec('BEGIN IMMEDIATE');
      const result = await fn(this);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if connection already aborted
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}

/**
 * Production React Native SQLite driver backed by `expo-sqlite`.
 * Enforces WAL mode, `PRAGMA foreign_keys = ON`, and `withTransactionAsync`.
 */
export class ExpoSqliteDriver implements SqliteDriver {
  readonly path: string;
  private readonly db: import('expo-sqlite').SQLiteDatabase;
  private closed = false;

  private constructor(dbName: string, db: import('expo-sqlite').SQLiteDatabase) {
    this.path = dbName;
    this.db = db;
  }

  static async open(dbName: string): Promise<ExpoSqliteDriver> {
    const db = await openExpoDatabase(dbName);
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return new ExpoSqliteDriver(dbName, db);
  }

  async exec(sql: string): Promise<void> {
    try {
      await this.db.execAsync(sql);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async run(sql: string, params: readonly SqliteBindValue[] = []): Promise<SqliteRunResult> {
    try {
      const res = await this.db.runAsync(sql, [...params]);
      return {
        changes: res.changes,
        lastInsertRowid: res.lastInsertRowId,
      };
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async get<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<T | null> {
    try {
      const row = await this.db.getFirstAsync<T>(sql, [...params]);
      return row ?? null;
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async all<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqliteBindValue[] = [],
  ): Promise<readonly T[]> {
    try {
      return await this.db.getAllAsync<T>(sql, [...params]);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  async withTransaction<T>(fn: (tx: SqliteExecutor) => Promise<T>): Promise<T> {
    let result!: T;
    await this.db.withTransactionAsync(async () => {
      result = await fn(this);
    });
    return result;
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      await this.db.closeAsync();
    }
  }
}
