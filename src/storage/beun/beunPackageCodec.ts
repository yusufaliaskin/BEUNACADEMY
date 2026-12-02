import { AppError, err, ok, type Result } from '@/contracts/errors';
import {
  BEUN_PACKAGE_FORMAT,
  BEUN_PACKAGE_SCHEMA_VERSION,
  BEUN_READER_VERSION,
  type BeunAssetKind,
  type BeunPackageAssetEntry,
  type BeunPackageChecksums,
  type BeunPackageCoursePayload,
  type BeunPackageLessonIndexEntry,
  type BeunPackageLessonPayload,
  type BeunPackageManifest,
  type CourseDetail,
  type CourseId,
  type IsoUtcTimestamp,
  type LessonDetail,
  type LessonId,
  type UserId,
} from '@/contracts/models';
import { toCanonicalJson } from '@/features/assessment/domain/canonicalHash';
import {
  MAX_BEUN_ENTRIES,
  MAX_BEUN_ENTRY_BYTES,
  MAX_BEUN_PACKAGE_BYTES,
  assertSafeBeunEntryPath,
  assertSafeBeunObject,
  assertSafeBeunText,
  buildBeunPackageFileName,
  decodeBase64,
  encodeBase64,
  isReaderVersionSupported,
  sanitizeSlugSegment,
  sha256BytesHex,
  sha256Utf8Hex,
} from './beunSecurity';

export const BEUN_MAGIC_PREFIX = 'BEUN1\n';

export interface BeunArchiveEntry {
  readonly encoding: 'utf8' | 'base64';
  readonly data: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface BeunArchiveEnvelope {
  readonly format: typeof BEUN_PACKAGE_FORMAT;
  readonly schemaVersion: string;
  readonly entries: Readonly<Record<string, BeunArchiveEntry>>;
}

export interface BuildBeunAssetInput {
  readonly id: string;
  readonly path: string;
  readonly kind: BeunAssetKind;
  readonly mimeType: string;
  readonly lessonId: LessonId | null;
  readonly data: Uint8Array;
}

export interface BuildBeunPackageInput {
  readonly packageId: string;
  readonly courseDetail: CourseDetail;
  readonly lessons: readonly LessonDetail[];
  readonly assets?: readonly BuildBeunAssetInput[];
  readonly requiresEnrollment?: boolean;
  readonly allowedAccountId?: UserId | null;
  readonly createdAt?: IsoUtcTimestamp;
  readonly minimumReaderVersion?: string;
}

export interface BuiltBeunPackage {
  readonly fileName: string;
  readonly manifest: BeunPackageManifest;
  readonly checksums: BeunPackageChecksums;
  readonly bytes: Uint8Array;
}

export interface VerifyBeunPackageOptions {
  readonly expectedCourseId?: CourseId;
  readonly accountId?: UserId | null;
  readonly maxPackageBytes?: number;
  readonly maxEntryBytes?: number;
  readonly maxEntries?: number;
  readonly readerVersion?: string;
}

export interface VerifiedBeunPackage {
  readonly manifest: BeunPackageManifest;
  readonly checksums: BeunPackageChecksums;
  readonly coursePayload: BeunPackageCoursePayload;
  readonly lessons: ReadonlyMap<LessonId, BeunPackageLessonPayload>;
  readonly entries: Readonly<Record<string, BeunArchiveEntry>>;
}

function isInspectableTextAsset(entryPath: string, mimeType?: string): boolean {
  const lower = entryPath.toLowerCase();
  const mime = (mimeType ?? '').toLowerCase();
  return (
    lower.endsWith('.json') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('svg') ||
    mime.includes('xml')
  );
}

export function decodeArchiveEntryBytes(entry: BeunArchiveEntry): Uint8Array {
  if (entry.encoding === 'utf8') {
    return new TextEncoder().encode(entry.data);
  }
  return decodeBase64(entry.data);
}

/**
 * Deterministically builds a verified `.beun` offline course package container:
 * - `manifest.json`
 * - `content/course.json`
 * - `content/lesson-<id>.json`
 * - `assets/{images,diagrams,materials}/...`
 * - `integrity/checksums.json`
 */
export function buildBeunPackageBytes(input: BuildBeunPackageInput): BuiltBeunPackage {
  const courseId = input.courseDetail.course.id;
  const contentVersion = Math.max(1, Math.trunc(input.courseDetail.course.contentVersion));
  const createdAt = input.createdAt ?? new Date().toISOString();
  const minimumReaderVersion = input.minimumReaderVersion ?? BEUN_READER_VERSION;

  const entries: Record<string, BeunArchiveEntry> = {};
  const checksumFiles: Record<string, string> = {};

  const putUtf8Entry = (entryPath: string, content: string): { bytes: number; sha256: string } => {
    assertSafeBeunEntryPath(entryPath);
    assertSafeBeunText(content, entryPath);
    const raw = new TextEncoder().encode(content);
    if (raw.byteLength > MAX_BEUN_ENTRY_BYTES) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.entryTooLarge',
        safeMessage: 'Paket girdisi maksimum boyut sınırını aşıyor.',
        retryable: false,
        causeCode: 'BEUN_SIZE_LIMIT',
      });
    }
    const sha = sha256BytesHex(raw);
    entries[entryPath] = {
      encoding: 'utf8',
      data: content,
      bytes: raw.byteLength,
      sha256: sha,
    };
    checksumFiles[entryPath] = sha;
    return { bytes: raw.byteLength, sha256: sha };
  };

  // 1. Course metadata & curriculum
  const coursePayload: BeunPackageCoursePayload = {
    course: input.courseDetail.course,
    outcomes: input.courseDetail.outcomes,
    prerequisites: input.courseDetail.prerequisites,
    targetAudience: input.courseDetail.targetAudience,
    instructorName: input.courseDetail.instructorName,
    instructorTitle: input.courseDetail.instructorTitle,
    modules: input.courseDetail.modules,
  };
  assertSafeBeunObject(coursePayload, 'content/course.json');
  const coursePath = 'content/course.json';
  const courseInfo = putUtf8Entry(coursePath, toCanonicalJson(coursePayload));

  // 2. Lesson payloads (deterministic sort by lessonId)
  const sortedLessons = [...input.lessons].sort((a, b) => a.lesson.id.localeCompare(b.lesson.id));
  const lessonIndex: BeunPackageLessonIndexEntry[] = [];
  for (const lessonDetail of sortedLessons) {
    const lessonPayload: BeunPackageLessonPayload = {
      course: lessonDetail.course,
      module: lessonDetail.module,
      lesson: lessonDetail.lesson,
      blocks: lessonDetail.blocks,
      assets: lessonDetail.assets,
      quiz: lessonDetail.quiz,
      previousLesson: lessonDetail.previousLesson,
      nextLesson: lessonDetail.nextLesson,
    };
    const lessonPath = `content/lesson-${sanitizeSlugSegment(lessonDetail.lesson.id)}.json`;
    assertSafeBeunObject(lessonPayload, lessonPath);
    const info = putUtf8Entry(lessonPath, toCanonicalJson(lessonPayload));
    lessonIndex.push({
      lessonId: lessonDetail.lesson.id,
      moduleId: lessonDetail.module.id,
      path: lessonPath,
      title: lessonDetail.lesson.title,
      type: lessonDetail.lesson.type,
      blocksVersion: lessonDetail.lesson.blocksVersion,
      bytes: info.bytes,
      sha256: info.sha256,
    });
  }

  // 3. Assets (images, diagrams, materials)
  const sortedAssets = [...(input.assets ?? [])].sort((a, b) => a.path.localeCompare(b.path));
  const assetIndex: BeunPackageAssetEntry[] = [];
  for (const asset of sortedAssets) {
    assertSafeBeunEntryPath(asset.path);
    if (
      !asset.path.startsWith('assets/images/') &&
      !asset.path.startsWith('assets/diagrams/') &&
      !asset.path.startsWith('assets/materials/')
    ) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidAssetDirectory',
        safeMessage: 'Varlıklar yalnızca assets/{images,diagrams,materials}/ altında saklanabilir.',
        retryable: false,
        causeCode: 'BEUN_PATH_TRAVERSAL',
      });
    }
    if (asset.data.byteLength > MAX_BEUN_ENTRY_BYTES) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.entryTooLarge',
        safeMessage: 'Varlık boyutu maksimum sınırı aşıyor.',
        retryable: false,
        causeCode: 'BEUN_SIZE_LIMIT',
      });
    }
    if (isInspectableTextAsset(asset.path, asset.mimeType)) {
      assertSafeBeunText(new TextDecoder().decode(asset.data), asset.path);
    }
    const sha = sha256BytesHex(asset.data);
    entries[asset.path] = {
      encoding: 'base64',
      data: encodeBase64(asset.data),
      bytes: asset.data.byteLength,
      sha256: sha,
    };
    checksumFiles[asset.path] = sha;
    assetIndex.push({
      id: asset.id,
      path: asset.path,
      kind: asset.kind,
      mimeType: asset.mimeType,
      bytes: asset.data.byteLength,
      sha256: sha,
      lessonId: asset.lessonId,
    });
  }

  // 4. Integrity checksums
  const checksumsPath = 'integrity/checksums.json';
  const checksums: BeunPackageChecksums = {
    algorithm: 'SHA-256',
    files: checksumFiles,
  };
  const checksumsJson = toCanonicalJson(checksums);
  const checksumsRaw = new TextEncoder().encode(checksumsJson);
  const checksumsSha = sha256BytesHex(checksumsRaw);
  entries[checksumsPath] = {
    encoding: 'utf8',
    data: checksumsJson,
    bytes: checksumsRaw.byteLength,
    sha256: checksumsSha,
  };

  // 5. Manifest + manifestSha256
  const payloadBytes =
    courseInfo.bytes +
    lessonIndex.reduce((sum, l) => sum + l.bytes, 0) +
    assetIndex.reduce((sum, a) => sum + a.bytes, 0) +
    checksumsRaw.byteLength;

  const manifestWithoutHash: Omit<BeunPackageManifest, 'manifestSha256'> = {
    format: BEUN_PACKAGE_FORMAT,
    schemaVersion: BEUN_PACKAGE_SCHEMA_VERSION,
    minimumReaderVersion,
    packageId: input.packageId,
    courseId,
    courseSlug: input.courseDetail.course.slug,
    courseTitle: input.courseDetail.course.title,
    contentVersion,
    createdAt,
    totalBytes: payloadBytes,
    lessonCount: lessonIndex.length,
    assetCount: assetIndex.length,
    requiresEnrollment: input.requiresEnrollment ?? true,
    allowedAccountId: input.allowedAccountId ?? null,
    checksumsPath,
    coursePath,
    lessons: lessonIndex,
    assets: assetIndex,
  };
  const manifestSha256 = sha256Utf8Hex(toCanonicalJson(manifestWithoutHash));
  const manifest: BeunPackageManifest = {
    ...manifestWithoutHash,
    manifestSha256,
  };
  const manifestJson = toCanonicalJson(manifest);
  const manifestRaw = new TextEncoder().encode(manifestJson);
  entries['manifest.json'] = {
    encoding: 'utf8',
    data: manifestJson,
    bytes: manifestRaw.byteLength,
    sha256: sha256BytesHex(manifestRaw),
  };

  const envelope: BeunArchiveEnvelope = {
    format: BEUN_PACKAGE_FORMAT,
    schemaVersion: BEUN_PACKAGE_SCHEMA_VERSION,
    entries,
  };
  const serialized = `${BEUN_MAGIC_PREFIX}${toCanonicalJson(envelope)}`;
  const bytes = new TextEncoder().encode(serialized);

  if (bytes.byteLength > MAX_BEUN_PACKAGE_BYTES) {
    throw new AppError({
      code: 'VALIDATION',
      messageKey: 'beun.packageTooLarge',
      safeMessage: 'Paket boyutu izin verilen maksimum sınırı aşıyor.',
      retryable: false,
      causeCode: 'BEUN_SIZE_LIMIT',
    });
  }

  return {
    fileName: buildBeunPackageFileName(courseId, contentVersion, input.packageId),
    manifest,
    checksums,
    bytes,
  };
}

/**
 * Verifies a raw `.beun` package buffer end-to-end:
 * - Size & entry count limits
 * - Header magic & `format === "BEUN"`
 * - `minimumReaderVersion` compatibility
 * - Path traversal & executable extension rejection on every entry
 * - Forbidden secrets / answer keys / script scan
 * - Per-entry SHA-256 + `integrity/checksums.json` + `manifestSha256`
 * - Optional expectedCourseId & account ownership verification
 */
export function verifyBeunPackageBytes(
  packageBytes: Uint8Array,
  options: VerifyBeunPackageOptions = {},
): Result<VerifiedBeunPackage> {
  const maxPackageBytes = options.maxPackageBytes ?? MAX_BEUN_PACKAGE_BYTES;
  const maxEntryBytes = options.maxEntryBytes ?? MAX_BEUN_ENTRY_BYTES;
  const maxEntries = options.maxEntries ?? MAX_BEUN_ENTRIES;

  if (packageBytes.byteLength === 0 || packageBytes.byteLength > maxPackageBytes) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.sizeLimitExceeded',
        safeMessage: 'Paket boyutu geçersiz veya izin verilen sınırı aşıyor.',
        retryable: false,
        causeCode: 'BEUN_SIZE_LIMIT',
      }),
    );
  }

  const text = new TextDecoder().decode(packageBytes);
  if (!text.startsWith(BEUN_MAGIC_PREFIX)) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidMagic',
        safeMessage: 'Geçersiz .beun paket başlığı.',
        retryable: false,
        causeCode: 'BEUN_INVALID_FORMAT',
      }),
    );
  }

  let envelope: BeunArchiveEnvelope;
  try {
    envelope = JSON.parse(text.slice(BEUN_MAGIC_PREFIX.length)) as BeunArchiveEnvelope;
  } catch {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.corruptJson',
        safeMessage: 'Bozuk .beun paket yapısı.',
        retryable: false,
        causeCode: 'BEUN_CORRUPT_ARCHIVE',
      }),
    );
  }

  if (
    !envelope ||
    envelope.format !== BEUN_PACKAGE_FORMAT ||
    !envelope.entries ||
    typeof envelope.entries !== 'object'
  ) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidFormat',
        safeMessage: 'Paket formatı BEUN değil.',
        retryable: false,
        causeCode: 'BEUN_INVALID_FORMAT',
      }),
    );
  }

  const entryPaths = Object.keys(envelope.entries);
  if (entryPaths.length === 0 || entryPaths.length > maxEntries) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.entryCountLimit',
        safeMessage: 'Paket girdi sayısı izin verilen sınırı aşıyor.',
        retryable: false,
        causeCode: 'BEUN_SIZE_LIMIT',
      }),
    );
  }

  // 1. Path safety check on EVERY entry before reading anything
  try {
    for (const entryPath of entryPaths) {
      assertSafeBeunEntryPath(entryPath);
    }
  } catch (caught) {
    return err(
      caught instanceof AppError
        ? caught
        : new AppError({
            code: 'VALIDATION',
            messageKey: 'beun.pathTraversal',
            safeMessage: 'Paket yolu güvenlik kontrolünden geçemedi.',
            retryable: false,
            causeCode: 'BEUN_PATH_TRAVERSAL',
          }),
    );
  }

  // 2. Parse manifest.json and check format & minimumReaderVersion
  const manifestEntry = envelope.entries['manifest.json'];
  if (!manifestEntry || manifestEntry.encoding !== 'utf8') {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.missingManifest',
        safeMessage: 'Paket manifest.json dosyası eksik.',
        retryable: false,
        causeCode: 'BEUN_MISSING_MANIFEST',
      }),
    );
  }

  let manifest: BeunPackageManifest;
  try {
    manifest = JSON.parse(manifestEntry.data) as BeunPackageManifest;
  } catch {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.corruptManifest',
        safeMessage: 'Paket manifest.json bozuk.',
        retryable: false,
        causeCode: 'BEUN_CORRUPT_ARCHIVE',
      }),
    );
  }

  if (manifest.format !== BEUN_PACKAGE_FORMAT) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidFormat',
        safeMessage: 'Manifest formatı BEUN değil.',
        retryable: false,
        causeCode: 'BEUN_INVALID_FORMAT',
      }),
    );
  }

  if (envelope.schemaVersion !== BEUN_PACKAGE_SCHEMA_VERSION ||
      manifest.schemaVersion !== BEUN_PACKAGE_SCHEMA_VERSION ||
      manifest.schemaVersion !== envelope.schemaVersion ||
      !isReaderVersionSupported(manifest.minimumReaderVersion, options.readerVersion)) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.unsupportedVersion',
        safeMessage: 'Bu paket daha yeni bir uygulama okuyucu sürümü gerektiriyor.',
        retryable: false,
        causeCode: 'BEUN_UNSUPPORTED_VERSION',
      }),
    );
  }

  // 3. Verify manifestSha256
  const { manifestSha256, ...manifestCore } = manifest;
  const computedManifestSha = sha256Utf8Hex(toCanonicalJson(manifestCore));
  if (computedManifestSha !== manifestSha256) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.manifestChecksumMismatch',
        safeMessage: 'Paket manifest özeti uyuşmuyor.',
        retryable: false,
        causeCode: 'BEUN_CHECKSUM_MISMATCH',
      }),
    );
  }

  // 4. Course ID & account ownership verification
  if (options.expectedCourseId && manifest.courseId !== options.expectedCourseId) {
    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'beun.courseMismatch',
        safeMessage: 'Paket farklı bir kursa ait.',
        retryable: false,
        causeCode: 'BEUN_COURSE_MISMATCH',
      }),
    );
  }

  if (
    manifest.allowedAccountId !== null &&
    options.accountId !== undefined &&
    options.accountId !== null &&
    manifest.allowedAccountId !== options.accountId
  ) {
    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'beun.accountForbidden',
        safeMessage: 'Bu çevrimdışı paket aktif kullanıcı hesabına ait değil.',
        retryable: false,
        causeCode: 'BEUN_ACCOUNT_FORBIDDEN',
      }),
    );
  }

  // 5. Verify integrity/checksums.json and every entry's SHA-256, size & forbidden content
  const checksumsEntry = envelope.entries[manifest.checksumsPath];
  if (!checksumsEntry || checksumsEntry.encoding !== 'utf8') {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.missingChecksums',
        safeMessage: 'Paket bütünlük checksum dosyası eksik.',
        retryable: false,
        causeCode: 'BEUN_CHECKSUM_MISMATCH',
      }),
    );
  }

  let checksums: BeunPackageChecksums;
  try {
    checksums = JSON.parse(checksumsEntry.data) as BeunPackageChecksums;
  } catch {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.corruptChecksums',
        safeMessage: 'Paket checksum dosyası bozuk.',
        retryable: false,
        causeCode: 'BEUN_CHECKSUM_MISMATCH',
      }),
    );
  }

  if (checksums.algorithm !== 'SHA-256' || !checksums.files || typeof checksums.files !== 'object') {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidChecksumAlgo',
        safeMessage: 'Desteklenmeyen checksum algoritması.',
        retryable: false,
        causeCode: 'BEUN_CHECKSUM_MISMATCH',
      }),
    );
  }

  try {
    assertSafeBeunObject(manifest, 'manifest.json');

    for (const entryPath of entryPaths) {
      const entry = envelope.entries[entryPath]!;
      const rawBytes = decodeArchiveEntryBytes(entry);
      if (rawBytes.byteLength > maxEntryBytes || rawBytes.byteLength !== entry.bytes) {
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'beun.entrySizeMismatch',
            safeMessage: 'Paket girdi boyutu uyuşmuyor.',
            retryable: false,
            causeCode: 'BEUN_CHECKSUM_MISMATCH',
          }),
        );
      }

      const actualSha = sha256BytesHex(rawBytes);
      if (actualSha !== entry.sha256) {
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'beun.checksumMismatch',
            safeMessage: 'Paket bütünlüğü bozulmuş (SHA-256 uyuşmuyor).',
            retryable: false,
            causeCode: 'BEUN_CHECKSUM_MISMATCH',
            details: { path: entryPath },
          }),
        );
      }

      if (entryPath !== 'manifest.json' && entryPath !== manifest.checksumsPath) {
        const listedSha = checksums.files[entryPath];
        if (!listedSha || listedSha !== actualSha) {
          return err(
            new AppError({
              code: 'VALIDATION',
              messageKey: 'beun.checksumMismatch',
              safeMessage: 'Checksum listesi ile dosya özeti uyuşmuyor.',
              retryable: false,
              causeCode: 'BEUN_CHECKSUM_MISMATCH',
              details: { path: entryPath },
            }),
          );
        }
      }

      if (entry.encoding === 'utf8' || isInspectableTextAsset(entryPath)) {
        const contentText = entry.encoding === 'utf8' ? entry.data : new TextDecoder().decode(rawBytes);
        assertSafeBeunText(contentText, entryPath);
      }
    }

    for (const [listedPath, expectedSha] of Object.entries(checksums.files)) {
      const entry = envelope.entries[listedPath];
      if (!entry || entry.sha256 !== expectedSha) {
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'beun.missingListedEntry',
            safeMessage: 'Checksum listesinde bulunan dosya pakette eksik.',
            retryable: false,
            causeCode: 'BEUN_CHECKSUM_MISMATCH',
          }),
        );
      }
    }

    const courseEntry = envelope.entries[manifest.coursePath];
    if (!courseEntry || courseEntry.encoding !== 'utf8') {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'beun.missingCourse',
          safeMessage: 'Paket kurs verisi eksik.',
          retryable: false,
          causeCode: 'BEUN_CORRUPT_ARCHIVE',
        }),
      );
    }
    const coursePayload = JSON.parse(courseEntry.data) as BeunPackageCoursePayload;
    assertSafeBeunObject(coursePayload, manifest.coursePath);

    const lessons = new Map<LessonId, BeunPackageLessonPayload>();
    for (const lessonIdx of manifest.lessons) {
      const lEntry = envelope.entries[lessonIdx.path];
      if (!lEntry || lEntry.encoding !== 'utf8' || lEntry.sha256 !== lessonIdx.sha256) {
        return err(
          new AppError({
            code: 'VALIDATION',
            messageKey: 'beun.lessonChecksumMismatch',
            safeMessage: 'Ders içeriği bütünlük doğrulamasından geçemedi.',
            retryable: false,
            causeCode: 'BEUN_CHECKSUM_MISMATCH',
          }),
        );
      }
      const lPayload = JSON.parse(lEntry.data) as BeunPackageLessonPayload;
      assertSafeBeunObject(lPayload, lessonIdx.path);
      lessons.set(lessonIdx.lessonId, lPayload);
    }

    return ok({
      manifest,
      checksums,
      coursePayload,
      lessons,
      entries: envelope.entries,
    });
  } catch (caught) {
    if (caught instanceof AppError) {
      return err(caught);
    }
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.corruptPayload',
        safeMessage: 'Paket içeriği doğrulanamadı.',
        retryable: false,
        causeCode: 'BEUN_CORRUPT_ARCHIVE',
      }),
    );
  }
}
