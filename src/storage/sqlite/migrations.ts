import { AppError } from '@/contracts/errors';
import type { SqliteDriver, SqliteExecutor } from './driver';

export interface SqliteMigration {
  readonly version: number;
  readonly name: string;
  up(tx: SqliteExecutor): Promise<void>;
}

async function columnExists(
  tx: SqliteExecutor,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const columns = await tx.all<{ name: string }>(`PRAGMA table_info(${tableName})`);
  return columns.some((c) => c.name === columnName);
}

export const MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    name: 'v1_core_local_tables',
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS catalog_courses (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          content_version INTEGER NOT NULL,
          cached_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS quiz_drafts (
          account_id TEXT NOT NULL,
          quiz_id TEXT NOT NULL,
          quiz_version INTEGER NOT NULL,
          client_attempt_id TEXT NOT NULL,
          state TEXT NOT NULL,
          answers_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (account_id, quiz_id, quiz_version)
        );

        CREATE TABLE IF NOT EXISTS learning_notes (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          lesson_id TEXT NOT NULL,
          body TEXT NOT NULL,
          revision INTEGER NOT NULL,
          deleted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS outbox (
          operation_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          revision INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          status TEXT NOT NULL,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at TEXT,
          last_error_code TEXT,
          depends_on_operation_id TEXT
        );
      `);
    },
  },
  {
    version: 2,
    name: 'v2_outbox_receipts_calendar_downloads_indexes',
    async up(tx) {
      // Ensure v1 tables exist if jumping straight to v2 or upgrading partial v1
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS catalog_courses (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          content_version INTEGER NOT NULL,
          cached_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS outbox (
          operation_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          revision INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          status TEXT NOT NULL,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at TEXT,
          last_error_code TEXT,
          depends_on_operation_id TEXT
        );
      `);

      // Additive column guards for older v1 outbox tables
      if (!(await columnExists(tx, 'outbox', 'updated_at'))) {
        await tx.exec(`ALTER TABLE outbox ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';`);
      }
      if (!(await columnExists(tx, 'outbox', 'depends_on_operation_id'))) {
        await tx.exec(`ALTER TABLE outbox ADD COLUMN depends_on_operation_id TEXT;`);
      }

      await tx.exec(`
        CREATE TABLE IF NOT EXISTS quiz_submissions (
          client_attempt_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          quiz_id TEXT NOT NULL,
          quiz_version INTEGER NOT NULL,
          request_hash TEXT NOT NULL,
          answers_json TEXT NOT NULL,
          locked_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS verified_receipts (
          client_attempt_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          quiz_id TEXT NOT NULL,
          quiz_version INTEGER NOT NULL,
          receipt_json TEXT NOT NULL,
          verified_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS study_plans (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          title TEXT NOT NULL,
          notes TEXT,
          course_id TEXT,
          lesson_id TEXT,
          starts_at_utc TEXT NOT NULL,
          duration_minutes INTEGER NOT NULL,
          timezone TEXT NOT NULL,
          status TEXT NOT NULL,
          revision INTEGER NOT NULL,
          deleted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS bookmarks (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          item_type TEXT NOT NULL,
          item_id TEXT NOT NULL,
          bookmarked INTEGER NOT NULL,
          revision INTEGER NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (profile_id, item_type, item_id)
        );

        CREATE TABLE IF NOT EXISTS video_checkpoints (
          lesson_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          position_seconds REAL NOT NULL,
          revision INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS course_progress_cache (
          course_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS xp_read_cache (
          profile_id TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS downloads_metadata (
          asset_id TEXT PRIMARY KEY,
          lesson_id TEXT NOT NULL,
          course_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          checksum TEXT,
          bytes INTEGER,
          local_uri TEXT NOT NULL,
          status TEXT NOT NULL,
          last_accessed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_metadata (
          account_id TEXT PRIMARY KEY,
          last_synced_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_outbox_account_status_retry
          ON outbox (account_id, status, next_retry_at);
        CREATE INDEX IF NOT EXISTS idx_notes_profile_lesson
          ON learning_notes (profile_id, lesson_id);
        CREATE INDEX IF NOT EXISTS idx_study_plans_profile_starts
          ON study_plans (profile_id, starts_at_utc);
        CREATE INDEX IF NOT EXISTS idx_downloads_last_accessed
          ON downloads_metadata (last_accessed_at);
      `);
    },
  },
  {
    version: 3,
    name: 'v3_cache_engine_beun_packages_and_download_tasks',
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS cache_entries (
          cache_key TEXT NOT NULL,
          user_scope TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          content_version INTEGER NOT NULL DEFAULT 1,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          last_accessed_at TEXT NOT NULL,
          byte_size INTEGER NOT NULL DEFAULT 0,
          sync_state TEXT NOT NULL DEFAULT 'fresh',
          PRIMARY KEY (cache_key, user_scope)
        );

        CREATE TABLE IF NOT EXISTS beun_packages (
          account_id TEXT NOT NULL,
          course_id TEXT NOT NULL,
          package_id TEXT NOT NULL,
          course_slug TEXT NOT NULL,
          title TEXT NOT NULL,
          content_version INTEGER NOT NULL,
          remote_version_available INTEGER,
          file_name TEXT NOT NULL,
          local_uri TEXT NOT NULL,
          manifest_uri TEXT NOT NULL,
          total_bytes INTEGER NOT NULL,
          lesson_count INTEGER NOT NULL DEFAULT 0,
          manifest_sha256 TEXT NOT NULL,
          etag TEXT,
          requires_enrollment INTEGER NOT NULL DEFAULT 1,
          state TEXT NOT NULL DEFAULT 'READY',
          installed_at TEXT NOT NULL,
          last_accessed_at TEXT NOT NULL,
          PRIMARY KEY (account_id, course_id)
        );

        CREATE TABLE IF NOT EXISTS download_tasks (
          account_id TEXT NOT NULL,
          course_id TEXT NOT NULL,
          package_id TEXT NOT NULL,
          content_version INTEGER NOT NULL DEFAULT 1,
          state TEXT NOT NULL,
          bytes_downloaded INTEGER NOT NULL DEFAULT 0,
          total_bytes INTEGER,
          etag TEXT,
          source_url TEXT,
          staging_path TEXT,
          target_file_name TEXT,
          wifi_only INTEGER NOT NULL DEFAULT 0,
          error_code TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (account_id, course_id)
        );

        CREATE INDEX IF NOT EXISTS idx_cache_entries_scope_expires
          ON cache_entries (user_scope, expires_at);
        CREATE INDEX IF NOT EXISTS idx_cache_entries_scope_accessed
          ON cache_entries (user_scope, last_accessed_at);
        CREATE INDEX IF NOT EXISTS idx_beun_packages_slug
          ON beun_packages (account_id, course_slug);
        CREATE INDEX IF NOT EXISTS idx_download_tasks_account_state
          ON download_tasks (account_id, state);
      `);
    },
  },
  {
    version: 4,
    name: 'v4_scoped_text_packages',
    async up(tx) {
      await tx.exec(`CREATE TABLE IF NOT EXISTS scoped_text_packages (
        account_id TEXT NOT NULL, course_id TEXT NOT NULL, scope_kind TEXT NOT NULL,
        scope_id TEXT NOT NULL, content_version INTEGER NOT NULL, file_name TEXT NOT NULL,
        archive_sha256 TEXT NOT NULL, source_sha256 TEXT NOT NULL, archive_bytes INTEGER NOT NULL,
        verified_at TEXT NOT NULL, PRIMARY KEY (account_id, course_id, scope_kind, scope_id)
      );`);
    },
  },
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export async function getSchemaVersion(driver: SqliteDriver): Promise<number> {
  await driver.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const row = await driver.get<{ max_version: number | null }>(
    'SELECT MAX(version) AS max_version FROM schema_migrations',
  );
  return row?.max_version ?? 0;
}

export async function checkIntegrity(driver: SqliteDriver): Promise<boolean> {
  const row = await driver.get<{ integrity_check: string }>('PRAGMA integrity_check');
  return row?.integrity_check?.toLowerCase() === 'ok';
}

export async function runMigrations(
  driver: SqliteDriver,
): Promise<{ fromVersion: number; toVersion: number; integrityOk: boolean }> {
  await driver.exec('PRAGMA foreign_keys = ON;');
  const fromVersion = await getSchemaVersion(driver);

  for (const migration of MIGRATIONS) {
    if (migration.version <= fromVersion) {
      continue;
    }
    await driver.withTransaction(async (tx) => {
      await migration.up(tx);
      await tx.run(
        'INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [migration.version, new Date().toISOString()],
      );
    });
  }

  const toVersion = await getSchemaVersion(driver);
  const integrityOk = await checkIntegrity(driver);
  if (!integrityOk) {
    throw new AppError({
      code: 'UNKNOWN',
      messageKey: 'storage.integrity_failed',
      safeMessage: 'Yerel veritabanı bütünlük kontrolü başarısız oldu.',
      retryable: false,
    });
  }

  return { fromVersion, toVersion, integrityOk };
}
