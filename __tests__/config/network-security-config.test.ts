import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

function loadAppConfig(env: Record<string, string | undefined>) {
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

describe('Android network security config (defence-in-depth hardening)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const plugin = require('../../plugins/with-network-security');

  it('exposes a release network config that fully disables cleartext', () => {
    expect(typeof plugin).toBe('function');
    const release: string = plugin.RELEASE_NETWORK_XML;
    expect(release).toContain('<network-security-config>');
    expect(release).toMatch(/<base-config cleartextTrafficPermitted="false"/);
    // Regression guard: a release authority must never carry a cleartext opt-in.
    expect(release).not.toContain('cleartextTrafficPermitted="true"');
  });

  it('keeps the cleartext exception strictly debug-scoped', () => {
    const debug: string = plugin.DEBUG_NETWORK_XML;
    // The tooling (Metro/dev server) needs cleartext, but only in a non-shipping build type.
    expect(debug).toContain('cleartextTrafficPermitted="true"');
    // The exception lives ONLY in the debug source set, never in the release authority.
    expect(plugin.RELEASE_NETWORK_XML).not.toContain('cleartextTrafficPermitted="true"');
  });

  it('points a single application attribute at the merged resource', () => {
    expect(plugin.NETWORK_SECURITY_RESOURCE).toBe('@xml/network_security_config');
    const src = fs.readFileSync(path.join(ROOT, 'plugins/with-network-security.js'), 'utf8');
    expect(src).toContain('android:networkSecurityConfig');
    expect(src).toContain("@xml/network_security_config");
    // Writes the restrictive config under src/main and the permissive overlay under src/debug.
    expect(src).toMatch(/'main'/);
    expect(src).toMatch(/'debug'/);
    expect(src).toContain('network_security_config.xml');
  });

  it('is wired through the canonical Expo config path, not hand-edited android/', () => {
    const config = loadAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'github',
    });
    expect((config.plugins as unknown[])).toContain('./plugins/with-network-security.js');
  });

  it('does not opt the app config itself into cleartext traffic', () => {
    const config = loadAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'github',
    });
    expect(config.android?.usesCleartextTraffic).not.toBe(true);
  });
});
