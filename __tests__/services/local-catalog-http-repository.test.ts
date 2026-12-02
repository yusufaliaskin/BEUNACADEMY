import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startLocalAuthorityServer } from '../../scripts/local-authority-server';
import type { LocalAuthorityServer } from '../../scripts/local-authority-server';
import { LocalCatalogHttpRepository } from '@/features/courses/data/localCatalogHttpRepository';

const ORIGIN = 'http://localhost:8081';

describe('local public catalogue HTTP repository', () => {
  let directory: string;
  let server: LocalAuthorityServer;
  let repository: LocalCatalogHttpRepository;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-local-catalog-http-'));
    server = await startLocalAuthorityServer({
      databasePath: path.join(directory, 'beun_academy_local.db'),
      port: 0,
      allowedOrigins: [ORIGIN],
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an active test server port.');
    const fetcher: typeof fetch = (input) => new Promise((resolve, reject) => {
      const url = new URL(String(input));
      const request = http.get(url, { headers: { Origin: ORIGIN, Accept: 'application/json' } }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ ok: response.statusCode! >= 200 && response.statusCode! < 300, status: response.statusCode!, text: async () => text } as Response);
        });
      });
      request.on('error', reject);
    });
    repository = new LocalCatalogHttpRepository({ baseUrl: `http://127.0.0.1:${address.port}`, fetcher });
  });

  afterEach(async () => {
    await server.closeAsync();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('reads actual published courses and categories without inventing dates, counters, or private fields', async () => {
    const [courses, categories] = await Promise.all([
      repository.listCourses({ limit: 10 }),
      repository.listCategories(),
    ]);
    expect(courses.ok).toBe(true);
    expect(categories.ok).toBe(true);
    if (!courses.ok || !categories.ok) return;
    expect(courses.data.items).toHaveLength(5);
    expect(categories.data.map((category) => category.slug)).toEqual(expect.arrayContaining([
      'python-programlama', 'web-gelistirme', 'veri-bilimi', 'siber-guvenlik', 'yapay-zeka',
    ]));
    const publicCourse = courses.data.items[0]!;
    expect(publicCourse).toEqual(expect.objectContaining({ id: expect.any(String), slug: expect.any(String), title: expect.any(String) }));
    expect(publicCourse).not.toHaveProperty('createdAt');
    expect(publicCourse).not.toHaveProperty('updatedAt');
    expect(publicCourse).not.toHaveProperty('lessonCount');
    expect(publicCourse).not.toHaveProperty('contentVersion');
    expect(JSON.stringify(publicCourse)).not.toMatch(/answer|explanation|videoId|xp/i);
  });

  it('loads the published written preview and its validated content', async () => {
    const result = await repository.getPreview('python-temelleri');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.available).toBe(true);
    expect(result.data.lesson?.id).toBe('lesson-beun-python-m1-l1');
    expect(result.data.blocks.length).toBeGreaterThan(0);
  });

  it('filters and paginates only real response rows', async () => {
    const all = await repository.listCourses({ limit: 2 });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.data.items).toHaveLength(2);
    expect(all.data.hasMore).toBe(true);
    const next = await repository.listCourses({ cursor: all.data.nextCursor, limit: 2 });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((course) => course.id)).not.toEqual(all.data.items.map((course) => course.id));

    const categorySlug = all.data.items[0]!.category!.slug;
    const categoryCourses = await repository.listCourses({ category: categorySlug, limit: 10 });
    expect(categoryCourses.ok).toBe(true);
    if (!categoryCourses.ok) return;
    expect(categoryCourses.data.items.length).toBeGreaterThan(0);
    expect(categoryCourses.data.items.every((course) => course.category?.slug === categorySlug)).toBe(true);
  });

  it('invokes the default fetch through the global receiver in browser runtimes', async () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an active test server port.');
    const originalFetch = globalThis.fetch;
    const receiverSensitiveFetch = jest.fn(function (this: unknown, input: RequestInfo | URL) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      return new Promise<Response>((resolve, reject) => {
        const request = http.get(new URL(String(input)), { headers: { Origin: ORIGIN } }, (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            resolve({ ok: response.statusCode! >= 200 && response.statusCode! < 300, status: response.statusCode!, text: async () => text } as Response);
          });
        });
        request.on('error', reject);
      });
    });
    globalThis.fetch = receiverSensitiveFetch as typeof fetch;
    try {
      const repo = new LocalCatalogHttpRepository({ baseUrl: `http://127.0.0.1:${address.port}` });
      const result = await repo.listCourses();
      expect(result.ok).toBe(true);
      expect(receiverSensitiveFetch).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('loads public course metadata by slug with real ordered module and lesson headers only', async () => {
    const listed = await repository.listCourses({ limit: 1 });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const summary = listed.data.items[0]!;
    const detail = await repository.getCourse(summary.slug);
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.data).toMatchObject({ id: summary.id, slug: summary.slug, title: summary.title });
    expect(detail.data.modules.length).toBeGreaterThan(0);
    expect(detail.data.modules.every((module) => module.courseId === summary.id)).toBe(true);
    expect(detail.data.modules.flatMap((module) => module.lessons).every((lesson) => lesson.moduleId.length > 0)).toBe(true);
    expect(JSON.stringify(detail.data)).not.toMatch(/payload_json|answer|explanation|videoId|xp/i);
    await expect(repository.getCourse('missing-course-slug')).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('rejects non-loopback base URLs instead of sending public catalog traffic remotely', () => {
    expect(() => new LocalCatalogHttpRepository({ baseUrl: 'https://example.com' })).toThrow();
  });
});
