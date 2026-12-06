function loadConfig(env: Record<string, string | undefined>) {
  const previous = { ...process.env };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../../app.config');
  const config = mod.default({ config: {} });
  process.env = previous;
  return config;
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
});
