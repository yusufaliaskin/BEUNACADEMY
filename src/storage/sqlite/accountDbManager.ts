import { AppError } from '@/contracts/errors';
import type { UserId } from '@/contracts/models';
import type { SqliteDriver } from './driver';

const FORBIDDEN_SECRET_KEYS = new Set([
  'is_correct',
  'iscorrect',
  'match_key',
  'matchkey',
  'supabase_service_role_key',
  'service_role',
  'servicerole',
  'refresh_token',
  'refreshtoken',
  'oauth_token',
  'oauthtoken',
  'access_token',
  'accesstoken',
  'password',
  'raw_password',
  'rawpassword',
]);

/**
 * Guards against accidentally persisting answer keys, service-role keys,
 * raw passwords, or OAuth/refresh tokens into plain SQLite tables.
 */
export function assertNoForbiddenSecrets(value: unknown, depth = 0): void {
  if (depth > 16 || value === null || value === undefined || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoForbiddenSecrets(item, depth + 1);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'storage.forbidden_secret',
        safeMessage: 'Hassas gizli veriler yerel SQLite veritabanına yazılamaz.',
        retryable: false,
        details: { field: key },
      });
    }
    assertNoForbiddenSecrets(nested, depth + 1);
  }
}

export function sanitizeAccountId(accountId: UserId): string {
  const cleaned = accountId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned) {
    throw new AppError({
      code: 'VALIDATION',
      messageKey: 'storage.invalid_account_id',
      safeMessage: 'Geçersiz hesap kimliği.',
      retryable: false,
    });
  }
  return cleaned;
}

function joinDbPath(baseDir: string, fileName: string): string {
  if (!baseDir) {
    return fileName;
  }
  const sep = baseDir.includes('\\') && !baseDir.includes('/') ? '\\' : '/';
  return baseDir.endsWith('/') || baseDir.endsWith('\\')
    ? `${baseDir}${fileName}`
    : `${baseDir}${sep}${fileName}`;
}

export interface AccountDbManagerOptions {
  readonly baseDir: string;
  readonly openDriver: (filePath: string) => Promise<SqliteDriver>;
}

/**
 * Enforces strict per-account SQLite file isolation (`beun_user_<accountId>.db`)
 * separated from the public/guest catalog cache (`beun_public.db`).
 * Cancels in-flight sync work and closes private handles on logout or switch.
 */
export class AccountDbManager {
  private readonly baseDir: string;
  private readonly openDriver: (filePath: string) => Promise<SqliteDriver>;
  private publicDb: SqliteDriver | null = null;
  private activeAccountId: UserId | null = null;
  private activeAccountDb: SqliteDriver | null = null;
  private requestedAccountId: UserId | null | undefined;
  private requestGeneration = 0;
  private accountTransition: Promise<SqliteDriver | null> = Promise.resolve(null);
  private readonly cancelHandlers = new Map<UserId, Set<() => void>>();

  constructor(options: AccountDbManagerOptions) {
    this.baseDir = options.baseDir;
    this.openDriver = options.openDriver;
  }

  getPublicDbPath(): string {
    return joinDbPath(this.baseDir, 'beun_public.db');
  }

  getAccountDbPath(accountId: UserId): string {
    return joinDbPath(this.baseDir, `beun_user_${sanitizeAccountId(accountId)}.db`);
  }

  async getPublicDb(): Promise<SqliteDriver> {
    if (!this.publicDb) {
      this.publicDb = await this.openDriver(this.getPublicDbPath());
    }
    return this.publicDb;
  }

  getActiveAccountId(): UserId | null {
    return this.activeAccountId;
  }

  getActiveAccountDb(): SqliteDriver | null {
    return this.activeAccountDb;
  }

  registerCancelHandler(accountId: UserId, cancel: () => void): () => void {
    let handlers = this.cancelHandlers.get(accountId);
    if (!handlers) {
      handlers = new Set();
      this.cancelHandlers.set(accountId, handlers);
    }
    handlers.add(cancel);
    return () => {
      handlers?.delete(cancel);
    };
  }

  /** Invalidates pending opens as soon as AppServices observes an account change. */
  invalidatePendingAccountOperations(): void {
    this.requestGeneration += 1;
    this.requestedAccountId = undefined;
  }

  private cancelAccountSync(accountId: UserId): void {
    const handlers = this.cancelHandlers.get(accountId);
    if (!handlers) {
      return;
    }
    for (const cancel of handlers) {
      try {
        cancel();
      } catch {
        // Best-effort cancellation
      }
    }
  }

  async openAccountDb(accountId: UserId): Promise<SqliteDriver> {
    const db = await this.requestAccount(accountId);
    if (!db) {
      throw new AppError({
        code: 'NETWORK',
        messageKey: 'storage.accountTransitionSuperseded',
        safeMessage: 'Hesap değişikliği sırasında yerel veritabanı isteği iptal edildi.',
        retryable: false,
        causeCode: 'ACCOUNT_TRANSITION_SUPERSEDED',
      });
    }
    return db;
  }

  async switchAccount(nextAccountId: UserId | null): Promise<SqliteDriver | null> {
    return this.requestAccount(nextAccountId);
  }

  private requestAccount(nextAccountId: UserId | null): Promise<SqliteDriver | null> {
    if (this.requestedAccountId === nextAccountId) {
      return this.accountTransition;
    }

    this.requestedAccountId = nextAccountId;
    const generation = ++this.requestGeneration;
    const request = this.accountTransition
      .catch(() => null)
      .then(() => this.performAccountSwitch(nextAccountId, generation));
    this.accountTransition = request.catch((error: unknown) => {
      if (generation === this.requestGeneration && this.requestedAccountId === nextAccountId) {
        this.requestedAccountId = undefined;
      }
      throw error;
    });
    return this.accountTransition;
  }

  private async performAccountSwitch(
    nextAccountId: UserId | null,
    generation: number,
  ): Promise<SqliteDriver | null> {
    if (generation !== this.requestGeneration) return null;

    if (this.activeAccountId && this.activeAccountId !== nextAccountId) {
      await this.closeActiveAccount();
    }
    if (generation !== this.requestGeneration) return null;
    if (!nextAccountId) return null;
    if (this.activeAccountId === nextAccountId && this.activeAccountDb) {
      return this.activeAccountDb;
    }

    const db = await this.openDriver(this.getAccountDbPath(nextAccountId));
    if (generation !== this.requestGeneration || this.requestedAccountId !== nextAccountId) {
      await db.close();
      return null;
    }

    this.activeAccountId = nextAccountId;
    this.activeAccountDb = db;
    return db;
  }

  async logout(): Promise<void> {
    await this.switchAccount(null);
  }

  private async closeActiveAccount(): Promise<void> {
    if (this.activeAccountId) {
      this.cancelAccountSync(this.activeAccountId);
    }
    if (this.activeAccountDb) {
      await this.activeAccountDb.close();
    }
    this.activeAccountId = null;
    this.activeAccountDb = null;
  }

  async closeAll(): Promise<void> {
    // Serialize shutdown with pending opens so none can publish a private handle afterward.
    await this.switchAccount(null);
    if (this.publicDb) {
      await this.publicDb.close();
      this.publicDb = null;
    }
  }
}
