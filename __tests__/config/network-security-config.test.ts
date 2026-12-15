import fs from 'node:fs';
import os from 'node:os';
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

  it('wires each XML constant to the correct source set (not just that both exist)', () => {
    // A-2/V19-60: tests 1-2 read the *constants*, so swapping which constant is written to which
    // source set stayed green even though release would then ship cleartext=true. Assert the calls.
    const src = fs.readFileSync(path.join(ROOT, 'plugins/with-network-security.js'), 'utf8');
    expect(src).toMatch(/writeResource\(\s*root,\s*'main',\s*RELEASE_NETWORK_XML\s*\)/);
    expect(src).toMatch(/writeResource\(\s*root,\s*'debug',\s*DEBUG_NETWORK_XML\s*\)/);
    // The dangerous inversion must not be present in any form.
    expect(src).not.toMatch(/writeResource\(\s*root,\s*'main',\s*DEBUG_NETWORK_XML\s*\)/);
    expect(src).not.toMatch(/writeResource\(\s*root,\s*'debug',\s*RELEASE_NETWORK_XML\s*\)/);
  });

  it('executes the dangerous mod to write RELEASE_NETWORK_XML to main and DEBUG_NETWORK_XML to debug', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-netsec-'));
    try {
      const configured = plugin({ name: 'BEÜN Academy', slug: 'beun-academy' });
      const dangerousMod = configured.mods?.android?.dangerous;
      expect(typeof dangerousMod).toBe('function');

      await dangerousMod({
        ...configured,
        modRequest: {
          platformProjectRoot: tmpRoot,
          projectRoot: tmpRoot,
          modName: 'dangerous',
          platform: 'android',
          introspect: false,
        },
        modResults: {},
      });

      const mainXmlPath = path.join(tmpRoot, 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml');
      const debugXmlPath = path.join(tmpRoot, 'app', 'src', 'debug', 'res', 'xml', 'network_security_config.xml');
      expect(fs.existsSync(mainXmlPath)).toBe(true);
      expect(fs.existsSync(debugXmlPath)).toBe(true);

      const mainXml = fs.readFileSync(mainXmlPath, 'utf8');
      const debugXml = fs.readFileSync(debugXmlPath, 'utf8');
      expect(mainXml).toBe(plugin.RELEASE_NETWORK_XML);
      expect(mainXml).toMatch(/<base-config cleartextTrafficPermitted="false"/);
      expect(mainXml).not.toContain('cleartextTrafficPermitted="true"');

      expect(debugXml).toBe(plugin.DEBUG_NETWORK_XML);
      expect(debugXml).toContain('cleartextTrafficPermitted="true"');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('executes the manifest mod to attach @xml/network_security_config without clobbering an explicit attribute', async () => {
    const configured = plugin({ name: 'BEÜN Academy', slug: 'beun-academy' });
    const manifestMod = configured.mods?.android?.manifest;
    expect(typeof manifestMod).toBe('function');

    const freshManifest = { manifest: { application: [{ $: {} as Record<string, string> }] } };
    const updated = await manifestMod({
      ...configured,
      modRequest: {
        platformProjectRoot: ROOT,
        projectRoot: ROOT,
        modName: 'manifest',
        platform: 'android',
        introspect: false,
      },
      modResults: freshManifest,
    });
    expect(updated.modResults.manifest.application[0].$['android:networkSecurityConfig']).toBe(
      '@xml/network_security_config',
    );

    const preconfiguredManifest = {
      manifest: { application: [{ $: { 'android:networkSecurityConfig': '@xml/custom_override' } }] },
    };
    const preserved = await manifestMod({
      ...configured,
      modRequest: {
        platformProjectRoot: ROOT,
        projectRoot: ROOT,
        modName: 'manifest',
        platform: 'android',
        introspect: false,
      },
      modResults: preconfiguredManifest,
    });
    expect(preserved.modResults.manifest.application[0].$['android:networkSecurityConfig']).toBe(
      '@xml/custom_override',
    );
  });

  it('does not opt the app config itself into cleartext traffic', () => {
    const config = loadAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'github',
    });
    expect(config.android?.usesCleartextTraffic).not.toBe(true);
  });
});

// A-1/V19-60: the plugin has never run on this host, so the generated project carries no config and
// the merge outcome is repo-inferred, not build-proven. When a prebuild IS present, gate on the real
// files instead of a comment; otherwise skip so the suite stays honest about the inert state.
// (Jest 30.5.2 in this config does not expose describe.skipIf, so the equivalent describe.skip gate
// is used — same prebuild-polarity behaviour, no version-specific API.)
const GENERATED_MAIN = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml');
const GENERATED_DEBUG = path.join(ROOT, 'android', 'app', 'src', 'debug', 'res', 'xml', 'network_security_config.xml');
const generatedProjectExists = fs.existsSync(GENERATED_MAIN) && fs.existsSync(GENERATED_DEBUG);

const describeGenerated = generatedProjectExists ? describe : describe.skip;
describeGenerated('generated Android network security resources (prebuild-gated)', () => {
  it('writes the restrictive no-cleartext config to the release source set', () => {
    const main = fs.readFileSync(GENERATED_MAIN, 'utf8');
    expect(main).toMatch(/<base-config cleartextTrafficPermitted="false"/);
    expect(main).not.toContain('cleartextTrafficPermitted="true"');
  });

  it('confines the cleartext exception to the debug source set', () => {
    const debug = fs.readFileSync(GENERATED_DEBUG, 'utf8');
    expect(debug).toContain('cleartextTrafficPermitted="true"');
  });
});
