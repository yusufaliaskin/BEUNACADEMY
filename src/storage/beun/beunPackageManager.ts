import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  BeunInstalledPackage,
  CourseDetail,
  CourseId,
  DownloadState,
  IsoUtcTimestamp,
  LessonDetail,
  LessonId,
  UserId,
} from '@/contracts/models';
import type { BeunPackageManagerPort } from '@/contracts/repositories';
import { sanitizeAccountId } from '@/storage/sqlite/accountDbManager';
import type { SqliteDriver } from '@/storage/sqlite/driver';
import type { BeunSandbox } from '@/storage/filesystem/beunSandbox';
import {
  buildBeunPackageBytes,
  decodeArchiveEntryBytes,
  verifyBeunPackageBytes,
  type BuildBeunAssetInput as BeunBuildAssetInput,
  type VerifiedBeunPackage,
} from './beunPackageCodec';
import { assertSafeBeunEntryPath, buildBeunPackageFileName, sanitizeSlugSegment } from './beunSecurity';

export interface BeunPackageManagerOptions {
  readonly sandbox: BeunSandbox;
  readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  readonly now?: () => IsoUtcTimestamp;
}

export interface InstallPackageFromBytesInput {
  readonly accountId: UserId;
  readonly courseId: CourseId;
  readonly packageBytes: Uint8Array;
  readonly etag?: string | null;
  readonly entitlementCheck?: (accountId: UserId, courseId: CourseId) => Promise<Result<boolean>>;
}

export interface InstallPackageFromCourseDataInput {
  readonly accountId: UserId;
  readonly packageId?: string;
  readonly courseDetail: CourseDetail;
  readonly lessons: readonly LessonDetail[];
  readonly assets?: readonly BeunBuildAssetInput[];
  readonly etag?: string | null;
  readonly entitlementCheck?: (accountId: UserId, courseId: CourseId) => Promise<Result<boolean>>;
}

interface BeunPackageRow extends Record<string, unknown> {
  account_id: string;
  course_id: string;
  package_id: string;
  course_slug: string;
  title: string;
  content_version: number;
  remote_version_available: number | null;
  file_name: string;
  local_uri: string;
  manifest_uri: string;
  total_bytes: number;
  lesson_count: number;
  manifest_sha256: string;
  etag: string | null;
  requires_enrollment: number;
  state: DownloadState;
  installed_at: string;
  last_accessed_at: string;
}

function mapPackageRow(row: BeunPackageRow): BeunInstalledPackage {
  return {
    packageId: row.package_id,
    accountId: row.account_id,
    courseId: row.course_id,
    courseSlug: row.course_slug,
    title: row.title,
    contentVersion: row.content_version,
    fileName: row.file_name,
    localUri: row.local_uri,
    manifestUri: row.manifest_uri,
    totalBytes: row.total_bytes,
    lessonCount: row.lesson_count,
    installedAt: row.installed_at,
    lastAccessedAt: row.last_accessed_at,
    manifestSha256: row.manifest_sha256,
    etag: row.etag,
    requiresEnrollment: row.requires_enrollment === 1,
    state: row.state,
    remoteVersionAvailable: row.remote_version_available,
  };
}

/**
 * Manages verified `.beun` offline course packages (L4 cache layer).
 * Enforces strict per-account ownership, entitlement verification, atomic staging -> install,
 * SHA-256 verification on install and read, and local-only deletion preserving remote enrollment/progress.
 */
export class BeunPackageManager implements BeunPackageManagerPort {
  private readonly sandbox: BeunSandbox;
  private readonly getAccountDb: (accountId: UserId) => Promise<SqliteDriver | null>;
  private readonly now: () => IsoUtcTimestamp;

  constructor(options: BeunPackageManagerOptions) {
    this.sandbox = options.sandbox;
    this.getAccountDb = options.getAccountDb;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async requireAccountDb(accountId: UserId): Promise<Result<SqliteDriver>> {
    const db = await this.getAccountDb(accountId);
    if (!db) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'storage.accountDbUnavailable',
          safeMessage: 'Aktif hesap için yerel depolama bulunamadı.',
          retryable: false,
          causeCode: 'ACCOUNT_DB_UNAVAILABLE',
        }),
      );
    }
    return ok(db);
  }

  async installPackageFromBytes(
    input: InstallPackageFromBytesInput,
  ): Promise<Result<BeunInstalledPackage>> {
    await this.sandbox.ensureLayout();

    if (input.entitlementCheck) {
      const entRes = await input.entitlementCheck(input.accountId, input.courseId);
      if (!entRes.ok) return entRes;
      if (!entRes.data) {
        return err(
          new AppError({
            code: 'FORBIDDEN',
            messageKey: 'beun.notEntitled',
            safeMessage: 'Bu kursu çevrimdışı kurmak için yetkiniz bulunmuyor.',
            retryable: false,
            causeCode: 'BEUN_NOT_ENTITLED',
          }),
        );
      }
    }

    const verifiedRes = verifyBeunPackageBytes(input.packageBytes, {
      expectedCourseId: input.courseId,
      accountId: input.accountId,
    });
    if (!verifiedRes.ok) {
      return verifiedRes;
    }

    const dbRes = await this.requireAccountDb(input.accountId);
    if (!dbRes.ok) return dbRes;
    const db = dbRes.data;

    const { manifest } = verifiedRes.data;
    const fileName = buildBeunPackageFileName(
      manifest.courseId,
      manifest.contentVersion,
      manifest.packageId,
    );
    const safeAccount = sanitizeAccountId(input.accountId);
    const scopedPackageFileName = `${safeAccount}__${fileName}`;
    const stagingFileUri = this.sandbox.resolveSafeChild(
      this.sandbox.paths.stagingDir,
      `${scopedPackageFileName}.staging`,
    );
    const finalPackageUri = this.sandbox.resolveSafeChild(
      this.sandbox.paths.packagesDir,
      scopedPackageFileName,
    );
    const manifestFileName = `${safeAccount}__${sanitizeSlugSegment(manifest.courseId)}-v${manifest.contentVersion}-${sanitizeSlugSegment(manifest.packageId)}.manifest.json`;
    const manifestUri = this.sandbox.resolveSafeChild(
      this.sandbox.paths.manifestsDir,
      manifestFileName,
    );

    const existing = await this.getInstalledPackage(input.accountId, input.courseId);
    const nowIso = this.now();

    try {
      // Atomic staging write -> move into Beun/packages
      await this.sandbox.fs.writeBytes(stagingFileUri, input.packageBytes);
      await this.sandbox.fs.move(stagingFileUri, finalPackageUri, { overwrite: true });
      await this.sandbox.fs.writeText(manifestUri, JSON.stringify(manifest, null, 2));

      await db.run(
        `INSERT INTO beun_packages (
           account_id, course_id, package_id, course_slug, title, content_version,
           remote_version_available, file_name, local_uri, manifest_uri, total_bytes,
           lesson_count, manifest_sha256, etag, requires_enrollment, state,
           installed_at, last_accessed_at
         )
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'READY', ?, ?)
         ON CONFLICT(account_id, course_id) DO UPDATE SET
           package_id = excluded.package_id,
           course_slug = excluded.course_slug,
           title = excluded.title,
           content_version = excluded.content_version,
           remote_version_available = NULL,
           file_name = excluded.file_name,
           local_uri = excluded.local_uri,
           manifest_uri = excluded.manifest_uri,
           total_bytes = excluded.total_bytes,
           lesson_count = excluded.lesson_count,
           manifest_sha256 = excluded.manifest_sha256,
           etag = excluded.etag,
           requires_enrollment = excluded.requires_enrollment,
           state = 'READY',
           installed_at = excluded.installed_at,
           last_accessed_at = excluded.last_accessed_at`,
        [
          input.accountId,
          manifest.courseId,
          manifest.packageId,
          manifest.courseSlug,
          manifest.courseTitle,
          manifest.contentVersion,
          fileName,
          finalPackageUri,
          manifestUri,
          input.packageBytes.byteLength,
          manifest.lessonCount,
          manifest.manifestSha256,
          input.etag ?? null,
          manifest.requiresEnrollment ? 1 : 0,
          nowIso,
          nowIso,
        ],
      );

      // Clean superseded local package file if filename changed
      if (existing && existing.localUri !== finalPackageUri) {
        await this.sandbox.fs.delete(existing.localUri);
      }
      if (existing && existing.manifestUri !== manifestUri) {
        await this.sandbox.fs.delete(existing.manifestUri);
      }

      const installed = await this.getInstalledPackage(input.accountId, input.courseId);
      if (!installed) {
        return err(
          new AppError({
            code: 'UNKNOWN',
            messageKey: 'beun.installPersistFailed',
            safeMessage: 'Paket kaydı doğrulanamadı.',
            retryable: false,
          }),
        );
      }
      return ok(installed);
    } catch (caught) {
      await this.sandbox.fs.delete(stagingFileUri).catch(() => undefined);
      if (caught instanceof AppError) return err(caught);
      return err(
        new AppError({
          code: 'UNKNOWN',
          messageKey: 'beun.installFailed',
          safeMessage: 'Çevrimdışı kurs paketi kurulamadı.',
          retryable: false,
          details: { reason: caught instanceof Error ? caught.message.slice(0, 120) : 'unknown' },
        }),
      );
    }
  }

  async installPackageFromCourseData(
    input: InstallPackageFromCourseDataInput,
  ): Promise<Result<BeunInstalledPackage>> {
    try {
      const packageId =
        input.packageId ??
        `pkg-${sanitizeSlugSegment(input.courseDetail.course.id)}-v${input.courseDetail.course.contentVersion}`;
      const built = buildBeunPackageBytes({
        packageId,
        courseDetail: input.courseDetail,
        lessons: input.lessons,
        assets: input.assets,
        allowedAccountId: input.accountId,
        requiresEnrollment: true,
        createdAt: this.now(),
      });
      return this.installPackageFromBytes({
        accountId: input.accountId,
        courseId: input.courseDetail.course.id,
        packageBytes: built.bytes,
        etag: input.etag ?? null,
        entitlementCheck: input.entitlementCheck,
      });
    } catch (caught) {
      if (caught instanceof AppError) return err(caught);
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'beun.buildFailed',
          safeMessage: 'Çevrimdışı kurs paketi oluşturulamadı.',
          retryable: false,
        }),
      );
    }
  }

  async listInstalledPackages(accountId: UserId): Promise<readonly BeunInstalledPackage[]> {
    const db = await this.getAccountDb(accountId);
    if (!db) return [];
    const rows = await db.all<BeunPackageRow>(
      'SELECT * FROM beun_packages WHERE account_id = ? ORDER BY installed_at DESC',
      [accountId],
    );
    return rows.map(mapPackageRow);
  }

  async getInstalledPackage(
    accountId: UserId,
    courseId: CourseId,
  ): Promise<BeunInstalledPackage | null> {
    const db = await this.getAccountDb(accountId);
    if (!db) return null;
    const row = await db.get<BeunPackageRow>(
      'SELECT * FROM beun_packages WHERE account_id = ? AND course_id = ?',
      [accountId, courseId],
    );
    return row ? mapPackageRow(row) : null;
  }

  private async findInstalledPackageByIdOrSlug(
    accountId: UserId,
    courseIdOrSlug: string,
  ): Promise<BeunInstalledPackage | null> {
    const db = await this.getAccountDb(accountId);
    if (!db) return null;
    const row = await db.get<BeunPackageRow>(
      'SELECT * FROM beun_packages WHERE account_id = ? AND (course_id = ? OR course_slug = ?)',
      [accountId, courseIdOrSlug, courseIdOrSlug],
    );
    return row ? mapPackageRow(row) : null;
  }

  private async loadAndVerifyInstalled(
    accountId: UserId,
    pkg: BeunInstalledPackage,
  ): Promise<Result<VerifiedBeunPackage>> {
    if (pkg.accountId !== accountId) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'beun.accountForbidden',
          safeMessage: 'Bu pakete erişim yetkiniz bulunmuyor.',
          retryable: false,
          causeCode: 'BEUN_ACCOUNT_FORBIDDEN',
        }),
      );
    }

    if (!(await this.sandbox.fs.exists(pkg.localUri))) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.packageFileMissing',
          safeMessage: 'Çevrimdışı kurs paketi cihazda bulunamadı.',
          retryable: false,
          causeCode: 'PACKAGE_FILE_MISSING',
        }),
      );
    }

    const bytes = await this.sandbox.fs.readBytes(pkg.localUri);
    const verified = verifyBeunPackageBytes(bytes, {
      expectedCourseId: pkg.courseId,
      accountId,
    });
    if (!verified.ok) {
      return verified;
    }

    if (verified.data.manifest.manifestSha256 !== pkg.manifestSha256) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'beun.checksumMismatch',
          safeMessage: 'Yerel kurs paketi imzası kayıtlı indeks ile uyuşmuyor.',
          retryable: false,
          causeCode: 'BEUN_CHECKSUM_MISMATCH',
        }),
      );
    }

    const db = await this.getAccountDb(accountId);
    if (db) {
      await db.run(
        'UPDATE beun_packages SET last_accessed_at = ? WHERE account_id = ? AND course_id = ?',
        [this.now(), accountId, pkg.courseId],
      );
    }

    return verified;
  }

  async readCourseDetail(accountId: UserId, courseIdOrSlug: string): Promise<Result<CourseDetail>> {
    const pkg = await this.findInstalledPackageByIdOrSlug(accountId, courseIdOrSlug);
    if (!pkg) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.packageNotInstalled',
          safeMessage: 'Bu kurs için çevrimdışı paket bulunamadı.',
          retryable: false,
          causeCode: 'BEUN_PACKAGE_NOT_FOUND',
        }),
      );
    }

    const verified = await this.loadAndVerifyInstalled(accountId, pkg);
    if (!verified.ok) return verified;

    const { coursePayload } = verified.data;
    return ok({
      course: coursePayload.course,
      outcomes: coursePayload.outcomes,
      prerequisites: coursePayload.prerequisites,
      targetAudience: coursePayload.targetAudience,
      instructorName: coursePayload.instructorName,
      instructorTitle: coursePayload.instructorTitle,
      modules: coursePayload.modules,
      enrollment: {
        id: `offline-enrollment-${pkg.packageId}`,
        profileId: accountId,
        courseId: coursePayload.course.id,
        enrolledAt: pkg.installedAt,
        completedAt: null,
      },
      progress: null,
      completedLessonIds: [],
      bookmarked: false,
    });
  }

  async readLessonDetail(
    accountId: UserId,
    courseId: CourseId,
    lessonId: LessonId,
  ): Promise<Result<LessonDetail>> {
    const pkg = await this.findInstalledPackageByIdOrSlug(accountId, courseId);
    if (!pkg) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.packageNotInstalled',
          safeMessage: 'Bu ders için çevrimdışı paket bulunamadı.',
          retryable: false,
          causeCode: 'BEUN_PACKAGE_NOT_FOUND',
        }),
      );
    }

    const verified = await this.loadAndVerifyInstalled(accountId, pkg);
    if (!verified.ok) return verified;

    const lessonPayload = verified.data.lessons.get(lessonId);
    if (!lessonPayload) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.lessonNotInPackage',
          safeMessage: 'Ders çevrimdışı pakette bulunamadı.',
          retryable: false,
          causeCode: 'BEUN_LESSON_NOT_FOUND',
        }),
      );
    }

    return ok({
      course: lessonPayload.course,
      module: lessonPayload.module,
      lesson: lessonPayload.lesson,
      blocks: lessonPayload.blocks,
      assets: lessonPayload.assets,
      progress: null,
      enrollment: {
        id: `offline-enrollment-${pkg.packageId}`,
        profileId: accountId,
        courseId: lessonPayload.course.id,
        enrolledAt: pkg.installedAt,
        completedAt: null,
      },
      quiz: lessonPayload.quiz,
      previousLesson: lessonPayload.previousLesson,
      nextLesson: lessonPayload.nextLesson,
    });
  }

  async readAsset(
    accountId: UserId,
    courseId: CourseId,
    assetPath: string,
  ): Promise<Result<Uint8Array>> {
    try {
      assertSafeBeunEntryPath(assetPath);
    } catch (caught) {
      return err(
        caught instanceof AppError
          ? caught
          : new AppError({
              code: 'VALIDATION',
              messageKey: 'beun.pathTraversal',
              safeMessage: 'Geçersiz varlık yolu.',
              retryable: false,
              causeCode: 'BEUN_PATH_TRAVERSAL',
            }),
      );
    }

    const pkg = await this.findInstalledPackageByIdOrSlug(accountId, courseId);
    if (!pkg) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.packageNotInstalled',
          safeMessage: 'Çevrimdışı kurs paketi bulunamadı.',
          retryable: false,
          causeCode: 'BEUN_PACKAGE_NOT_FOUND',
        }),
      );
    }

    const verified = await this.loadAndVerifyInstalled(accountId, pkg);
    if (!verified.ok) return verified;

    const assetEntry = verified.data.entries[assetPath];
    if (!assetEntry || !verified.data.manifest.assets.some((asset) => asset.path === assetPath)) {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'beun.assetNotFound',
          safeMessage: 'Varlık çevrimdışı pakette bulunamadı.',
          retryable: false,
          causeCode: 'BEUN_ASSET_NOT_FOUND',
        }),
      );
    }

    return ok(decodeArchiveEntryBytes(assetEntry));
  }

  /**
   * Deletes ONLY the local `.beun` package, manifest file, and local `beun_packages` index.
   * NEVER deletes remote Supabase course enrollments, progress, or local user notes/outbox!
   */
  async deleteCoursePackage(accountId: UserId, courseId: CourseId): Promise<Result<void>> {
    const dbRes = await this.requireAccountDb(accountId);
    if (!dbRes.ok) return dbRes;
    const db = dbRes.data;

    const existing = await this.getInstalledPackage(accountId, courseId);
    if (existing) {
      await this.sandbox.fs.delete(existing.localUri);
      await this.sandbox.fs.delete(existing.manifestUri);
    }

    await db.run('DELETE FROM beun_packages WHERE account_id = ? AND course_id = ?', [
      accountId,
      courseId,
    ]);
    return ok(undefined);
  }

  async markPackageState(
    accountId: UserId,
    courseId: CourseId,
    state: DownloadState,
    remoteVersionAvailable?: number | null,
  ): Promise<void> {
    const db = await this.getAccountDb(accountId);
    if (!db) return;
    await db.run(
      `UPDATE beun_packages
       SET state = ?, remote_version_available = COALESCE(?, remote_version_available)
       WHERE account_id = ? AND course_id = ?`,
      [state, remoteVersionAvailable ?? null, accountId, courseId],
    );
  }

  clearMemoryCacheForAccount(_accountId: UserId): void {
    // Packages are verified directly from scoped SQLite + FileSystem on read;
    // hook kept for explicit lifecycle isolation on account transitions.
  }
}
