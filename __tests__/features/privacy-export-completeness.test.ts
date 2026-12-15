/* eslint-disable import/first */
const mockClientHolder: { result: unknown } = { result: null };
const mockWrite = jest.fn();

jest.mock('@/services/supabase/client', () => ({
  getSupabaseClient: () => mockClientHolder.result,
}));
jest.mock('expo-file-system', () => ({
  Directory: class { exists = true; create() {} },
  File: class { uri = 'file:///cache/exports/export.json'; write(content: string) { mockWrite(content); } },
  Paths: { cache: 'cache' },
}));

import { exportAccountData } from '@/features/privacy/data/privacyRepository';

function clientFailingOn(failingTable: string | null) {
  return {
    ok: true,
    data: {
      from: (table: string) => ({
        select: () => ({
          eq: async () => (table === failingTable
            ? { data: null, error: { code: '42501', message: 'permission denied for table secret_internal' } }
            : { data: [{ id: `${table}-row` }], error: null }),
        }),
      }),
    },
  };
}

beforeEach(() => mockWrite.mockClear());

test('writes the export only when every dataset reads successfully', async () => {
  mockClientHolder.result = clientFailingOn(null);
  await expect(exportAccountData('user-1', 'a@b.c')).resolves.toEqual(expect.any(String));
  expect(mockWrite).toHaveBeenCalledTimes(1);
});

test('A02-NEW-04: a failed dataset read rejects with a typed error and writes no file', async () => {
  mockClientHolder.result = clientFailingOn('learning_notes');
  await expect(exportAccountData('user-1', 'a@b.c')).rejects.toMatchObject({
    name: 'AppError',
    messageKey: 'privacy.exportIncomplete',
    details: { table: 'learning_notes' },
  });
  expect(mockWrite).not.toHaveBeenCalled();
});

test('A02-NEW-04: the error never leaks raw database details', async () => {
  mockClientHolder.result = clientFailingOn('enrollments');
  const error = await exportAccountData('user-1', null).catch((e: unknown) => e);
  expect(JSON.stringify(error)).not.toContain('secret_internal');
  expect(String((error as Error).message)).not.toContain('secret_internal');
});

test('A02-NEW-04: a missing Supabase client rejects instead of exporting empty datasets', async () => {
  mockClientHolder.result = { ok: false, error: new Error('no client') };
  await expect(exportAccountData('user-1', null)).rejects.toMatchObject({
    name: 'AppError',
    messageKey: 'privacy.exportIncomplete',
  });
  expect(mockWrite).not.toHaveBeenCalled();
});
