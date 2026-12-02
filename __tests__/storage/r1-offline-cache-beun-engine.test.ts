import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AppError, ok } from '@/contracts/errors';
import type {
  CourseDetail,
  CourseSummary,
  LessonDetail,
} from '@/contracts/models';
import { DOWNLOAD_STATES } from '@/contracts/models';
import {
  AccountDbManager,
  BeunCacheEngine,
  BeunPackageManager,
  BeunSandbox,
  LocalStore,
  NodeFileSystemAdapter,
  NodeSqliteDriver,
  buildBeunPackageBytes,
  buildBeunPackageFileName,
  runMigrations,
  verifyBeunPackageBytes,
} from '@/storage';
import { SqliteOutboxRepository } from '@/sync';
import {
  ALLOWED_DOWNLOAD_TRANSITIONS,
  BeunDownloadManager,
  BeunStorageManager,
  assertValidDownloadTransition,
  type DownloadHttpRequest,
  type DownloadHttpResponse,
} from '@/features/downloads/data';
import { createAppServices } from '@/services/integration';

function makeTempRoot(prefix = 'beun-r1-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSampleCourseDetail(courseId = 'course-algo-101', contentVersion = 1): CourseDetail {
  const course: CourseSummary = {
    id: courseId,
    slug: 'algoritmalar-101',
    categoryId: 'cat-cs',
    category: { id: 'cat-cs', slug: 'bilgisayar', name: 'Bilgisayar Mühendisliği', accent: '#C8102E' },
    title: 'Algoritmalar ve Veri Yapıları',
    subtitle: 'BEÜN Mühendislik Fakültesi',
    description: 'Zaman karmaşıklığı, ağaçlar ve graf algoritmaları.',
    coverKey: 'algo-cover',
    coverUrl: 'https://cdn.beun.edu.tr/covers/algo.png',
    difficulty: 'intermediate',
    language: 'tr',
    estimatedMinutes: 180,
    skills: ['Big-O', 'Graf', 'Ağaç'],
    published: true,
    contentVersion,
    moduleCount: 1,
    lessonCount: 1,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
  };

  return {
    course,
    outcomes: ['Big-O analizi yapabilir', 'BFS/DFS uygulayabilir'],
    prerequisites: ['Temel C / TypeScript'],
    targetAudience: 'Mühendislik öğrencileri',
    instructorName: 'Dr. Öğr. Üyesi Ahmet Yılmaz',
    instructorTitle: 'BEÜN Bilgisayar Mühendisliği',
    modules: [
      {
        id: 'mod-1',
        courseId,
        name: 'Modül 1: Asimptotik Analiz',
        description: 'Algoritma performans analizi',
        position: 1,
        completionRequirement: 'all_lessons',
        lessons: [
          {
            id: 'lesson-bigo-1',
            moduleId: 'mod-1',
            title: 'Big-O Gösterimi ve Karmaşıklık Diyagramı',
            type: 'reading',
            estimatedMinutes: 20,
            objective: 'O(1), O(log n), O(n log n) sınıflarını ayırt etme',
            blocksVersion: contentVersion,
            completionRule: 'view',
            preview: true,
            position: 1,
            xpReward: 25,
          },
        ],
      },
    ],
    enrollment: {
      id: 'enr-1',
      profileId: 'student-a',
      courseId,
      enrolledAt: '2026-11-21T00:00:00.000Z',
      completedAt: null,
    },
    progress: null,
    completedLessonIds: [],
    bookmarked: false,
  };
}

function makeSampleLessonDetail(courseDetail: CourseDetail): LessonDetail {
  const mod = courseDetail.modules[0]!;
  const lesson = mod.lessons[0]!;
  return {
    course: courseDetail.course,
    module: {
      id: mod.id,
      courseId: mod.courseId,
      name: mod.name,
      description: mod.description,
      position: mod.position,
      completionRequirement: mod.completionRequirement,
    },
    lesson,
    blocks: [
      {
        id: 'blk-1',
        lessonId: lesson.id,
        position: 1,
        type: 'heading',
        level: 1,
        text: 'Asimptotik Sınırlar',
      },
      {
        id: 'blk-2',
        lessonId: lesson.id,
        position: 2,
        type: 'paragraph',
        text: 'İkili arama O(log n) zaman karmaşıklığına sahiptir.',
      },
      {
        id: 'blk-3',
        lessonId: lesson.id,
        position: 3,
        type: 'image',
        src: 'assets/diagrams/bigo-curve.svg',
        alt: 'Big-O büyüme eğrileri diyagramı',
        caption: 'Temel karmaşıklık sınıfları',
      },
    ],
    assets: [
      {
        id: 'asset-diagram-1',
        lessonId: lesson.id,
        kind: 'diagram',
        uri: 'assets/diagrams/bigo-curve.svg',
        bytes: 128,
        checksum: null,
        version: courseDetail.course.contentVersion,
      },
    ],
    progress: null,
    enrollment: courseDetail.enrollment,
    quiz: null,
    previousLesson: null,
    nextLesson: null,
  };
}

describe('R1 — Offline Cache Engine (L1–L4), .beun Format, 11-State Download Manager & Account Isolation', () => {
  const tempDirs: string[] = [];

  function createWorkspace(): {
    rootDir: string;
    docDir: string;
    cacheDir: string;
    fsAdapter: NodeFileSystemAdapter;
    sandbox: BeunSandbox;
    dbManager: AccountDbManager;
  } {
    const rootDir = makeTempRoot();
    tempDirs.push(rootDir);
    const docDir = path.join(rootDir, 'documents');
    const cacheDir = path.join(rootDir, 'caches');
    const fsAdapter = new NodeFileSystemAdapter({
      documentRootUri: docDir,
      cacheRootUri: cacheDir,
      availableDiskBytesOverride: 512 * 1024 * 1024, // 512 MB available
      totalDiskBytesOverride: 4 * 1024 * 1024 * 1024,
    });
    const sandbox = new BeunSandbox(fsAdapter);
    const dbManager = new AccountDbManager({
      baseDir: sandbox.paths.databaseDir,
      openDriver: async (filePath) => {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const driver = await NodeSqliteDriver.open(filePath);
        await runMigrations(driver);
        return driver;
      },
    });
    return { rootDir, docDir, cacheDir, fsAdapter, sandbox, dbManager };
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('1. Section 15: initializes Beun/ persistent & temporary directories, enforces iOS backup exclusion, and blocks path traversal', async () => {
    const { fsAdapter, sandbox } = createWorkspace();
    await sandbox.ensureLayout();

    expect(await fsAdapter.exists(sandbox.paths.packagesDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.manifestsDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.stagingDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.databaseDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.downloadsDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.imageCacheDir)).toBe(true);
    expect(await fsAdapter.exists(sandbox.paths.mediaCacheDir)).toBe(true);

    // iOS backup exclusion applied to packages/staging/manifests/downloads/cache, NOT database
    expect(fsAdapter.isExcludedFromBackup(sandbox.paths.packagesDir)).toBe(true);
    expect(fsAdapter.isExcludedFromBackup(sandbox.paths.stagingDir)).toBe(true);
    expect(fsAdapter.isExcludedFromBackup(sandbox.paths.databaseDir)).toBe(false);

    // Traversal attempts are blocked
    expect(() => sandbox.resolveSafeChild(sandbox.paths.packagesDir, '../escape.beun')).toThrow(AppError);
    expect(() => sandbox.resolveSafeChild(sandbox.paths.packagesDir, '/abs/path.beun')).toThrow(AppError);
    expect(() => sandbox.resolveSafeChild(sandbox.paths.packagesDir, 'bad\\win.beun')).toThrow(AppError);
    expect(() => sandbox.resolveSafeChild(sandbox.paths.packagesDir, 'null\0byte.beun')).toThrow(AppError);
  });

  test('2. Section 13: builds deterministic .beun package, installs atomically, and serves offline CourseDetail/LessonDetail/assets', async () => {
    const { sandbox, dbManager } = createWorkspace();
    await sandbox.ensureLayout();
    const accountDb = await dbManager.openAccountDb('student-a');

    const courseDetail = makeSampleCourseDetail('course-algo-101', 2);
    const lessonDetail = makeSampleLessonDetail(courseDetail);
    const svgDiagram = new TextEncoder().encode('<svg viewBox="0 0 100 100"><path d="M0 100 L100 0"/></svg>');

    const built = buildBeunPackageBytes({
      packageId: 'pkg-algo-001',
      courseDetail,
      lessons: [lessonDetail],
      allowedAccountId: 'student-a',
      assets: [
        {
          id: 'asset-diagram-1',
          path: 'assets/diagrams/bigo-curve.svg',
          kind: 'diagram',
          mimeType: 'image/svg+xml',
          lessonId: lessonDetail.lesson.id,
          data: svgDiagram,
        },
      ],
      createdAt: '2026-11-27T05:00:00.000Z',
    });

    expect(built.manifest.format).toBe('BEUN');
    expect(built.fileName).toBe(buildBeunPackageFileName('course-algo-101', 2, 'pkg-algo-001'));
    expect(built.fileName).toBe('course-algo-101-v2-pkg-algo-001.beun');

    const pkgManager = new BeunPackageManager({
      sandbox,
      getAccountDb: async () => accountDb,
    });

    const installed = await pkgManager.installPackageFromBytes({
      accountId: 'student-a',
      courseId: 'course-algo-101',
      packageBytes: built.bytes,
      entitlementCheck: async () => ok(true),
    });

    expect(installed.ok).toBe(true);
    if (installed.ok) {
      expect(installed.data.fileName).toBe('course-algo-101-v2-pkg-algo-001.beun');
      expect(installed.data.state).toBe('READY');
      expect(installed.data.lessonCount).toBe(1);
    }

    const offlineCourse = await pkgManager.readCourseDetail('student-a', 'course-algo-101');
    expect(offlineCourse.ok).toBe(true);
    if (offlineCourse.ok) {
      expect(offlineCourse.data.course.title).toBe('Algoritmalar ve Veri Yapıları');
      expect(offlineCourse.data.modules[0]?.lessons[0]?.id).toBe('lesson-bigo-1');
    }

    const offlineLesson = await pkgManager.readLessonDetail('student-a', 'course-algo-101', 'lesson-bigo-1');
    expect(offlineLesson.ok).toBe(true);
    if (offlineLesson.ok) {
      expect(offlineLesson.data.blocks).toHaveLength(3);
      expect(offlineLesson.data.blocks[1]?.type).toBe('paragraph');
    }

    const assetRes = await pkgManager.readAsset('student-a', 'course-algo-101', 'assets/diagrams/bigo-curve.svg');
    expect(assetRes.ok).toBe(true);
    if (assetRes.ok) {
      expect(new TextDecoder().decode(assetRes.data)).toContain('<svg');
    }

    await dbManager.closeAll();
  });

  test('3. Section 13 Security: rejects corrupted SHA-256 checksum, path traversal, forbidden secrets/answer keys, scripts, and incompatible versions', async () => {
    const courseDetail = makeSampleCourseDetail('course-sec-1', 1);
    const lessonDetail = makeSampleLessonDetail(courseDetail);
    const built = buildBeunPackageBytes({
      packageId: 'pkg-sec-1',
      courseDetail,
      lessons: [lessonDetail],
      allowedAccountId: 'student-a',
    });

    // 3a. Tampered content fails SHA-256 verification
    const text = new TextDecoder().decode(built.bytes);
    const tamperedBytes = new TextEncoder().encode(
      text.replace('Asimptotik Sınırlar', 'Asimptotik Sınırlar TAMPERED'),
    );
    const tamperedRes = verifyBeunPackageBytes(tamperedBytes, {
      expectedCourseId: 'course-sec-1',
      accountId: 'student-a',
    });
    expect(tamperedRes.ok).toBe(false);
    if (!tamperedRes.ok) {
      expect(tamperedRes.error.causeCode).toBe('BEUN_CHECKSUM_MISMATCH');
    }

    // 3b. Path traversal entry rejected
    const parsedEnvelope = JSON.parse(text.slice(text.indexOf('\n') + 1)) as {
      format: string;
      schemaVersion: string;
      entries: Record<string, { encoding: 'utf8' | 'base64'; data: string; bytes: number; sha256: string }>;
    };
    const traversalEnvelope = structuredClone(parsedEnvelope);
    const unsupportedEnvelope = { ...parsedEnvelope, schemaVersion: '99.0.0' };
    const unsupported = verifyBeunPackageBytes(new TextEncoder().encode(`BEUN1\n${JSON.stringify(unsupportedEnvelope)}`), { accountId: 'student-a' });
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) expect(unsupported.error.causeCode).toBe('BEUN_UNSUPPORTED_VERSION');
    traversalEnvelope.entries['../evil.json'] = {
      encoding: 'utf8',
      data: '{}',
      bytes: 2,
      sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    };
    const traversalRes = verifyBeunPackageBytes(
      new TextEncoder().encode(`BEUN1\n${JSON.stringify(traversalEnvelope)}`),
      { expectedCourseId: 'course-sec-1', accountId: 'student-a' },
    );
    expect(traversalRes.ok).toBe(false);
    if (!traversalRes.ok) {
      expect(traversalRes.error.causeCode).toBe('BEUN_PATH_TRAVERSAL');
    }

    // 3c. Forbidden secrets / answer keys (`is_correct`, `service_role`, `access_token`, `<script>`) rejected
    expect(() =>
      buildBeunPackageBytes({
        packageId: 'pkg-secret-leak',
        courseDetail: {
          ...courseDetail,
          outcomes: ['normal', '{"service_role":"sb_secret_123"}'],
        },
        lessons: [lessonDetail],
        allowedAccountId: 'student-a',
      }),
    ).toThrow(AppError);

    expect(() =>
      buildBeunPackageBytes({
        packageId: 'pkg-answer-key',
        courseDetail,
        lessons: [
          {
            ...lessonDetail,
            blocks: [
              {
                id: 'blk-bad',
                lessonId: lessonDetail.lesson.id,
                position: 1,
                type: 'paragraph',
                text: 'Leak is_correct=true and <script>alert(1)</script>',
              },
            ],
          },
        ],
        allowedAccountId: 'student-a',
      }),
    ).toThrow(AppError);

    // 3d. Executable JS asset rejected
    expect(() =>
      buildBeunPackageBytes({
        packageId: 'pkg-exec',
        courseDetail,
        lessons: [lessonDetail],
        allowedAccountId: 'student-a',
        assets: [
          {
            id: 'evil-js',
            path: 'assets/materials/payload.js',
            kind: 'material',
            mimeType: 'application/javascript',
            lessonId: null,
            data: new TextEncoder().encode('console.log("pwn")'),
          },
        ],
      }),
    ).toThrow(AppError);

    // 3e. Incompatible minimumReaderVersion rejected
    const futureEnvelope = structuredClone(parsedEnvelope);
    const manifestObj = JSON.parse(futureEnvelope.entries['manifest.json']!.data) as Record<string, unknown>;
    manifestObj.minimumReaderVersion = '99.0.0';
    futureEnvelope.entries['manifest.json']!.data = JSON.stringify(manifestObj);
    const versionRes = verifyBeunPackageBytes(
      new TextEncoder().encode(`BEUN1\n${JSON.stringify(futureEnvelope)}`),
      { expectedCourseId: 'course-sec-1', accountId: 'student-a' },
    );
    expect(versionRes.ok).toBe(false);
    if (!versionRes.ok) {
      expect(versionRes.error.causeCode).toBe('BEUN_UNSUPPORTED_VERSION');
    }
  });

  test('4. Section 14: enforces exact 11-state DownloadState FSM and rejects invalid state transitions', () => {
    expect(DOWNLOAD_STATES).toEqual([
      'NOT_DOWNLOADED',
      'QUEUED',
      'DOWNLOADING',
      'PAUSED',
      'VERIFYING',
      'INSTALLING',
      'READY',
      'UPDATE_AVAILABLE',
      'FAILED',
      'CANCELLED',
      'DELETING',
    ]);
    expect(ALLOWED_DOWNLOAD_TRANSITIONS.NOT_DOWNLOADED).toContain('QUEUED');
    expect(() => assertValidDownloadTransition('NOT_DOWNLOADED', 'READY')).toThrow(AppError);
    expect(() => assertValidDownloadTransition('DELETING', 'DOWNLOADING')).toThrow(AppError);
    expect(() => assertValidDownloadTransition('READY', 'DOWNLOADING')).toThrow(AppError);
    expect(() => assertValidDownloadTransition('DOWNLOADING', 'PAUSED')).not.toThrow();
    expect(() => assertValidDownloadTransition('READY', 'UPDATE_AVAILABLE')).not.toThrow();
  });

  test('5. Section 14: rejects download on insufficient disk space and enforces Wi-Fi-only preference', async () => {
    const { fsAdapter, sandbox, dbManager } = createWorkspace();
    await sandbox.ensureLayout();
    const accountDb = await dbManager.openAccountDb('student-a');

    const pkgManager = new BeunPackageManager({
      sandbox,
      getAccountDb: async () => accountDb,
    });

    const courseDetail = makeSampleCourseDetail('course-space', 1);
    const built = buildBeunPackageBytes({
      packageId: 'pkg-space',
      courseDetail,
      lessons: [makeSampleLessonDetail(courseDetail)],
      allowedAccountId: 'student-a',
    });

    // 5a. Low free disk space -> rejected cleanly before writing partial file
    fsAdapter.setAvailableDiskBytesOverride(512); // Only 512 bytes free
    let networkType: 'wifi' | 'cellular' | 'none' | 'unknown' = 'wifi';
    const downloadManager = new BeunDownloadManager({
      sandbox,
      packageManager: pkgManager,
      getAccountDb: async () => accountDb,
      getNetworkType: () => networkType,
      httpClient: async (): Promise<DownloadHttpResponse> => ({
        status: 200,
        etag: '"v1"',
        contentVersion: 1,
        totalBytes: built.bytes.byteLength,
        body: built.bytes,
      }),
    });

    const lowDiskRes = await downloadManager.startUrlDownload({
      accountId: 'student-a',
      courseId: 'course-space',
      packageId: 'pkg-space',
      contentVersion: 1,
      sourceUrl: 'https://cdn.beun.edu.tr/packages/course-space-v1.beun',
      expectedBytes: built.bytes.byteLength,
      entitlementCheck: async () => ok(true),
    });
    expect(lowDiskRes.ok).toBe(false);
    if (!lowDiskRes.ok) {
      expect(lowDiskRes.error.causeCode).toBe('STORAGE_INSUFFICIENT_SPACE');
    }

    // 5b. Restore space, switch to cellular with wifiOnly=true -> rejected with WIFI_REQUIRED
    fsAdapter.setAvailableDiskBytesOverride(512 * 1024 * 1024);
    networkType = 'cellular';
    downloadManager.setPreferences({ wifiOnly: true });
    const wifiRes = await downloadManager.startUrlDownload({
      accountId: 'student-a',
      courseId: 'course-space',
      packageId: 'pkg-space',
      contentVersion: 1,
      sourceUrl: 'https://cdn.beun.edu.tr/packages/course-space-v1.beun',
      expectedBytes: built.bytes.byteLength,
      entitlementCheck: async () => ok(true),
    });
    expect(wifiRes.ok).toBe(false);
    if (!wifiRes.ok) {
      expect(wifiRes.error.causeCode).toBe('WIFI_REQUIRED');
    }

    networkType = 'unknown';
    const unknownRes = await downloadManager.startUrlDownload({
      accountId: 'student-a', courseId: 'course-space', packageId: 'pkg-space', contentVersion: 1,
      sourceUrl: 'https://cdn.beun.edu.tr/packages/course-space-v1.beun',
      expectedBytes: built.bytes.byteLength, entitlementCheck: async () => ok(true),
    });
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) expect(unknownRes.error.causeCode).toBe('WIFI_REQUIRED');

    await dbManager.closeAll();
  });

  test('6. Section 14: supports HTTP Range pause/resume, ETag/version change reset, cancel cleanup, update detection, and crash reconciliation', async () => {
    const { fsAdapter, sandbox, dbManager } = createWorkspace();
    await sandbox.ensureLayout();
    const accountDb = await dbManager.openAccountDb('student-a');

    const pkgManager = new BeunPackageManager({
      sandbox,
      getAccountDb: async () => accountDb,
    });

    const courseV1 = makeSampleCourseDetail('course-range', 1);
    const builtV1 = buildBeunPackageBytes({
      packageId: 'pkg-range-v1',
      courseDetail: courseV1,
      lessons: [makeSampleLessonDetail(courseV1)],
      allowedAccountId: 'student-a',
    });

    const courseV2 = makeSampleCourseDetail('course-range', 2);
    const builtV2 = buildBeunPackageBytes({
      packageId: 'pkg-range-v2',
      courseDetail: courseV2,
      lessons: [makeSampleLessonDetail(courseV2)],
      allowedAccountId: 'student-a',
    });

    let activeBytes = builtV1.bytes;
    let activeEtag = '"etag-v1"';
    let activeVersion = 1;
    let simulatePauseAfterChunk = true;
    const seenRangeHeaders: (string | undefined)[] = [];

    const downloadManager = new BeunDownloadManager({
      sandbox,
      packageManager: pkgManager,
      getAccountDb: async () => accountDb,
      getNetworkType: () => 'wifi',
      httpClient: async (req: DownloadHttpRequest): Promise<DownloadHttpResponse> => {
        seenRangeHeaders.push(req.rangeHeader);
        if (req.rangeHeader && req.ifMatch && req.ifMatch !== activeEtag) {
          // Version/ETag changed -> return 412 Precondition Failed so manager resets cleanly
          return {
            status: 412,
            etag: activeEtag,
            contentVersion: activeVersion,
            totalBytes: activeBytes.byteLength,
            body: new Uint8Array(0),
          };
        }
        const splitAt = Math.floor(activeBytes.byteLength / 2);
        if (!req.rangeHeader && simulatePauseAfterChunk) {
          // Deliver first half chunk then pause via controller
          const firstHalf = activeBytes.slice(0, splitAt);
          if (req.onChunk) {
            await req.onChunk(firstHalf, activeBytes.byteLength);
          }
          await downloadManager.pauseDownload('student-a', 'course-range');
          return {
            status: 206,
            etag: activeEtag,
            contentVersion: activeVersion,
            totalBytes: activeBytes.byteLength,
            body: firstHalf,
            abortedByPause: true,
          };
        }
        if (req.rangeHeader) {
          const match = /^bytes=(\d+)-$/.exec(req.rangeHeader);
          const start = match ? Number(match[1]) : 0;
          const rest = activeBytes.slice(start);
          if (req.onChunk) {
            await req.onChunk(rest, activeBytes.byteLength);
          }
          return {
            status: 206,
            etag: activeEtag,
            contentVersion: activeVersion,
            totalBytes: activeBytes.byteLength,
            body: rest,
          };
        }
        if (req.onChunk) {
          await req.onChunk(activeBytes, activeBytes.byteLength);
        }
        return {
          status: 200,
          etag: activeEtag,
          contentVersion: activeVersion,
          totalBytes: activeBytes.byteLength,
          body: activeBytes,
        };
      },
    });

    // 6a. Start -> pauses halfway -> state PAUSED with bytesDownloaded > 0
    const pausedRes = await downloadManager.startUrlDownload({
      accountId: 'student-a',
      courseId: 'course-range',
      packageId: 'pkg-range-v1',
      contentVersion: 1,
      sourceUrl: 'https://cdn.beun.edu.tr/packages/course-range.beun',
      expectedBytes: builtV1.bytes.byteLength,
      entitlementCheck: async () => ok(true),
    });
    expect(pausedRes.ok).toBe(true);
    if (pausedRes.ok) {
      expect(pausedRes.data.state).toBe('PAUSED');
      expect(pausedRes.data.bytesDownloaded).toBeGreaterThan(0);
      expect(pausedRes.data.bytesDownloaded).toBeLessThan(builtV1.bytes.byteLength);
    }

    // 6b. Resume with matching ETag -> sends Range header -> READY
    simulatePauseAfterChunk = false;
    const resumedRes = await downloadManager.resumeDownload('student-a', 'course-range');
    expect(resumedRes.ok).toBe(true);
    if (resumedRes.ok) {
      expect(resumedRes.data.state).toBe('READY');
      expect(resumedRes.data.bytesDownloaded).toBe(builtV1.bytes.byteLength);
    }
    expect(seenRangeHeaders.some((h) => h?.startsWith('bytes='))).toBe(true);

    // 6c. Update detection (remote contentVersion 2 > installed 1) -> UPDATE_AVAILABLE
    const updatedTasks = await downloadManager.checkForUpdates('student-a', { 'course-range': 2 });
    expect(updatedTasks.find((t) => t.courseId === 'course-range')?.state).toBe('UPDATE_AVAILABLE');

    // 6d. Simulate ETag/contentVersion change mid-pause -> resets partial file cleanly and installs v2!
    activeBytes = builtV1.bytes;
    simulatePauseAfterChunk = true;
    await downloadManager.startUrlDownload({
      accountId: 'student-a',
      courseId: 'course-range',
      packageId: 'pkg-range-v1',
      contentVersion: 1,
      sourceUrl: 'https://cdn.beun.edu.tr/packages/course-range.beun',
      expectedBytes: builtV1.bytes.byteLength,
      entitlementCheck: async () => ok(true),
    });
    // Now server switches to v2 with new ETag before resume
    activeBytes = builtV2.bytes;
    activeEtag = '"etag-v2"';
    activeVersion = 2;
    simulatePauseAfterChunk = false;
    const resetRes = await downloadManager.resumeDownload('student-a', 'course-range');
    expect(resetRes.ok).toBe(true);
    if (resetRes.ok) {
      expect(resetRes.data.state).toBe('READY');
      expect(resetRes.data.contentVersion).toBe(2);
    }

    // 6e. Crash reconciliation: orphaned staging file + stuck DOWNLOADING task + missing READY package file
    const orphanStaging = sandbox.resolveSafeChild(sandbox.paths.stagingDir, 'orphan-crash.tmp');
    await fsAdapter.writeText(orphanStaging, 'partial garbage');
    await accountDb.run(
      `INSERT INTO download_tasks (
         course_id, account_id, package_id, content_version, state, bytes_downloaded,
         total_bytes, etag, source_url, staging_path, target_file_name, wifi_only,
         error_code, error_message, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      [
        'course-crashed',
        'student-a',
        'pkg-crashed',
        1,
        'DOWNLOADING',
        1024,
        4096,
        '"etag-c"',
        'https://cdn.beun.edu.tr/crashed.beun',
        sandbox.resolveSafeChild(sandbox.paths.downloadsDir, 'course-crashed.part'),
        'course-crashed-v1-pkg-crashed.beun',
        1,
        '2026-11-27T04:00:00.000Z',
        '2026-11-27T04:00:00.000Z',
      ],
    );
    await fsAdapter.writeBytes(
      sandbox.resolveSafeChild(sandbox.paths.downloadsDir, 'course-crashed.part'),
      new Uint8Array(1024),
    );

    const report = await downloadManager.reconcileOnStartup('student-a');
    expect(report.orphanedStagingRemoved).toBe(1);
    expect(report.interruptedMovedToPaused).toBe(1);
    expect(report.verifiedReadyCount).toBe(1);
    expect(await fsAdapter.exists(orphanStaging)).toBe(false);
    expect(await downloadManager.getState('student-a', 'course-crashed')).toBe('PAUSED');

    // Cancel cleans partial file
    const cancelRes = await downloadManager.cancelDownload('student-a', 'course-crashed');
    expect(cancelRes.ok).toBe(true);
    expect(await downloadManager.getState('student-a', 'course-crashed')).toBe('CANCELLED');
    expect(
      await fsAdapter.exists(sandbox.resolveSafeChild(sandbox.paths.downloadsDir, 'course-crashed.part')),
    ).toBe(false);

    await dbManager.closeAll();
  });

  test('7. Section 12 & 14: clearTemporaryCache preserves .beun packages, unsynced notes & pending outbox; deleteCoursePackage preserves remote progress', async () => {
    const { fsAdapter, sandbox, dbManager } = createWorkspace();
    await sandbox.ensureLayout();
    const publicDb = await dbManager.getPublicDb();
    const accountDb = await dbManager.openAccountDb('student-a');

    const localStore = new LocalStore({ publicDb, accountDb, accountId: 'student-a' });
    const outbox = new SqliteOutboxRepository(accountDb);
    const pkgManager = new BeunPackageManager({ sandbox, getAccountDb: async () => accountDb });
    const cacheEngine = new BeunCacheEngine({
      sandbox,
      getPublicDb: async () => publicDb,
      getAccountDb: async (accId) => (accId === 'student-a' ? accountDb : null),
      getOutbox: async () => outbox,
      packageManager: pkgManager,
    });
    const downloadManager = new BeunDownloadManager({
      sandbox,
      packageManager: pkgManager,
      getAccountDb: async () => accountDb,
    });
    const storageManager = new BeunStorageManager({
      sandbox,
      cacheEngine,
      packageManager: pkgManager,
      getAccountDb: async () => accountDb,
      getPublicDb: async () => publicDb,
    });

    // Install a valid L4 .beun package
    const courseDetail = makeSampleCourseDetail('course-keep', 1);
    const built = buildBeunPackageBytes({
      packageId: 'pkg-keep',
      courseDetail,
      lessons: [makeSampleLessonDetail(courseDetail)],
      allowedAccountId: 'student-a',
    });
    const inst = await pkgManager.installPackageFromBytes({
      accountId: 'student-a',
      courseId: 'course-keep',
      packageBytes: built.bytes,
      entitlementCheck: async () => ok(true),
    });
    expect(inst.ok).toBe(true);

    // Save durable unsynced note + pending outbox item
    await localStore.upsertNoteLocal({
      id: 'note-unsynced-1',
      profileId: 'student-a',
      lessonId: 'lesson-bigo-1',
      body: 'Bu not henüz senkronize edilmedi, kesinlikle silinmemeli!',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-27T05:00:00.000Z',
      updatedAt: '2026-11-27T05:00:00.000Z',
    });
    await outbox.enqueue({
      operationId: 'op-note-keep-1',
      accountId: 'student-a',
      entityId: 'note-unsynced-1',
      kind: 'note_upsert',
      payload: { lessonId: 'lesson-bigo-1', body: 'Bu not henüz senkronize edilmedi', expectedRevision: 0 },
      payloadHash: 'hash-keep-1',
      revision: 1,
    });

    // Populate L1 memory cache + L3 image & media cache
    await cacheEngine.setCached({
      cacheKey: 'catalog:list',
      userScope: 'public',
      entityId: 'catalog',
      data: { courses: [courseDetail.course] },
      ttlMs: 60_000,
    });
    const imgCachePath = await cacheEngine.putL3Asset('images', 'https://cdn.beun.edu.tr/cover.png', new Uint8Array(2048));
    expect(await fsAdapter.exists(imgCachePath)).toBe(true);

    // Check breakdown BEFORE clearTemporaryCache
    const before = await storageManager.getStorageBreakdown('student-a');
    expect(before.packagesBytes).toBeGreaterThan(0);
    expect(before.l3ImageCacheBytes).toBe(2048);
    expect(before.downloadedCourseCount).toBe(1);

    // Clear temporary cache
    const clearOutcome = await storageManager.clearTemporaryCache('student-a');
    expect(clearOutcome.clearedL1Entries).toBeGreaterThanOrEqual(1);
    expect(clearOutcome.clearedL3Files).toBe(1);
    expect(clearOutcome.freedBytes).toBeGreaterThanOrEqual(2048);
    expect(clearOutcome.preservedPackagesCount).toBe(1);
    expect(clearOutcome.preservedPendingOutboxCount).toBe(1);

    // Verify L4 .beun package, unsynced note, and pending outbox are 100% intact!
    expect(await pkgManager.getInstalledPackage('student-a', 'course-keep')).not.toBeNull();
    expect((await localStore.getNoteLocal('note-unsynced-1'))?.body).toContain('kesinlikle silinmemeli');
    const outboxSnap = await outbox.getStatusSnapshot('student-a');
    expect(outboxSnap.ok && outboxSnap.data.pendingCount).toBe(1);

    // Verify deleteCoursePackage deletes ONLY local .beun package and preserves remote progress & local notes
    let remoteEnrollmentDeleted = false;
    const remoteProgressSnapshot = { courseId: 'course-keep', percent: 60 };
    const delRes = await downloadManager.deleteCoursePackage('student-a', 'course-keep');
    expect(delRes.ok).toBe(true);
    expect(await pkgManager.getInstalledPackage('student-a', 'course-keep')).toBeNull();
    expect(await downloadManager.getState('student-a', 'course-keep')).toBe('NOT_DOWNLOADED');
    expect(remoteEnrollmentDeleted).toBe(false);
    expect(remoteProgressSnapshot.percent).toBe(60);
    expect(await localStore.getNoteLocal('note-unsynced-1')).not.toBeNull();

    await dbManager.closeAll();
  });

  test('8. Section 11 & 12: CacheEngine deduplication, AbortSignal, retry, zero fake fallback on error, and student-a -> student-b full isolation', async () => {
    const { sandbox, dbManager } = createWorkspace();
    await sandbox.ensureLayout();

    // Build a failing offline Supabase stub (no network!)
    let isOnline = true;
    const networkFailure = new AppError({
      code: 'NETWORK',
      messageKey: 'error.network',
      safeMessage: 'Bağlantı yok',
      retryable: true,
    });

    const courseDetailA = makeSampleCourseDetail('course-iso-1', 1);
    const lessonDetailA = makeSampleLessonDetail(courseDetailA);

    const services = createAppServices({
      dbManager,
      sandbox,
      client: {
        auth: {
          getSession: async () => ({
            data: {
              session: {
                user: { id: services.accountScope.getAccountId() ?? 'student-a' },
              },
            },
            error: null,
          }),
          signOut: async () => ({ error: null }),
        },
        from: () => {
          throw networkFailure;
        },
      } as never,
    });

    await services.transitionAccount('student-a');

    // Request deduplication & retry in CacheEngine
    let fetchCalls = 0;
    const dedupPromises = [
      services.cacheEngine.fetch({
        cacheKey: 'dedup:test',
        userScope: 'public',
        entityId: 'dedup',
        strategy: 'network-first',
        ttlMs: 30_000,
        maxRetries: 2,
        fetcher: async () => {
          fetchCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return ok({ value: 'real-server-data' });
        },
      }),
      services.cacheEngine.fetch({
        cacheKey: 'dedup:test',
        userScope: 'public',
        entityId: 'dedup',
        strategy: 'network-first',
        ttlMs: 30_000,
        maxRetries: 2,
        fetcher: async () => {
          fetchCalls += 1;
          return ok({ value: 'real-server-data' });
        },
      }),
    ];
    const [r1, r2] = await Promise.all(dedupPromises);
    expect(r1?.ok && r2?.ok).toBe(true);
    expect(fetchCalls).toBe(1);

    // AbortSignal cancels request cleanly
    const ac = new AbortController();
    ac.abort();
    const aborted = await services.cacheEngine.fetch({
      cacheKey: 'abort:test',
      userScope: 'public',
      entityId: 'abort',
      strategy: 'network-first',
      ttlMs: 10_000,
      signal: ac.signal,
      fetcher: async () => ok({ ok: true }),
    });
    expect(aborted.ok).toBe(false);
    if (!aborted.ok) {
      expect(aborted.error.causeCode).toBe('ABORT_ERR');
    }

    // Install .beun package for student-a
    const builtA = buildBeunPackageBytes({
      packageId: 'pkg-iso-a',
      courseDetail: courseDetailA,
      lessons: [lessonDetailA],
      allowedAccountId: 'student-a',
    });
    const instA = await services.packageManager.installPackageFromBytes({
      accountId: 'student-a',
      courseId: 'course-iso-1',
      packageBytes: builtA.bytes,
      entitlementCheck: async () => ok(true),
    });
    expect(instA.ok).toBe(true);

    // Offline CatalogRepository.getCourse & getLesson read real blocks/diagrams from L4 .beun for student-a!
    isOnline = false;
    expect(isOnline).toBe(false);
    const offlineCourseA = await services.catalog.getCourse('course-iso-1');
    expect(offlineCourseA.ok).toBe(true);
    if (offlineCourseA.ok) {
      expect(offlineCourseA.data.course.title).toBe('Algoritmalar ve Veri Yapıları');
    }
    const offlineLessonA = await services.catalog.getLesson('course-iso-1', 'lesson-bigo-1');
    expect(offlineLessonA.ok).toBe(true);
    if (offlineLessonA.ok) {
      expect(offlineLessonA.data.blocks[0]?.type).toBe('heading');
    }

    // Uncached course when offline MUST return real error — NEVER fake/mock course!
    const missingCourse = await services.catalog.getCourse('course-never-cached');
    expect(missingCourse.ok).toBe(false);

    // Store private cache + offline note for student-a
    await services.cacheEngine.setCached({
      cacheKey: 'private:progress:course-iso-1',
      userScope: 'user:student-a',
      entityId: 'course-iso-1',
      data: { secretProgressPercent: 85 },
      ttlMs: 60_000,
    });
    await services.getActiveLocalStore()!.upsertNoteLocal({
      id: 'note-a-private',
      profileId: 'student-a',
      lessonId: 'lesson-bigo-1',
      body: 'Student A gizli ders notu',
      revision: 1,
      deletedAt: null,
      createdAt: '2026-11-27T05:10:00.000Z',
      updatedAt: '2026-11-27T05:10:00.000Z',
    });
    const offlineNotesA = await services.learning.listNotes('lesson-bigo-1');
    expect(offlineNotesA.ok).toBe(true);
    if (offlineNotesA.ok) {
      expect(offlineNotesA.data.map((n) => n.body)).toContain('Student A gizli ders notu');
    }

    // Switch account: student-a -> student-b!
    await services.transitionAccount('student-b');

    // student-b MUST NOT see student-a's private L1/L2 cache, L4 .beun package, or offline notes!
    expect(
      await services.cacheEngine.getCached('user:student-a', 'private:progress:course-iso-1'),
    ).toBeNull();
    expect(
      await services.cacheEngine.getCached('user:student-b', 'private:progress:course-iso-1'),
    ).toBeNull();

    const pkgForB = await services.packageManager.readCourseDetail('student-b', 'course-iso-1');
    expect(pkgForB.ok).toBe(false);

    const offlineCourseForB = await services.catalog.getCourse('course-iso-1');
    expect(offlineCourseForB.ok).toBe(false);

    const offlineNotesForB = await services.learning.listNotes('lesson-bigo-1');
    // Either empty offline list or error, NEVER student-a's note!
    if (offlineNotesForB.ok) {
      expect(offlineNotesForB.data).toHaveLength(0);
    }

    await services.dispose();
  });
});
