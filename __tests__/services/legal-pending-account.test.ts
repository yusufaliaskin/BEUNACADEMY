import { markPendingLegalAcceptance, consumePendingLegalAcceptance, clearPendingLegalAcceptance } from '@/features/legal/data/legalRepository';
import { Platform } from 'react-native';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (key: string, value: string) => { mockStore.set(key, value); }),
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  deleteItemAsync: jest.fn(async (key: string) => { mockStore.delete(key); }),
}));

beforeEach(() => { mockStore.clear(); jest.replaceProperty(Platform, 'OS', 'ios'); });
afterEach(() => jest.restoreAllMocks());

test('pending acceptance is account bound and survives another account and retry', async () => {
  await markPendingLegalAcceptance(['terms-v1'], 'account-a');
  expect(mockStore.size).toBe(1);
  expect(await consumePendingLegalAcceptance('account-b')).toEqual([]);
  expect(await consumePendingLegalAcceptance('account-a')).toEqual(['terms-v1']);
  expect(await consumePendingLegalAcceptance('account-a')).toEqual(['terms-v1']);
  await clearPendingLegalAcceptance('account-a');
  expect(await consumePendingLegalAcceptance('account-a')).toEqual([]);
});

test('unbound and legacy pending records never apply to an account', async () => {
  await markPendingLegalAcceptance(['terms-v1']);
  expect(await consumePendingLegalAcceptance('account-a')).toEqual([]);
  mockStore.set('beun.pending.legal.acceptance.v1', JSON.stringify({ documentIds: ['terms-v1'] }));
  expect(await consumePendingLegalAcceptance('account-a')).toEqual([]);
});
