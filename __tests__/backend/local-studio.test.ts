import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleAdminStudioAction, setAuthorityIdFactory } from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('local admin studio analytics and categories', () => {
  let directory: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let counter = 0;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-studio-'));
    authority = await openLocalAuthority(path.join(directory, 'beun_academy_local.db'), {
      openDriver: NodeSqliteDriver.open,
    });
    counter = 0;
    setAuthorityIdFactory(() => `studio-test-${++counter}`);
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('reports real seeded content counts', async () => {
    const analytics = await handleAdminStudioAction(authority, { action: 'analytics' }) as Record<string, number>;
    expect(analytics).toMatchObject({
      courses: 5,
      publishedCourses: 5,
      modules: 15,
      lessons: 30,
      quizzes: 15,
      questions: 60,
      enrollments: 0,
      completedLessons: 0,
      quizAttempts: 0,
      bookmarks: 0,
      unreadNotifications: 0,
    });
  });

  it('creates real categories with unique slugs and rejects duplicates or invalid slugs', async () => {
    const created = await handleAdminStudioAction(authority, {
      action: 'createCategory',
      name: 'Test Kategorisi',
      slug: 'test-kategori',
    }) as { id: string; slug: string; position: number };
    expect(created.slug).toBe('test-kategori');
    expect(created.position).toBeGreaterThan(5);

    await expect(handleAdminStudioAction(authority, {
      action: 'createCategory',
      name: 'Kopya',
      slug: 'test-kategori',
    })).rejects.toMatchObject({ status: 409 });

    await expect(handleAdminStudioAction(authority, {
      action: 'createCategory',
      name: 'Geçersiz',
      slug: 'Geçersiz Slug',
    })).rejects.toMatchObject({ status: 400 });

    const listed = await handleAdminStudioAction(authority, { action: 'listCategories' }) as {
      items: { slug: string; name: string }[];
    };
    expect(listed.items.some((item) => item.slug === 'test-kategori' && item.name === 'Test Kategorisi')).toBe(true);
  });

  it('snapshots each publish and restores older content without deleting newer rows', async () => {
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Sürüm Kursu', slug: 'surum-kursu',
    }, 'admin-1') as { id: string };
    const module = await handleAdminStudioAction(authority, {
      action: 'addModule', courseId: course.id, name: 'Modül 1',
    }) as { id: string };
    await handleAdminStudioAction(authority, {
      action: 'addLesson', moduleId: module.id, title: 'Ders 1',
    });

    await handleAdminStudioAction(authority, {
      action: 'updateCourse',
      courseId: course.id,
      description: 'Yayın kapısını geçmek için yeterli uzunlukta gerçek bir kurs açıklaması.',
    }, 'admin-1');
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: course.id, published: true }, 'admin-1');
    const versionsV1 = await handleAdminStudioAction(authority, { action: 'listVersions', courseId: course.id }) as {
      items: { id: string; version: number }[];
    };
    // A fresh draft starts at content version 1; its first publish moves it to 2.
    expect(versionsV1.items).toHaveLength(1);
    expect(versionsV1.items[0]).toMatchObject({ version: 2 });

    await handleAdminStudioAction(authority, {
      action: 'updateCourse', courseId: course.id, title: 'Sürüm Kursu v2',
    }, 'admin-1');
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: course.id, published: false }, 'admin-1');
    await handleAdminStudioAction(authority, { action: 'publishCourse', courseId: course.id, published: true }, 'admin-1');
    const versions = await handleAdminStudioAction(authority, { action: 'listVersions', courseId: course.id }) as {
      items: { id: string; version: number }[];
    };
    expect(versions.items.map((item) => item.version)).toEqual([3, 2]);

    const restored = await handleAdminStudioAction(authority, {
      action: 'restoreVersion', courseId: course.id, versionId: versionsV1.items[0]!.id,
    }, 'admin-1') as { title: string };
    expect(restored.title).toBe('Sürüm Kursu');

    const detail = await handleAdminStudioAction(authority, { action: 'getCourse', courseId: course.id }) as {
      modules: { lessons: { title: string }[] }[];
    };
    expect(detail.modules.flatMap((entry) => entry.lessons).map((lesson) => lesson.title)).toEqual(['Ders 1']);

    const audit = await handleAdminStudioAction(authority, { action: 'listAudit' }) as {
      items: { action: string; actorProfileId: string | null }[];
    };
    expect(audit.items.some((entry) => entry.action === 'course.version.restore' && entry.actorProfileId === 'admin-1')).toBe(true);
    expect(audit.items.some((entry) => entry.action === 'course.publish')).toBe(true);
  });

  it('saves all seven question types through the studio quiz builder', async () => {
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Quiz Kursu', slug: 'quiz-kursu',
    }) as { id: string };
    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId: course.id, name: 'M' }) as { id: string };
    const lesson = await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Sınav Dersi' }) as { id: string };

    const saved = await handleAdminStudioAction(authority, {
      action: 'saveQuizQuestions',
      lessonId: lesson.id,
      title: 'Yedi Tip Sınavı',
      passPercent: 60,
      questions: [
        { type: 'single', prompt: 'Tek seçim?', options: ['A', 'B'], correctIndexes: [1] },
        { type: 'multiple', prompt: 'Çok seçim?', options: ['A', 'B', 'C'], correctIndexes: [0, 2] },
        { type: 'boolean', prompt: 'Doğru mu?', correctIndexes: [0] },
        { type: 'fill', prompt: 'Boşluk?', accepted: ['cevap', 'alternatif'], caseSensitive: false },
        { type: 'ordering', prompt: 'Sırala', options: ['bir', 'iki', 'üç'] },
        { type: 'matching', prompt: 'Eşleştir', pairs: [{ left: 'sol1', right: 'sağ1' }, { left: 'sol2', right: 'sağ2' }] },
        {
          type: 'image', prompt: 'Bölge seç',
          imageUrl: 'https://example.test/diagram.png', imageAlt: 'Diyagram',
          regions: [
            { regionId: 'r1', label: 'Doğru', shape: 'rect', xNorm: 0.1, yNorm: 0.1, widthNorm: 0.2, heightNorm: 0.2, isCorrect: true },
            { regionId: 'r2', label: 'Yanlış', shape: 'rect', xNorm: 0.5, yNorm: 0.5, widthNorm: 0.2, heightNorm: 0.2, isCorrect: false },
          ],
        },
      ],
    }, 'admin-1') as { quizId: string; questions: number };
    expect(saved.questions).toBe(7);

    const stored = await authority.read(async (db) => {
      const types = await db.all<{ type: string; position: number }>(
        'SELECT type, position FROM local_questions WHERE quiz_id = ? ORDER BY position', [saved.quizId],
      );
      const rule = await db.get<{ completion_rule: string }>(
        'SELECT completion_rule FROM local_lessons WHERE id = ?', [lesson.id],
      );
      const answers = await db.all<{ label: string; is_correct: number; match_key: string | null }>(
        'SELECT label, is_correct, match_key FROM local_private_answers WHERE question_id IN (SELECT id FROM local_questions WHERE quiz_id = ?)',
        [saved.quizId],
      );
      return { types, rule, answers };
    });
    expect(stored.types.map((row) => row.type)).toEqual(['single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image']);
    expect(stored.types.map((row) => row.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(stored.rule?.completion_rule).toBe('quiz_pass');
    expect(stored.answers.some((row) => row.label === 'alternatif' && row.is_correct === 1)).toBe(true);
    expect(stored.answers.filter((row) => row.match_key === 'sağ1')).toHaveLength(1);

    await expect(handleAdminStudioAction(authority, {
      action: 'saveQuizQuestions', lessonId: lesson.id, title: 'Geçersiz',
      questions: [{ type: 'image', prompt: 'Bölgesiz', imageUrl: 'https://example.test/a.png', regions: [] }],
    })).rejects.toMatchObject({ status: 400 });

    const editable = await handleAdminStudioAction(authority, { action: 'getQuizQuestions', lessonId: lesson.id }) as {
      quiz: { title: string; passPercent: number };
      questions: {
        type: string;
        options: { label: string; isCorrect: boolean; matchKey: string | null }[];
        payload: Record<string, unknown>;
      }[];
    };
    expect(editable.quiz).toMatchObject({ title: 'Yedi Tip Sınavı', passPercent: 60 });
    expect(editable.questions).toHaveLength(7);
    expect(editable.questions.map((entry) => entry.type)).toEqual(['single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image']);
    expect(editable.questions[1]!.options.filter((option) => option.isCorrect).map((option) => option.label)).toEqual(['A', 'C']);
    expect(editable.questions[5]!.options.map((option) => option.matchKey)).toEqual(['sağ1', 'sağ2']);
    expect(editable.questions[6]!.payload.imageUrl).toBe('https://example.test/diagram.png');
    expect(Array.isArray(editable.questions[6]!.payload.regions)).toBe(true);
  });

  it('adds, lists and deletes online materials and exposes them in the course editor payload', async () => {
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Materyal Kursu', slug: 'materyal-kursu',
    }) as { id: string };
    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId: course.id, name: 'M' }) as { id: string };
    const lesson = await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Materyalli Ders' }) as { id: string };

    const material = await handleAdminStudioAction(authority, {
      action: 'addMaterial', lessonId: lesson.id, title: 'Resmi Doküman', url: 'https://docs.beun.edu.tr/rehber.pdf', description: 'PDF rehber',
    }, 'admin-1') as { id: string };
    expect(material).toMatchObject({ title: 'Resmi Doküman' });

    const listed = await handleAdminStudioAction(authority, { action: 'listMaterials', lessonId: lesson.id }) as {
      items: { id: string; url: string }[];
    };
    expect(listed.items).toEqual([expect.objectContaining({ id: material.id, url: 'https://docs.beun.edu.tr/rehber.pdf' })]);

    const detail = await handleAdminStudioAction(authority, { action: 'getCourse', courseId: course.id }) as {
      modules: { lessons: { materials: { title: string }[] }[] }[];
    };
    expect(detail.modules[0]!.lessons[0]!.materials).toEqual([expect.objectContaining({ title: 'Resmi Doküman' })]);

    await expect(handleAdminStudioAction(authority, {
      action: 'addMaterial', lessonId: lesson.id, title: 'Kötü', url: 'javascript:alert(1)',
    })).rejects.toMatchObject({ status: 400 });

    await handleAdminStudioAction(authority, { action: 'deleteMaterial', lessonId: lesson.id, blockId: material.id });
    const afterDelete = await handleAdminStudioAction(authority, { action: 'listMaterials', lessonId: lesson.id }) as { items: unknown[] };
    expect(afterDelete.items).toEqual([]);
  });

  it('creates validated learning paths from published courses and rejects bad input', async () => {
    const courses = await handleAdminStudioAction(authority, { action: 'listCourses' }) as {
      items: { id: string; title: string }[];
    };
    const two = courses.items.slice(0, 2).map((course) => course.id);

    const created = await handleAdminStudioAction(authority, {
      action: 'saveLearningPath',
      title: 'Yeni Yol',
      slug: 'yeni-yol',
      subtitle: 'Alt başlık',
      level: 'advanced',
      published: true,
      courseIds: two,
    }, 'admin-1') as { id: string; published: boolean; courseIds: string[] };
    expect(created.published).toBe(true);
    expect(created.courseIds).toEqual(two);

    const listed = await handleAdminStudioAction(authority, { action: 'listPathsAdmin' }) as {
      items: { slug: string; published: boolean; courses: { id: string }[] }[];
    };
    expect(listed.items.find((item) => item.slug === 'yeni-yol')).toMatchObject({
      published: true,
      courses: [{ id: two[0] }, { id: two[1] }],
    });

    await expect(handleAdminStudioAction(authority, {
      action: 'saveLearningPath', title: 'Kopya', slug: 'yeni-yol', published: false, courseIds: [two[0]!],
    })).rejects.toMatchObject({ status: 409 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveLearningPath', title: 'Boş', slug: 'bos-yol', published: true, courseIds: [],
    })).rejects.toMatchObject({ status: 400 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveLearningPath', title: 'Yok', slug: 'yok-yol', published: false, courseIds: ['course-yok'],
    })).rejects.toMatchObject({ status: 404 });
  });

  it('blocks publishing incomplete courses and reports quality problems', async () => {
    const course = await handleAdminStudioAction(authority, {
      action: 'createCourse', title: 'Eksik Kurs', slug: 'eksik-kurs',
    }) as { id: string };
    await expect(handleAdminStudioAction(authority, {
      action: 'publishCourse', courseId: course.id, published: true,
    })).rejects.toMatchObject({ status: 409 });

    const module = await handleAdminStudioAction(authority, { action: 'addModule', courseId: course.id, name: 'M' }) as { id: string };
    const lesson = await handleAdminStudioAction(authority, { action: 'addLesson', moduleId: module.id, title: 'Sınavsız Ders' }) as { id: string };
    await handleAdminStudioAction(authority, {
      action: 'updateLesson', lessonId: lesson.id, title: 'Sınavsız Ders',
    });
    await authority.transaction((tx) => tx.run(
      "UPDATE local_lessons SET completion_rule = 'quiz_pass' WHERE id = ?", [lesson.id],
    ));
    await handleAdminStudioAction(authority, {
      action: 'updateCourse',
      courseId: course.id,
      description: 'Açıklama yeterince uzun olsa bile quizsiz ders yayını engellemeli.',
    });
    await expect(handleAdminStudioAction(authority, {
      action: 'publishCourse', courseId: course.id, published: true,
    })).rejects.toMatchObject({ status: 409 });

    await handleAdminStudioAction(authority, {
      action: 'addQuiz', lessonId: lesson.id, title: 'Sınav', prompt: 'Soru?', options: ['A', 'B'], correctIndex: 0,
    });
    const published = await handleAdminStudioAction(authority, {
      action: 'publishCourse', courseId: course.id, published: true,
    }) as { published: boolean };
    expect(published.published).toBe(true);
  });

  it('replaces lesson blocks through the typed editor and archives projects', async () => {
    const lesson = await authority.read((db) => db.get<{ id: string }>(
      `SELECT l.id FROM local_lessons l JOIN local_modules m ON m.id = l.module_id ORDER BY l.position LIMIT 1`,
    ));
    const lessonId = lesson!.id;

    const before = await handleAdminStudioAction(authority, { action: 'getLessonEditor', lessonId }) as {
      blocks: { type: string }[];
    };
    expect(before.blocks.length).toBeGreaterThan(0);

    const saved = await handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks',
      lessonId,
      blocks: [
        { type: 'heading', payload: { level: 2, text: 'Yeni Başlık' } },
        { type: 'code', payload: { language: 'python', code: 'print(1)' } },
        { type: 'table', payload: { headers: ['A', 'B'], rows: [['1', '2']] } },
        { type: 'expandable', payload: { title: 'Detay', text: 'Uzun açıklama' } },
        { type: 'term', payload: { term: 'Değişken', definition: 'Değer tutan isim.' } },
      ],
    }, 'admin-1') as { blocks: number };
    expect(saved.blocks).toBe(5);

    const after = await handleAdminStudioAction(authority, { action: 'getLessonEditor', lessonId }) as {
      blocks: { type: string; payload: Record<string, unknown> }[];
    };
    expect(after.blocks.map((block) => block.type)).toEqual(['heading', 'code', 'table', 'expandable', 'term']);
    expect(after.blocks[2]!.payload.headers).toEqual(['A', 'B']);

    await expect(handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks', lessonId, blocks: [{ type: 'script', payload: {} }],
    })).rejects.toMatchObject({ status: 400 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks', lessonId, blocks: [{ type: 'table', payload: { headers: [], rows: [] } }],
    })).rejects.toMatchObject({ status: 400 });
    await expect(handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks', lessonId, blocks: [{ type: 'youtube', payload: { videoId: 'gecersiz' } }],
    })).rejects.toMatchObject({ status: 400 });

    const project = await handleAdminStudioAction(authority, { action: 'listProjectsAdmin' }) as {
      items: { id: string; published: boolean }[];
    };
    const target = project.items[0]!;
    await handleAdminStudioAction(authority, {
      action: 'setMiniProjectPublished', projectId: target.id, published: false,
    }, 'admin-1');
    const archived = await handleAdminStudioAction(authority, { action: 'listProjectsAdmin' }) as {
      items: { id: string; published: boolean }[];
    };
    expect(archived.items.find((item) => item.id === target.id)?.published).toBe(false);
  });

  it('lists students, creates announcements and records audit entries', async () => {
    const students = await handleAdminStudioAction(authority, { action: 'listStudents' }) as {
      items: { id: string; role: string }[];
    };
    expect(students.items).toEqual([]);

    const announcement = await handleAdminStudioAction(authority, {
      action: 'createAnnouncement', title: 'Yeni Dönem', body: 'Bahar dönemi kayıtları açıldı.',
    }, 'admin-1') as { id: string; recipients: number };
    expect(announcement).toMatchObject({ recipients: 0 });

    const listed = await handleAdminStudioAction(authority, { action: 'listAnnouncements' }) as {
      items: { title: string }[];
    };
    expect(listed.items[0]).toMatchObject({ title: 'Yeni Dönem' });

    const audit = await handleAdminStudioAction(authority, { action: 'listAudit' }) as {
      items: { action: string; actorName: string | null }[];
    };
    expect(audit.items[0]).toMatchObject({ action: 'announcement.create', actorName: null });
  });
});
