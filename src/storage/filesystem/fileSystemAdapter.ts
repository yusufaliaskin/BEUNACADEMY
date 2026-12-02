import { AppError } from '@/contracts/errors';

export interface FileSystemEntryInfo {
  readonly exists: boolean;
  readonly isDirectory: boolean;
  readonly size: number;
  readonly modificationTimeMs: number | null;
}

export interface FileSystemDirEntry {
  readonly name: string;
  readonly uri: string;
  readonly isDirectory: boolean;
  readonly size: number;
}

export interface FileSystemWriteOptions {
  readonly append?: boolean;
}

export interface FileSystemMoveOptions {
  readonly overwrite?: boolean;
}

/**
 * Cross-platform sandboxed file system abstraction.
 * - Production iOS/Android: `ExpoFileSystemAdapter` backed by SDK 58 `expo-file-system`
 *   (Android scoped internal storage without external permissions; iOS backup exclusion tracking).
 * - Node/Jest verification: `NodeFileSystemAdapter` backed by real `node:fs` on temporary disk paths.
 */
export interface FileSystemAdapter {
  readonly documentRootUri: string;
  readonly cacheRootUri: string;

  ensureDirectory(uri: string): Promise<void>;
  exists(uri: string): Promise<boolean>;
  getInfo(uri: string): Promise<FileSystemEntryInfo>;
  readText(uri: string): Promise<string>;
  readBytes(uri: string): Promise<Uint8Array>;
  writeText(uri: string, content: string, options?: FileSystemWriteOptions): Promise<void>;
  writeBytes(uri: string, bytes: Uint8Array, options?: FileSystemWriteOptions): Promise<void>;
  move(fromUri: string, toUri: string, options?: FileSystemMoveOptions): Promise<void>;
  delete(uri: string): Promise<void>;
  listDirectory(uri: string): Promise<readonly FileSystemDirEntry[]>;
  computeDirectoryBytes(uri: string): Promise<number>;
  getAvailableDiskBytes(): Promise<number | null>;
  getTotalDiskBytes(): Promise<number | null>;
  setExcludedFromBackup(uri: string, excluded: boolean): Promise<void>;
  isExcludedFromBackup(uri: string): boolean;
}

export interface NodeFileSystemAdapterOptions {
  readonly documentRootUri: string;
  readonly cacheRootUri: string;
  readonly availableDiskBytesOverride?: number | null;
  readonly totalDiskBytesOverride?: number | null;
}

function normalizeTrackUri(uri: string): string {
  return uri.replace(/\\/g, '/').replace(/\/+$/, '');
}

function mapFsError(error: unknown, fallbackMessage: string): AppError {
  if (error instanceof AppError) return error;
  const code =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;
  if (code === 'ENOSPC') {
    return new AppError({
      code: 'UNKNOWN',
      messageKey: 'storage.insufficientSpace',
      safeMessage: 'Cihazda yeterli depolama alanı bulunmuyor.',
      retryable: false,
      causeCode: 'STORAGE_INSUFFICIENT_SPACE',
    });
  }
  return new AppError({
    code: 'UNKNOWN',
    messageKey: 'storage.fs_error',
    safeMessage: fallbackMessage,
    retryable: false,
    causeCode: code ?? 'FS_ERROR',
  });
}

/**
 * Real local-disk FileSystemAdapter backed by `node:fs` for deterministic Jest & Node integration tests.
 */
export class NodeFileSystemAdapter implements FileSystemAdapter {
  readonly documentRootUri: string;
  readonly cacheRootUri: string;
  private availableDiskBytesOverride: number | null | undefined;
  private totalDiskBytesOverride: number | null | undefined;
  private readonly backupExcludedUris = new Set<string>();

  constructor(options: NodeFileSystemAdapterOptions) {
    this.documentRootUri = options.documentRootUri;
    this.cacheRootUri = options.cacheRootUri;
    this.availableDiskBytesOverride = options.availableDiskBytesOverride;
    this.totalDiskBytesOverride = options.totalDiskBytesOverride;
  }

  private getNodeModule<T>(id: string): T {
    // Builtin lookup works inside Jest's transformed module scope where indirect
    // eval has no `require`; the fallback keeps plain Node execution working.
    const getBuiltinModule = (globalThis as {
      process?: { getBuiltinModule?: (moduleId: string) => unknown };
    }).process?.getBuiltinModule;
    if (getBuiltinModule) return getBuiltinModule(id) as T;
    const nodeRequire = (0, eval)('require') as (moduleId: string) => unknown;
    return nodeRequire(id) as T;
  }

  private getNodeFs(): typeof import('node:fs') {
    return this.getNodeModule<typeof import('node:fs')>('node:fs');
  }

  private getNodePath(): typeof import('node:path') {
    return this.getNodeModule<typeof import('node:path')>('node:path');
  }

  setAvailableDiskBytesOverride(bytes: number | null | undefined): void {
    this.availableDiskBytesOverride = bytes;
  }

  async ensureDirectory(uri: string): Promise<void> {
    try {
      const fs = this.getNodeFs();
      await fs.promises.mkdir(uri, { recursive: true });
    } catch (error) {
      throw mapFsError(error, 'Dizin oluşturulamadı.');
    }
  }

  async exists(uri: string): Promise<boolean> {
    const fs = this.getNodeFs();
    try {
      await fs.promises.access(uri);
      return true;
    } catch {
      return false;
    }
  }

  async getInfo(uri: string): Promise<FileSystemEntryInfo> {
    const fs = this.getNodeFs();
    try {
      const stat = await fs.promises.stat(uri);
      return {
        exists: true,
        isDirectory: stat.isDirectory(),
        size: stat.isDirectory() ? 0 : stat.size,
        modificationTimeMs: stat.mtimeMs,
      };
    } catch {
      return { exists: false, isDirectory: false, size: 0, modificationTimeMs: null };
    }
  }

  async readText(uri: string): Promise<string> {
    const fs = this.getNodeFs();
    try {
      return await fs.promises.readFile(uri, 'utf8');
    } catch (error) {
      throw mapFsError(error, 'Dosya okunamadı.');
    }
  }

  async readBytes(uri: string): Promise<Uint8Array> {
    const fs = this.getNodeFs();
    try {
      const buf = await fs.promises.readFile(uri);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } catch (error) {
      throw mapFsError(error, 'Dosya baytları okunamadı.');
    }
  }

  async writeText(uri: string, content: string, options?: FileSystemWriteOptions): Promise<void> {
    const fs = this.getNodeFs();
    const pathMod = this.getNodePath();
    try {
      await fs.promises.mkdir(pathMod.dirname(uri), { recursive: true });
      if (options?.append) {
        await fs.promises.appendFile(uri, content, 'utf8');
      } else {
        await fs.promises.writeFile(uri, content, 'utf8');
      }
    } catch (error) {
      throw mapFsError(error, 'Dosya yazılamadı.');
    }
  }

  async writeBytes(uri: string, bytes: Uint8Array, options?: FileSystemWriteOptions): Promise<void> {
    const fs = this.getNodeFs();
    const pathMod = this.getNodePath();
    try {
      await fs.promises.mkdir(pathMod.dirname(uri), { recursive: true });
      if (options?.append) {
        await fs.promises.appendFile(uri, bytes);
      } else {
        await fs.promises.writeFile(uri, bytes);
      }
    } catch (error) {
      throw mapFsError(error, 'Dosya baytları yazılamadı.');
    }
  }

  async move(fromUri: string, toUri: string, options?: FileSystemMoveOptions): Promise<void> {
    const fs = this.getNodeFs();
    const pathMod = this.getNodePath();
    try {
      await fs.promises.mkdir(pathMod.dirname(toUri), { recursive: true });
      if (options?.overwrite && (await this.exists(toUri))) {
        await fs.promises.rm(toUri, { recursive: true, force: true });
      }
      await fs.promises.rename(fromUri, toUri);
    } catch (error) {
      throw mapFsError(error, 'Dosya taşınamadı.');
    }
  }

  async delete(uri: string): Promise<void> {
    const fs = this.getNodeFs();
    try {
      await fs.promises.rm(uri, { recursive: true, force: true });
    } catch (error) {
      throw mapFsError(error, 'Dosya silinemedi.');
    }
  }

  async listDirectory(uri: string): Promise<readonly FileSystemDirEntry[]> {
    const fs = this.getNodeFs();
    const pathMod = this.getNodePath();
    if (!(await this.exists(uri))) {
      return [];
    }
    try {
      const entries = await fs.promises.readdir(uri, { withFileTypes: true });
      const results: FileSystemDirEntry[] = [];
      for (const entry of entries) {
        const fullUri = pathMod.join(uri, entry.name);
        let size = 0;
        if (!entry.isDirectory()) {
          const stat = await fs.promises.stat(fullUri);
          size = stat.size;
        }
        results.push({
          name: entry.name,
          uri: fullUri,
          isDirectory: entry.isDirectory(),
          size,
        });
      }
      return results;
    } catch (error) {
      throw mapFsError(error, 'Dizin listelenemedi.');
    }
  }

  async computeDirectoryBytes(uri: string): Promise<number> {
    if (!(await this.exists(uri))) return 0;
    const entries = await this.listDirectory(uri);
    let total = 0;
    for (const entry of entries) {
      if (entry.isDirectory) {
        total += await this.computeDirectoryBytes(entry.uri);
      } else {
        total += entry.size;
      }
    }
    return total;
  }

  async getAvailableDiskBytes(): Promise<number | null> {
    if (this.availableDiskBytesOverride !== undefined) {
      return this.availableDiskBytesOverride;
    }
    try {
      const fs = this.getNodeFs();
      await fs.promises.mkdir(this.documentRootUri, { recursive: true });
      const stat = await fs.promises.statfs(this.documentRootUri);
      return Number(stat.bavail) * Number(stat.bsize);
    } catch {
      return null;
    }
  }

  async getTotalDiskBytes(): Promise<number | null> {
    if (this.totalDiskBytesOverride !== undefined) {
      return this.totalDiskBytesOverride;
    }
    try {
      const fs = this.getNodeFs();
      await fs.promises.mkdir(this.documentRootUri, { recursive: true });
      const stat = await fs.promises.statfs(this.documentRootUri);
      return Number(stat.blocks) * Number(stat.bsize);
    } catch {
      return null;
    }
  }

  async setExcludedFromBackup(uri: string, excluded: boolean): Promise<void> {
    const key = normalizeTrackUri(uri);
    if (excluded) {
      this.backupExcludedUris.add(key);
    } else {
      this.backupExcludedUris.delete(key);
    }
  }

  isExcludedFromBackup(uri: string): boolean {
    return this.backupExcludedUris.has(normalizeTrackUri(uri));
  }
}

/**
 * Production React Native FileSystemAdapter backed by Expo SDK 58 `expo-file-system`.
 * Uses `Paths.document` (scoped persistent app storage) and `Paths.cache` (OS-reclaimable cache).
 * Zero external storage permissions required on Android; tracks iOS backup exclusion markers.
 */
export class ExpoFileSystemAdapter implements FileSystemAdapter {
  readonly documentRootUri: string;
  readonly cacheRootUri: string;
  private readonly backupExcludedUris = new Set<string>();
  private readonly nativeExcludeFromBackup?: (uri: string, excluded: boolean) => Promise<void>;

  constructor(options?: {
    readonly documentRootUri?: string;
    readonly cacheRootUri?: string;
    readonly nativeExcludeFromBackup?: (uri: string, excluded: boolean) => Promise<void>;
  }) {
    let docUri = options?.documentRootUri ?? '';
    let cacheUri = options?.cacheRootUri ?? '';
    if (!docUri || !cacheUri) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const expoFs = require('expo-file-system') as typeof import('expo-file-system');
        docUri = docUri || expoFs.Paths.document.uri;
        cacheUri = cacheUri || expoFs.Paths.cache.uri;
      } catch {
        docUri = docUri || 'file:///beun-documents';
        cacheUri = cacheUri || 'file:///beun-cache';
      }
    }
    this.documentRootUri = docUri.replace(/\/+$/, '');
    this.cacheRootUri = cacheUri.replace(/\/+$/, '');
    this.nativeExcludeFromBackup = options?.nativeExcludeFromBackup;
  }

  private getExpoFs(): typeof import('expo-file-system') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as typeof import('expo-file-system');
  }

  async ensureDirectory(uri: string): Promise<void> {
    try {
      const { Directory } = this.getExpoFs();
      const dir = new Directory(uri);
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
    } catch (error) {
      throw mapFsError(error, 'Uygulama dizini oluşturulamadı.');
    }
  }

  async exists(uri: string): Promise<boolean> {
    try {
      const { Paths } = this.getExpoFs();
      return Paths.info(uri).exists;
    } catch {
      return false;
    }
  }

  async getInfo(uri: string): Promise<FileSystemEntryInfo> {
    try {
      const { Paths, File } = this.getExpoFs();
      const pathInfo = Paths.info(uri);
      if (!pathInfo.exists) {
        return { exists: false, isDirectory: false, size: 0, modificationTimeMs: null };
      }
      if (pathInfo.isDirectory) {
        return { exists: true, isDirectory: true, size: 0, modificationTimeMs: null };
      }
      const file = new File(uri);
      const info = file.info();
      return {
        exists: info.exists,
        isDirectory: false,
        size: info.size ?? 0,
        modificationTimeMs: info.modificationTime ?? null,
      };
    } catch {
      return { exists: false, isDirectory: false, size: 0, modificationTimeMs: null };
    }
  }

  async readText(uri: string): Promise<string> {
    try {
      const { File } = this.getExpoFs();
      return await new File(uri).text();
    } catch (error) {
      throw mapFsError(error, 'Dosya metni okunamadı.');
    }
  }

  async readBytes(uri: string): Promise<Uint8Array> {
    try {
      const { File } = this.getExpoFs();
      return await new File(uri).bytes();
    } catch (error) {
      throw mapFsError(error, 'Dosya verisi okunamadı.');
    }
  }

  async writeText(uri: string, content: string, options?: FileSystemWriteOptions): Promise<void> {
    try {
      const { File } = this.getExpoFs();
      const file = new File(uri);
      if (!file.parentDirectory.exists) {
        file.parentDirectory.create({ intermediates: true, idempotent: true });
      }
      if (!file.exists) {
        file.create({ intermediates: true, overwrite: true });
      }
      await file.write(content, { append: options?.append ?? false });
    } catch (error) {
      throw mapFsError(error, 'Dosya metni yazılamadı.');
    }
  }

  async writeBytes(uri: string, bytes: Uint8Array, options?: FileSystemWriteOptions): Promise<void> {
    try {
      const { File } = this.getExpoFs();
      const file = new File(uri);
      if (!file.parentDirectory.exists) {
        file.parentDirectory.create({ intermediates: true, idempotent: true });
      }
      if (!file.exists) {
        file.create({ intermediates: true, overwrite: true });
      }
      await file.write(bytes, { append: options?.append ?? false });
    } catch (error) {
      throw mapFsError(error, 'Dosya baytları yazılamadı.');
    }
  }

  async move(fromUri: string, toUri: string, options?: FileSystemMoveOptions): Promise<void> {
    try {
      const { File } = this.getExpoFs();
      const source = new File(fromUri);
      const target = new File(toUri);
      if (!target.parentDirectory.exists) {
        target.parentDirectory.create({ intermediates: true, idempotent: true });
      }
      await source.move(target, { overwrite: options?.overwrite ?? true });
    } catch (error) {
      throw mapFsError(error, 'Dosya taşınamadı.');
    }
  }

  async delete(uri: string): Promise<void> {
    try {
      const { Paths, File, Directory } = this.getExpoFs();
      const info = Paths.info(uri);
      if (!info.exists) return;
      if (info.isDirectory) {
        new Directory(uri).delete();
      } else {
        new File(uri).delete();
      }
    } catch (error) {
      throw mapFsError(error, 'Dosya silinemedi.');
    }
  }

  async listDirectory(uri: string): Promise<readonly FileSystemDirEntry[]> {
    try {
      const { Directory, File } = this.getExpoFs();
      const dir = new Directory(uri);
      if (!dir.exists) return [];
      const items = dir.list();
      return items.map((item) => {
        const isDirectory = !(item instanceof File);
        return {
          name: item.name,
          uri: item.uri,
          isDirectory,
          size: isDirectory ? 0 : item.size,
        };
      });
    } catch {
      return [];
    }
  }

  async computeDirectoryBytes(uri: string): Promise<number> {
    const entries = await this.listDirectory(uri);
    let total = 0;
    for (const entry of entries) {
      if (entry.isDirectory) {
        total += await this.computeDirectoryBytes(entry.uri);
      } else {
        total += entry.size;
      }
    }
    return total;
  }

  async getAvailableDiskBytes(): Promise<number | null> {
    try {
      const { Paths } = this.getExpoFs();
      const value = Paths.availableDiskSpace;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  async getTotalDiskBytes(): Promise<number | null> {
    try {
      const { Paths } = this.getExpoFs();
      const value = Paths.totalDiskSpace;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  async setExcludedFromBackup(uri: string, excluded: boolean): Promise<void> {
    const key = normalizeTrackUri(uri);
    if (excluded) {
      this.backupExcludedUris.add(key);
    } else {
      this.backupExcludedUris.delete(key);
    }
    if (this.nativeExcludeFromBackup) {
      await this.nativeExcludeFromBackup(uri, excluded);
    }
  }

  isExcludedFromBackup(uri: string): boolean {
    return this.backupExcludedUris.has(normalizeTrackUri(uri));
  }
}

/**
 * In-memory FileSystemAdapter fallback used on Web or when no disk/native FS is available.
 */
export class MemoryFileSystemAdapter implements FileSystemAdapter {
  readonly documentRootUri = 'mem://beun-documents';
  readonly cacheRootUri = 'mem://beun-cache';
  private readonly files = new Map<string, Uint8Array>();
  private readonly dirs = new Set<string>(['mem://beun-documents', 'mem://beun-cache']);
  private readonly backupExcluded = new Set<string>();

  private norm(uri: string): string {
    return normalizeTrackUri(uri);
  }

  async ensureDirectory(uri: string): Promise<void> {
    this.dirs.add(this.norm(uri));
  }

  async exists(uri: string): Promise<boolean> {
    const k = this.norm(uri);
    return this.dirs.has(k) || this.files.has(k);
  }

  async getInfo(uri: string): Promise<FileSystemEntryInfo> {
    const k = this.norm(uri);
    if (this.dirs.has(k)) {
      return { exists: true, isDirectory: true, size: 0, modificationTimeMs: Date.now() };
    }
    const data = this.files.get(k);
    if (data) {
      return { exists: true, isDirectory: false, size: data.byteLength, modificationTimeMs: Date.now() };
    }
    return { exists: false, isDirectory: false, size: 0, modificationTimeMs: null };
  }

  async readText(uri: string): Promise<string> {
    const bytes = await this.readBytes(uri);
    return new TextDecoder().decode(bytes);
  }

  async readBytes(uri: string): Promise<Uint8Array> {
    const data = this.files.get(this.norm(uri));
    if (!data) {
      throw new AppError({
        code: 'NOT_FOUND',
        messageKey: 'storage.fileNotFound',
        safeMessage: 'Dosya bulunamadı.',
        retryable: false,
        causeCode: 'ENOENT',
      });
    }
    return new Uint8Array(data);
  }

  async writeText(uri: string, content: string, options?: FileSystemWriteOptions): Promise<void> {
    await this.writeBytes(uri, new TextEncoder().encode(content), options);
  }

  async writeBytes(uri: string, bytes: Uint8Array, options?: FileSystemWriteOptions): Promise<void> {
    const k = this.norm(uri);
    if (options?.append && this.files.has(k)) {
      const prev = this.files.get(k)!;
      const merged = new Uint8Array(prev.byteLength + bytes.byteLength);
      merged.set(prev, 0);
      merged.set(bytes, prev.byteLength);
      this.files.set(k, merged);
      return;
    }
    this.files.set(k, new Uint8Array(bytes));
  }

  async move(fromUri: string, toUri: string): Promise<void> {
    const fromKey = this.norm(fromUri);
    const data = this.files.get(fromKey);
    if (!data) {
      throw new AppError({
        code: 'NOT_FOUND',
        messageKey: 'storage.fileNotFound',
        safeMessage: 'Taşınacak dosya bulunamadı.',
        retryable: false,
        causeCode: 'ENOENT',
      });
    }
    this.files.set(this.norm(toUri), data);
    this.files.delete(fromKey);
  }

  async delete(uri: string): Promise<void> {
    const prefix = this.norm(uri);
    this.files.delete(prefix);
    this.dirs.delete(prefix);
    for (const k of [...this.files.keys()]) {
      if (k.startsWith(`${prefix}/`)) this.files.delete(k);
    }
    for (const k of [...this.dirs.keys()]) {
      if (k.startsWith(`${prefix}/`)) this.dirs.delete(k);
    }
  }

  async listDirectory(uri: string): Promise<readonly FileSystemDirEntry[]> {
    const base = this.norm(uri);
    const prefix = `${base}/`;
    const entries = new Map<string, FileSystemDirEntry>();
    for (const [k, data] of this.files.entries()) {
      if (!k.startsWith(prefix)) continue;
      const rest = k.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash === -1) {
        entries.set(rest, { name: rest, uri: k, isDirectory: false, size: data.byteLength });
      } else {
        const dirName = rest.slice(0, slash);
        if (!entries.has(dirName)) {
          entries.set(dirName, { name: dirName, uri: `${base}/${dirName}`, isDirectory: true, size: 0 });
        }
      }
    }
    return [...entries.values()];
  }

  async computeDirectoryBytes(uri: string): Promise<number> {
    const prefix = `${this.norm(uri)}/`;
    let total = 0;
    for (const [k, data] of this.files.entries()) {
      if (k.startsWith(prefix)) total += data.byteLength;
    }
    return total;
  }

  async getAvailableDiskBytes(): Promise<number | null> {
    return null;
  }

  async getTotalDiskBytes(): Promise<number | null> {
    return null;
  }

  async setExcludedFromBackup(uri: string, excluded: boolean): Promise<void> {
    const key = this.norm(uri);
    if (excluded) this.backupExcluded.add(key);
    else this.backupExcluded.delete(key);
  }

  isExcludedFromBackup(uri: string): boolean {
    return this.backupExcluded.has(this.norm(uri));
  }
}
