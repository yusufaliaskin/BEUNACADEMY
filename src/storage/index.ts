export {
  ExpoSqliteDriver,
  NodeSqliteDriver,
  isSqliteFullError,
  mapSqliteError,
  type SqliteBindValue,
  type SqliteDriver,
  type SqliteExecutor,
  type SqliteRunResult,
} from './sqlite/driver';

export {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  checkIntegrity,
  getSchemaVersion,
  runMigrations,
  type SqliteMigration,
} from './sqlite/migrations';

export {
  AccountDbManager,
  assertNoForbiddenSecrets,
  sanitizeAccountId,
  type AccountDbManagerOptions,
} from './sqlite/accountDbManager';

export {
  LocalStore,
  type DownloadMetadataRecord,
  type EvictionOptions,
  type EvictionResult,
  type LocalStoreOptions,
} from './sqlite/localStore';

export {
  ExpoFileSystemAdapter,
  MemoryFileSystemAdapter,
  NodeFileSystemAdapter,
  type FileSystemAdapter,
  type FileSystemDirEntry,
  type FileSystemEntryInfo,
  type FileSystemMoveOptions,
  type FileSystemWriteOptions,
  type NodeFileSystemAdapterOptions,
} from './filesystem/fileSystemAdapter';

export {
  BeunSandbox,
  type BeunSandboxPaths,
} from './filesystem/beunSandbox';

export {
  MAX_BEUN_ENTRIES,
  MAX_BEUN_ENTRY_BYTES,
  MAX_BEUN_PACKAGE_BYTES,
  assertSafeBeunEntryPath,
  assertSafeBeunObject,
  assertSafeBeunText,
  buildBeunPackageFileName,
  compareSemver,
  decodeBase64,
  encodeBase64,
  isReaderVersionSupported,
  sanitizeSlugSegment,
  sha256BytesHex,
  sha256Utf8Hex,
} from './beun/beunSecurity';

export {
  BEUN_MAGIC_PREFIX as BEUN_ENVELOPE_MAGIC,
  buildBeunPackageBytes,
  decodeArchiveEntryBytes,
  verifyBeunPackageBytes,
  type BuildBeunAssetInput as BeunBuildAssetInput,
  type BeunArchiveEntry as BeunEnvelopeEntry,
  type BeunArchiveEnvelope as BeunPackageEnvelope,
  type BuildBeunPackageInput,
  type BuiltBeunPackage,
  type VerifiedBeunPackage,
  type VerifyBeunPackageOptions,
} from './beun/beunPackageCodec';

export {
  BeunPackageManager,
  type BeunPackageManagerOptions,
  type InstallPackageFromBytesInput,
  type InstallPackageFromCourseDataInput,
} from './beun/beunPackageManager';

export {
  BeunCacheEngine,
  CACHE_TTL_MS,
  type BeunCacheEngineOptions,
} from './cache/beunCacheEngine';
