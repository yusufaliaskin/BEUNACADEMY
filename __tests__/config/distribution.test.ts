import {
  assertChannelMatchesAppEnv,
  isInAppApkUpdateSupported,
  isUpdatePreviewAllowed,
  resolveAndroidPermissions,
  resolveBlockedAndroidPermissions,
  resolveDistributionChannel,
} from '@/config/distributionCore';

describe('distribution channel', () => {
  it('accepts explicit github and play channels in production', () => {
    expect(resolveDistributionChannel('github', false)).toBe('github');
    expect(resolveDistributionChannel('play', false)).toBe('play');
  });

  it('only defaults to development in a development build', () => {
    expect(resolveDistributionChannel(undefined, true)).toBe('development');
    expect(resolveDistributionChannel('unknown', true)).toBe('development');
  });

  it('fails closed for missing, unknown or development channels in production', () => {
    expect(() => resolveDistributionChannel(undefined, false)).toThrow(/must be explicitly set/);
    expect(() => resolveDistributionChannel('unknown', false)).toThrow(/must be explicitly set/);
    expect(() => resolveDistributionChannel('development', false)).toThrow(/not allowed/);
  });

  it('keeps APP_ENV and channel consistent', () => {
    expect(() => assertChannelMatchesAppEnv('development', 'production')).toThrow(/APP_ENV=production/);
    expect(() => assertChannelMatchesAppEnv('github', 'production')).not.toThrow();
    expect(() => assertChannelMatchesAppEnv('play', 'production')).not.toThrow();
  });

  it('allows in-app APK updates only for development and GitHub standalone', () => {
    expect(isInAppApkUpdateSupported('development')).toBe(true);
    expect(isInAppApkUpdateSupported('github')).toBe(true);
    expect(isInAppApkUpdateSupported('play')).toBe(false);
  });

  it('removes the installer permission and update preview from Play builds', () => {
    expect(resolveAndroidPermissions('play')).toEqual([]);
    expect(resolveBlockedAndroidPermissions('play')).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(resolveAndroidPermissions('github')).toContain('REQUEST_INSTALL_PACKAGES');
    expect(resolveBlockedAndroidPermissions('github')).not.toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(isUpdatePreviewAllowed(true, 'development')).toBe(true);
    expect(isUpdatePreviewAllowed(false, 'development')).toBe(false);
    expect(isUpdatePreviewAllowed(true, 'play')).toBe(false);
  });

  it('isolates internal Android QA from production APK updates', () => {
    expect(resolveDistributionChannel('internal', false)).toBe('internal');
    expect(() => assertChannelMatchesAppEnv('internal', 'staging')).not.toThrow();
    expect(() => assertChannelMatchesAppEnv('internal', 'production')).toThrow(/staging/);
    expect(isInAppApkUpdateSupported('internal')).toBe(false);
    expect(resolveAndroidPermissions('internal')).toEqual([]);
    expect(resolveBlockedAndroidPermissions('internal')).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(isUpdatePreviewAllowed(true, 'internal')).toBe(false);
  });
});
