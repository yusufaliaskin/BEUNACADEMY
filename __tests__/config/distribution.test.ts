import { isInAppApkUpdateSupported, resolveDistributionChannel } from '@/config/distribution';

describe('distribution channel', () => {
  it('defaults to development and accepts explicit channels', () => {
    expect(resolveDistributionChannel(undefined)).toBe('development');
    expect(resolveDistributionChannel('unknown')).toBe('development');
    expect(resolveDistributionChannel('github')).toBe('github');
    expect(resolveDistributionChannel('play')).toBe('play');
  });

  it('allows in-app APK updates only for development and GitHub standalone', () => {
    expect(isInAppApkUpdateSupported('development')).toBe(true);
    expect(isInAppApkUpdateSupported('github')).toBe(true);
    expect(isInAppApkUpdateSupported('play')).toBe(false);
  });
});
