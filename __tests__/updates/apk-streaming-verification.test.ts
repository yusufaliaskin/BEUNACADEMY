/* eslint-disable import/first -- mocks must be registered before importing the native-dependent service. */
const mockVerify = jest.fn();
const mockDelete = jest.fn();
const mockArrayBuffer = jest.fn();

jest.mock('@/config/distribution', () => ({ isInAppApkUpdateSupported: () => true }));
jest.mock('../../modules/beun-apk-inspector/src', () => ({ verifyApkFileBeforeInstall: (...args: unknown[]) => mockVerify(...args) }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  Directory: class { exists = true; create() {} },
  File: class {
    static createDownloadTask() {
      return { downloadAsync: async () => ({ uri: 'file:///download.apk', delete: mockDelete, arrayBuffer: mockArrayBuffer }) };
    }
    exists = false;
    delete() {}
  },
}));
jest.mock('expo-file-system/legacy', () => ({ getContentUriAsync: jest.fn() }));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

import { startApkDownload } from '@/features/updates/services/apkUpdateService';
import type { UpdateCandidate } from '@/features/updates/data/githubReleaseRepository';

const candidate = {
  apkUrl: 'https://example.test/app.apk',
  manifest: { apkFileName: 'BEUN-Academy-v0.1.2.apk', sha256: 'a'.repeat(64), sizeBytes: 3 },
} as UpdateCandidate;

beforeEach(() => jest.clearAllMocks());

test('verifies downloaded bytes through the native streaming verifier without loading the APK into JS memory', async () => {
  mockVerify.mockResolvedValue(true);
  await expect(startApkDownload(candidate, () => {}).promise).resolves.toEqual({ fileUri: 'file:///download.apk' });
  expect(mockVerify).toHaveBeenCalledWith('file:///download.apk', 'a'.repeat(64), 3);
  expect(mockArrayBuffer).not.toHaveBeenCalled();
});

test('rejects and cleans up a download when native integrity validation fails', async () => {
  mockVerify.mockResolvedValue(false);
  await expect(startApkDownload(candidate, () => {}).promise).rejects.toThrow('CHECKSUM_MISMATCH');
  expect(mockDelete).toHaveBeenCalledTimes(1);
});
