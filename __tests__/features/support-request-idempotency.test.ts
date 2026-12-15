/* eslint-disable import/first */
const mockClientHolder: { client: unknown } = { client: null };

jest.mock('@/services/supabase/client', () => ({
  getSupabaseClient: () => ({ ok: true, data: mockClientHolder.client }),
}));

import { createSupportRequest } from '@/features/support/data/supportRepository';

const rpc = jest.fn();
const insert = jest.fn();
const single = jest.fn();
const select = jest.fn(() => ({ single }));

function installClient() {
  mockClientHolder.client = {
    rpc,
    from: () => ({ insert }),
  };
}

const input = {
  category: 'technical' as const,
  subject: 'Konu başlığı',
  description: 'Bu bir açıklama metnidir.',
};
const requestKey = 'support-request:1765000000000:7';
const legacyRow = {
  id: '0123456789abcdef',
  user_id: 'user-1',
  category: 'technical',
  subject: 'Konu başlığı',
  description: 'Bu bir açıklama metnidir.',
  status: 'open',
  admin_response: null,
  created_at: '2026-12-12T10:00:00.000Z',
  updated_at: '2026-12-12T10:00:00.000Z',
};

beforeEach(() => {
  rpc.mockReset();
  insert.mockReset().mockReturnValue({ select });
  select.mockClear();
  single.mockReset();
  installClient();
});

test('submits through the idempotency RPC with the stable request key', async () => {
  rpc.mockResolvedValue({
    data: {
      id: 'aaaaaaaaaaaaaaaa',
      status: 'open',
      requestKey,
      createdAt: '2026-12-12T10:00:00.000Z',
      duplicate: true,
    },
    error: null,
  });

  const result = await createSupportRequest('user-1', input, requestKey);

  expect(rpc).toHaveBeenCalledWith('api_submit_support_request', {
    p_request_key: requestKey,
    p_category: 'technical',
    p_subject: 'Konu başlığı',
    p_description: 'Bu bir açıklama metnidir.',
  });
  expect(insert).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    id: 'aaaaaaaaaaaaaaaa',
    userId: 'user-1',
    category: 'technical',
    status: 'open',
    createdAt: '2026-12-12T10:00:00.000Z',
  });
});

test('fails closed with a PENDING AppError and never direct-inserts while the RPC is missing on hosted', async () => {
  rpc.mockResolvedValue({
    data: null,
    error: {
      code: 'PGRST202',
      message: 'Could not find the function public.api_submit_support_request(p_category, p_description, p_request_key, p_subject) in the schema cache',
    },
  });
  single.mockResolvedValue({ data: legacyRow, error: null });

  await expect(createSupportRequest('user-1', input, requestKey)).rejects.toMatchObject({
    name: 'AppError',
    code: 'PENDING',
    messageKey: 'support.submitUnavailable',
    retryable: true,
  });
  expect(insert).not.toHaveBeenCalled();
});

test('also fails closed on 42883 without a direct insert', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '42883', message: 'function does not exist' } });
  await expect(createSupportRequest('user-1', input, requestKey)).rejects.toMatchObject({ code: 'PENDING' });
  expect(insert).not.toHaveBeenCalled();
});

test('surfaces SUPPORT_REQUEST_KEY_CONFLICT as a typed, non-retryable conflict', async () => {
  rpc.mockResolvedValue({
    data: null,
    error: { code: '22023', message: 'SUPPORT_REQUEST_KEY_CONFLICT' },
  });

  await expect(createSupportRequest('user-1', input, requestKey)).rejects.toMatchObject({
    name: 'AppError',
    code: 'CONFLICT',
    messageKey: 'support.requestKeyConflict',
    retryable: false,
    causeCode: 'SUPPORT_REQUEST_KEY_CONFLICT',
  });
  expect(insert).not.toHaveBeenCalled();
});

test.each([
  ['AUTH_REQUIRED', '28000', 'AUTH_REQUIRED'],
  ['ACCOUNT_INACTIVE', '42501', 'FORBIDDEN'],
  ['INVALID_REQUEST_KEY', '22023', 'VALIDATION'],
  ['INVALID_CATEGORY', '22023', 'VALIDATION'],
  ['INVALID_SUBJECT', '22023', 'VALIDATION'],
  ['INVALID_DESCRIPTION', '22023', 'VALIDATION'],
])('maps %s (%s) to a typed %s error with a localized message', async (token, sqlstate, expectedCode) => {
  rpc.mockResolvedValue({ data: null, error: { code: sqlstate, message: token } });

  await expect(createSupportRequest('user-1', input, requestKey)).rejects.toMatchObject({
    name: 'AppError',
    code: expectedCode,
    causeCode: token,
  });
});

test('rejects an empty request key before calling the server', async () => {
  await expect(createSupportRequest('user-1', input, '   ')).rejects.toMatchObject({
    code: 'VALIDATION',
    causeCode: 'INVALID_REQUEST_KEY',
  });
  expect(rpc).not.toHaveBeenCalled();
});
