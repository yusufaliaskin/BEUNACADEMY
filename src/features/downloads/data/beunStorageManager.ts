import type {
  ClearTemporaryCacheOutcome,
  DownloadedCourseStorageItem,
  StorageBreakdown,
  UserId,
} from '@/contracts/models';
import type { StorageManagerPort } from '@/contracts/repositories';
import type { BeunPackageManager } from '@/storage/beun/beunPackageManager';
import type { BeunCacheEngine } from '@/storage/cache/beunCacheEngine';
import type { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import type { SqliteDriver } from '@/storage/sqlite/driver';

export interface BeunStorageManagerOptions {
  readonly sandbox: BeunSandbox;
  readonly cacheEngine: BeunCacheEngine;
  readonly packageManager: BeunPackageManager;
  readonly getPublicDb?: () => Promise<SqliteDriver | null>;
  readonly getAccountDb?: (accountId: UserId) => Promise<SqliteDriver | null>;
}

/**
 * Storage Inspector & Safe Cache Eviction Manager (Sections 12, 14, 15).
 * Computes exact byte breakdowns across L4 `.beun` packages, L3 image/media caches,
 * L2 SQLite databases, and staging/partial downloads, and delegates safe temporary
 * cache clearing that preserves `.beun` packages, unsynced notes, and pending outbox.
 */
export class BeunStorageManager implements StorageManagerPort {
  private readonly sandbox: BeunSandbox;
  private readonly cacheEngine: BeunCacheEngine;
  private readonly packageManager: BeunPackageManager;

  constructor(options: BeunStorageManagerOptions) {
    this.sandbox = options.sandbox;
    this.cacheEngine = options.cacheEngine;
    this.packageManager = options.packageManager;
  }

  async getStorageBreakdown(accountId: UserId | null): Promise<StorageBreakdown> {
    await this.sandbox.ensureLayout();

    const [
      l3ImageCacheBytes,
      l3MediaCacheBytes,
      l2DatabaseBytes,
      stagingBytes,
      partialDownloadsBytes,
      availableDiskBytes,
      totalDiskBytes,
      installedPackages,
    ] = await Promise.all([
      this.sandbox.fs.computeDirectoryBytes(this.sandbox.paths.imageCacheDir),
      this.sandbox.fs.computeDirectoryBytes(this.sandbox.paths.mediaCacheDir),
      this.sandbox.fs.computeDirectoryBytes(this.sandbox.paths.databaseDir),
      this.sandbox.fs.computeDirectoryBytes(this.sandbox.paths.stagingDir),
      this.sandbox.fs.computeDirectoryBytes(this.sandbox.paths.downloadsDir),
      this.sandbox.fs.getAvailableDiskBytes(),
      this.sandbox.fs.getTotalDiskBytes(),
      accountId ? this.packageManager.listInstalledPackages(accountId) : Promise.resolve([]),
    ]);

    const packagesBytes = installedPackages.reduce((sum, pkg) => sum + pkg.totalBytes, 0);
    const stagingAndPartialBytes = stagingBytes + partialDownloadsBytes;
    const temporaryCacheBytes = l3ImageCacheBytes + l3MediaCacheBytes + stagingAndPartialBytes;
    const totalAppBytes = packagesBytes + l2DatabaseBytes + temporaryCacheBytes;
    const downloadedLessonCount = installedPackages.reduce((sum, pkg) => sum + pkg.lessonCount, 0);

    const downloadedCourses: DownloadedCourseStorageItem[] = installedPackages.map((pkg) => ({
      courseId: pkg.courseId,
      courseSlug: pkg.courseSlug,
      title: pkg.title,
      packageId: pkg.packageId,
      contentVersion: pkg.contentVersion,
      remoteVersionAvailable: pkg.remoteVersionAvailable,
      updateAvailable:
        pkg.state === 'UPDATE_AVAILABLE' ||
        (pkg.remoteVersionAvailable !== null && pkg.remoteVersionAvailable > pkg.contentVersion),
      totalBytes: pkg.totalBytes,
      lessonCount: pkg.lessonCount,
      state: pkg.state,
      installedAt: pkg.installedAt,
      lastAccessedAt: pkg.lastAccessedAt,
    }));

    return {
      totalAppBytes,
      packagesBytes,
      temporaryCacheBytes,
      l3ImageCacheBytes,
      l3MediaCacheBytes,
      l2DatabaseBytes,
      stagingAndPartialBytes,
      availableDiskBytes,
      totalDiskBytes,
      downloadedCourseCount: downloadedCourses.length,
      downloadedLessonCount,
      downloadedCourses,
    };
  }

  async clearTemporaryCache(accountId: UserId | null): Promise<ClearTemporaryCacheOutcome> {
    return this.cacheEngine.clearTemporaryCache(accountId);
  }
}
