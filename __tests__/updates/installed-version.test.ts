import { resolveInstalledVersion, classifyReleaseAvailability } from '@/features/updates/domain/installedVersion';

describe('installed version source', () => {
  it('uses installed native values over Expo configuration', () => {
    expect(resolveInstalledVersion('android', '0.1.2', '9', '0.1.3', 10)).toEqual({ name: '0.1.2', code: 9 });
  });

  it('uses Expo configuration on web, validating the code', () => {
    expect(resolveInstalledVersion('web', null, null, '0.1.3', 10)).toEqual({ name: '0.1.3', code: 10 });
    expect(resolveInstalledVersion('web', null, null, null, -1)).toEqual({ name: null, code: null });
  });

  it('does not treat native configuration as proof of an installed build', () => {
    expect(resolveInstalledVersion('android', null, null, '0.1.3', 10)).toEqual({ name: null, code: null });
    expect(resolveInstalledVersion('android', '0.1.3', '1.5', '0.1.3', 10)).toEqual({ name: '0.1.3', code: null });
  });
});

describe('release availability', () => {
  it('distinguishes missing and incompatible releases from verified current versions', () => {
    const stable = { packageName: 'dev.beun.academy', channel: 'stable', versionCode: 10 };
    expect(classifyReleaseAvailability(null, 'dev.beun.academy', 10)).toBe('unavailable');
    expect(classifyReleaseAvailability({ ...stable, packageName: 'other' }, 'dev.beun.academy', 10)).toBe('unavailable');
    expect(classifyReleaseAvailability({ ...stable, channel: 'internal-test' }, 'dev.beun.academy', 10)).toBe('unavailable');
    expect(classifyReleaseAvailability(stable, 'dev.beun.academy', 10)).toBe('current');
    expect(classifyReleaseAvailability({ ...stable, versionCode: 11 }, 'dev.beun.academy', 10)).toBe('newer');
    expect(classifyReleaseAvailability(stable, 'dev.beun.academy', null)).toBe('unavailable');
  });
});
