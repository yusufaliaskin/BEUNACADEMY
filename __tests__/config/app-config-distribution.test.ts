function loadConfig(env: Record<string, string | undefined>) {
  const previous = { ...process.env };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  jest.resetModules();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../../app.config');
    return mod.default({ config: {} });
  } finally {
    process.env = previous;
  }
}

describe('app.config distribution permission separation', () => {
  it('Play builds omit and explicitly block REQUEST_INSTALL_PACKAGES', () => {
    const config = loadConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'play',
    });
    expect(config.android.permissions).not.toContain('REQUEST_INSTALL_PACKAGES');
    expect(config.android.blockedPermissions).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(config.extra.distributionChannel).toBe('play');
  });

  it('GitHub standalone keeps the installer permission', () => {
    const config = loadConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'github',
    });
    expect(config.android.permissions).toContain('REQUEST_INSTALL_PACKAGES');
    expect(config.android.blockedPermissions).not.toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(config.android.package).toBe('dev.beun.academy');
    expect(config.scheme).toBe('beunacademy');
    expect(config.extra.distributionChannel).toBe('github');
  });

  it('rejects a production build without an explicit channel', () => {
    expect(() =>
      loadConfig({
        EXPO_PUBLIC_APP_ENV: 'production',
        EXPO_PUBLIC_DISTRIBUTION_CHANNEL: undefined,
      }),
    ).toThrow(/must be explicitly set/);
  });

  it('uses an isolated internal QA scheme and disables the installer permission', () => {
    const config = loadConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'internal',
    });
    expect(config.extra.distributionChannel).toBe('internal');
    expect(config.scheme).toBe('beunacademy-qa');
    expect(config.android.permissions).toEqual([]);
    expect(config.android.blockedPermissions).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(() => loadConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'internal',
    })).toThrow(/staging/);
  });
});
