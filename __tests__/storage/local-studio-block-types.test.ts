import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleAdminStudioAction, setAuthorityIdFactory } from '@/features/local-authority/authorityCore';
import { openLocalAuthority } from '@/storage/authority/database';
import { NodeSqliteDriver } from '@/storage/sqlite/driver';

describe('admin studio rich lesson block types', () => {
  let directory: string;
  let dbPath: string;
  let authority: Awaited<ReturnType<typeof openLocalAuthority>>;
  let counter = 0;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-blocks-'));
    dbPath = path.join(directory, 'beun_academy_local.db');
    authority = await openLocalAuthority(dbPath, { openDriver: NodeSqliteDriver.open });
    counter = 0;
    setAuthorityIdFactory(() => `blocks-test-${++counter}`);
  });

  afterEach(async () => {
    await authority.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const lessonId = 'lesson-beun-python-m1-l1';
  const richBlocks = [
    {
      type: 'knowledge_check',
      payload: {
        question: 'CPython hangi adımı ilk yapar?',
        options: [
          { label: 'Bytecode üretir', correct: true },
          { label: 'Makine koduna derler', correct: false },
        ],
        explanation: 'CPython önce bytecode üretir.',
      },
    },
    {
      type: 'predict',
      payload: {
        code: 'print(2 ** 3)',
        language: 'python',
        expectedOutput: '8',
        explanation: 'Üs operatörü.',
      },
    },
    { type: 'summary', payload: { points: ['Yorumlayıcı bytecode üretir.', 'Girinti sözdiziminin parçasıdır.'] } },
    {
      type: 'references',
      payload: { items: [{ title: 'Python Eğitimi', url: 'https://docs.python.org/3/tutorial/' }] },
    },
    {
      type: 'comparison',
      payload: {
        leftTitle: 'REPL',
        rightTitle: 'Betik',
        rows: [{ label: 'Kullanım', left: 'Tek ifade', right: 'Çok satırlı dosya' }],
      },
    },
  ];

  it('persists every rich block type and keeps admin blocks across reseed and reopen', async () => {
    const saved = await handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks',
      lessonId,
      blocks: richBlocks,
    }, 'admin-1') as { blocks: number };
    expect(saved.blocks).toBe(5);

    const after = await handleAdminStudioAction(authority, { action: 'getLessonEditor', lessonId }) as {
      blocks: { type: string; payload: Record<string, unknown> }[];
    };
    expect(after.blocks.map((block) => block.type)).toEqual([
      'knowledge_check', 'predict', 'summary', 'references', 'comparison',
    ]);
    expect((after.blocks[0]!.payload.options as { correct: boolean }[])[0]!.correct).toBe(true);

    // Seeding runs on every app open; it must not overwrite or collide with admin-authored slots.
    await expect(authority.seedContent()).resolves.toBeTruthy();
    await authority.close();

    authority = await openLocalAuthority(dbPath, { openDriver: NodeSqliteDriver.open });
    const reopened = await handleAdminStudioAction(authority, { action: 'getLessonEditor', lessonId }) as {
      blocks: { type: string }[];
    };
    expect(reopened.blocks.map((block) => block.type)).toEqual([
      'knowledge_check', 'predict', 'summary', 'references', 'comparison',
    ]);
  });

  it('rejects invalid rich blocks instead of storing them', async () => {
    await expect(handleAdminStudioAction(authority, {
      action: 'saveLessonBlocks',
      lessonId,
      blocks: [{
        type: 'knowledge_check',
        payload: {
          question: 'Doğru seçeneği olmayan soru?',
          options: [
            { label: 'Seçenek A', correct: false },
            { label: 'Seçenek B', correct: false },
          ],
          explanation: 'Doğru yok.',
        },
      }],
    })).rejects.toMatchObject({ status: 400 });
  });
});
