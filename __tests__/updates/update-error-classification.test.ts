import {
  ApkUpdateError, APK_UPDATE_ERROR_CODES, classifyApkUpdateError, describeApkUpdateError,
} from '@/features/updates/domain/updateErrors';

describe('A02-NEW-03 typed updater error classification', () => {
  test('typed errors keep their code and use it as the message', () => {
    const error = new ApkUpdateError('INSUFFICIENT_STORAGE');
    expect(error.message).toBe('INSUFFICIENT_STORAGE');
    expect(classifyApkUpdateError(error)).toBe('INSUFFICIENT_STORAGE');
  });

  test('legacy string-message errors are recognised', () => {
    expect(classifyApkUpdateError(new Error('CHECKSUM_MISMATCH'))).toBe('CHECKSUM_MISMATCH');
    expect(classifyApkUpdateError(new Error('INSTALL_UNSUPPORTED_PLATFORM'), 'UNSUPPORTED_PLATFORM')).toBe('UNSUPPORTED_PLATFORM');
  });

  test.each([
    ['open failed: ENOSPC (No space left on device)', 'INSUFFICIENT_STORAGE'],
    ['java.lang.SecurityException: Neither user 10 nor current process has android.permission.REQUEST_INSTALL_PACKAGES', 'INSTALL_PERMISSION_REQUIRED'],
    ['INSTALL_PARSE_FAILED_NOT_APK', 'INVALID_PACKAGE'],
    ['Network request failed', 'NETWORK'],
  ])('classifies native text %j as %s', (text, expected) => {
    expect(classifyApkUpdateError(new Error(text))).toBe(expected);
  });

  test('unknown failures are NEVER misclassified as permission required', () => {
    for (const text of ['content uri resolution failed', 'hash computation crashed', 'IO error', 'inspector exploded']) {
      expect(classifyApkUpdateError(new Error(text))).toBe('INSTALL_FAILED');
    }
    expect(classifyApkUpdateError(undefined)).toBe('INSTALL_FAILED');
    expect(classifyApkUpdateError(null, 'DOWNLOAD_FAILED')).toBe('DOWNLOAD_FAILED');
  });

  test('only the permission code yields the permission instruction', () => {
    for (const code of APK_UPDATE_ERROR_CODES) {
      const message = describeApkUpdateError(code);
      expect(message.length).toBeGreaterThan(0);
      if (code !== 'INSTALL_PERMISSION_REQUIRED') expect(message).not.toMatch(/bilinmeyen uygulama/);
    }
  });
});
