import { AppError } from '@/contracts/errors';
import type { FileSystemAdapter } from './fileSystemAdapter';

export interface BeunSandboxPaths {
  readonly persistentRoot: string;
  readonly packagesDir: string;
  readonly manifestsDir: string;
  readonly stagingDir: string;
  readonly databaseDir: string;
  readonly temporaryRoot: string;
  readonly downloadsDir: string;
  readonly cacheRootDir: string;
  readonly imageCacheDir: string;
  readonly mediaCacheDir: string;
}

function joinUri(base: string, ...segments: string[]): string {
  const usesBackslash = base.includes('\\') && !base.includes('://') && !base.includes('/');
  const sep = usesBackslash ? '\\' : '/';
  let current = base.replace(/[\\/]+$/, '');
  for (const segment of segments) {
    const cleaned = segment.replace(/^[\\/]+|[\\/]+$/g, '');
    if (cleaned.length > 0) {
      current = `${current}${sep}${cleaned}`;
    }
  }
  return current;
}

/**
 * Enforces Section 15 logical `Beun/` phone filesystem sandbox layout:
 * - Persistent storage (`documentRoot/Beun/...`): `packages/`, `manifests/`, `staging/`, `database/`
 * - Temporary cache (`cacheRoot/Beun/...`): `downloads/`, `cache/images/`, `cache/media/`
 * Applies iOS backup exclusion flags to package/staging/download/cache folders while keeping
 * `Beun/database/` durable, and guards every child path against directory traversal.
 */
export class BeunSandbox {
  readonly fs: FileSystemAdapter;
  readonly paths: BeunSandboxPaths;

  constructor(fs: FileSystemAdapter) {
    this.fs = fs;
    const persistentRoot = joinUri(fs.documentRootUri, 'Beun');
    const temporaryRoot = joinUri(fs.cacheRootUri, 'Beun');
    this.paths = {
      persistentRoot,
      packagesDir: joinUri(persistentRoot, 'packages'),
      manifestsDir: joinUri(persistentRoot, 'manifests'),
      stagingDir: joinUri(persistentRoot, 'staging'),
      databaseDir: joinUri(persistentRoot, 'database'),
      temporaryRoot,
      downloadsDir: joinUri(temporaryRoot, 'downloads'),
      cacheRootDir: joinUri(temporaryRoot, 'cache'),
      imageCacheDir: joinUri(temporaryRoot, 'cache', 'images'),
      mediaCacheDir: joinUri(temporaryRoot, 'cache', 'media'),
    };
  }

  async ensureLayout(): Promise<void> {
    const dirs = [
      this.paths.persistentRoot,
      this.paths.packagesDir,
      this.paths.manifestsDir,
      this.paths.stagingDir,
      this.paths.databaseDir,
      this.paths.temporaryRoot,
      this.paths.downloadsDir,
      this.paths.cacheRootDir,
      this.paths.imageCacheDir,
      this.paths.mediaCacheDir,
    ];
    for (const dir of dirs) {
      await this.fs.ensureDirectory(dir);
    }

    const backupExcludedDirs = [
      this.paths.packagesDir,
      this.paths.manifestsDir,
      this.paths.stagingDir,
      this.paths.downloadsDir,
      this.paths.cacheRootDir,
      this.paths.imageCacheDir,
      this.paths.mediaCacheDir,
    ];
    for (const dir of backupExcludedDirs) {
      await this.fs.setExcludedFromBackup(dir, true);
    }
    await this.fs.setExcludedFromBackup(this.paths.databaseDir, false);
  }

  resolveSafeChild(baseDir: string, relativePath: string): string {
    if (
      !relativePath ||
      relativePath.includes('\0') ||
      relativePath.includes('\\') ||
      relativePath.startsWith('/') ||
      /^[a-zA-Z]:/.test(relativePath)
    ) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'storage.pathTraversalBlocked',
        safeMessage: 'Güvenli olmayan dosya yolu engellendi.',
        retryable: false,
        causeCode: 'BEUN_PATH_TRAVERSAL',
      });
    }

    const segments = relativePath.split('/');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..') {
        throw new AppError({
          code: 'VALIDATION',
          messageKey: 'storage.pathTraversalBlocked',
          safeMessage: 'Dizin dışına çıkan dosya yolu engellendi.',
          retryable: false,
          causeCode: 'BEUN_PATH_TRAVERSAL',
        });
      }
    }

    return joinUri(baseDir, ...segments);
  }

  async clearDirectoryContents(dirUri: string): Promise<{ readonly removedFiles: number; readonly removedBytes: number }> {
    const entries = await this.fs.listDirectory(dirUri);
    let removedFiles = 0;
    let removedBytes = 0;

    for (const entry of entries) {
      if (entry.name === '.nobackup') continue;
      if (entry.isDirectory) {
        const subBytes = await this.fs.computeDirectoryBytes(entry.uri);
        removedBytes += subBytes;
        removedFiles += 1;
        await this.fs.delete(entry.uri);
      } else {
        removedFiles += 1;
        removedBytes += entry.size;
        await this.fs.delete(entry.uri);
      }
    }
    return { removedFiles, removedBytes };
  }
}
