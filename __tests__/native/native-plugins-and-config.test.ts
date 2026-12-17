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

describe('with-native-product shortcuts dynamic package and scheme', () => {
  it('generates targetPackage, targetClass and active scheme for production, QA and dev builds', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugin = require('../../plugins/with-native-product');
    expect(typeof plugin.buildShortcutsXml).toBe('function');

    const prodXml: string = plugin.buildShortcutsXml({
      targetPackage: 'dev.beun.academy',
      targetClass: 'dev.beun.academy.MainActivity',
      scheme: 'beunacademy',
    });
    expect(prodXml).toContain('android:targetPackage="dev.beun.academy"');
    expect(prodXml).toContain('android:targetClass="dev.beun.academy.MainActivity"');
    expect(prodXml).toContain('android:data="beunacademy:///explore"');
    expect(prodXml).toContain('android:data="beunacademy:///home"');
    expect(prodXml).toContain('android:data="beunacademy:///my-learning"');
    expect(prodXml).toContain('android:data="beunacademy:///saved"');

    const qaXml: string = plugin.buildShortcutsXml({
      targetPackage: 'dev.beun.academy.qa',
      targetClass: 'dev.beun.academy.MainActivity',
      scheme: 'beunacademy-qa',
    });
    expect(qaXml).toContain('android:targetPackage="dev.beun.academy.qa"');
    expect(qaXml).toContain('android:targetClass="dev.beun.academy.MainActivity"');
    expect(qaXml).toContain('android:data="beunacademy-qa:///explore"');
    expect(qaXml).not.toContain('android:data="beunacademy:///');

    const devXml: string = plugin.buildShortcutsXml({
      targetPackage: 'dev.beun.academy.dev',
      targetClass: 'dev.beun.academy.MainActivity',
      scheme: 'beunacademy-dev',
    });
    expect(devXml).toContain('android:targetPackage="dev.beun.academy.dev"');
    expect(devXml).toContain('android:targetClass="dev.beun.academy.MainActivity"');
    expect(devXml).toContain('android:data="beunacademy-dev:///explore"');
  });

  it('with-internal-qa writes internal shortcuts.xml targeting .qa package and beunacademy-qa scheme', () => {
    const qaPluginSource = fs.readFileSync(path.join(ROOT, 'plugins/with-internal-qa.js'), 'utf8');
    expect(qaPluginSource).toContain('shortcuts.xml');
    expect(qaPluginSource).toContain('beunacademy-qa');
    expect(qaPluginSource).toContain('.qa');
  });
});

describe('app.config tablet orientation and product identity', () => {
  it('uses default orientation to support tablets/landscape while preserving product identity', () => {
    const config = loadAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_DISTRIBUTION_CHANNEL: 'play',
    });
    expect(config.name).toBe('BEUN Academy');
    // Read from the release authority instead of a literal: app.config.ts, package.json and the
    // generated APK must agree, which is also what generate-update-manifest.mjs enforces at publish.
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(config.version).toBe(pkg.version);
    // Monotonic release floor: versionCode 9 is the last published production artifact (0.1.2,
    // approved release certificate), and every accepted build advances it by exactly one, so the
    // config may never return to a shipped number.
    expect(Number.isInteger(config.android.versionCode)).toBe(true);
    expect(config.android.versionCode).toBeGreaterThanOrEqual(10);
    // app.config.ts is the only signing authority for the generated project; a hand-edited or stale
    // prebuild that disagrees would ship a different versionCode than the source declares.
    const generatedGradle = path.join(ROOT, 'android/app/build.gradle');
    if (fs.existsSync(generatedGradle)) {
      const declared = /versionCode\s+(\d+)/.exec(fs.readFileSync(generatedGradle, 'utf8'))?.[1];
      expect(Number(declared)).toBe(config.android.versionCode);
    }
    expect(config.ios.supportsTablet).toBe(true);
    expect(config.orientation).toBe('default');
  });
});

describe('Kotlin native widgets hardening contracts', () => {
  const widgetRoot = path.join(ROOT, 'modules/beun-widgets/android/src/main');

  it('WidgetRenderer resolves deep-link scheme dynamically from packageName and guards signed-out state', () => {
    const renderer = fs.readFileSync(
      path.join(widgetRoot, 'java/dev/beun/widgets/WidgetRenderer.kt'),
      'utf8',
    );
    expect(renderer).toContain('resolveScheme(context.packageName)');
    expect(renderer).toContain('beunacademy-qa');
    expect(renderer).toContain('beunacademy-dev');
    expect(renderer).toContain('setPackage(context.packageName)');
    expect(renderer).toContain('PendingIntent.FLAG_IMMUTABLE');
    expect(renderer).toContain('PendingIntent.FLAG_UPDATE_CURRENT');
    // Both statsViews and dailyViews must guard snapshot.authed to prevent signed-out leaks
    expect(renderer).toMatch(/private fun statsViews[\s\S]*?if \(snapshot\.authed\)/);
    expect(renderer).toMatch(/private fun dailyViews[\s\S]*?if \(snapshot\.authed && snapshot\.dailyGoalMinutes > 0\)/);
  });

  it('BeunWidgetsModule checks isRequestPinAppWidgetSupported synchronously before returning true', () => {
    const moduleKt = fs.readFileSync(
      path.join(widgetRoot, 'java/dev/beun/widgets/BeunWidgetsModule.kt'),
      'utf8',
    );
    expect(moduleKt).toContain('if (!manager.isRequestPinAppWidgetSupported) return@Function false');
  });

  it('provides Light/Dark widget colors and Android 12+ system corner radius', () => {
    const lightColors = fs.readFileSync(path.join(widgetRoot, 'res/values/widget_colors.xml'), 'utf8');
    const nightColorsPath = path.join(widgetRoot, 'res/values-night/widget_colors.xml');
    const dimensPath = path.join(widgetRoot, 'res/values/widget_dimens.xml');
    const dimensV31Path = path.join(widgetRoot, 'res/values-v31/widget_dimens.xml');

    expect(fs.existsSync(nightColorsPath)).toBe(true);
    expect(fs.existsSync(dimensPath)).toBe(true);
    expect(fs.existsSync(dimensV31Path)).toBe(true);

    const nightColors = fs.readFileSync(nightColorsPath, 'utf8');
    const dimensV31 = fs.readFileSync(dimensV31Path, 'utf8');
    expect(lightColors).toContain('widget_surface');
    expect(nightColors).toContain('widget_surface');
    expect(dimensV31).toContain('@android:dimen/system_app_widget_background_radius');
  });
});

describe('native ABI contract is the single source of truth', () => {
  const contractFile = path.join(ROOT, 'scripts/android/native-abi-contract.json');
  const contract = JSON.parse(fs.readFileSync(contractFile, 'utf8')) as {
    packaging: string;
    abis: string[];
    coreLibraries: string[];
    libraryAbiOverrides: Record<string, string[]>;
  };

  it('declares a four-ABI universal artifact with no unjustified per-library overrides', () => {
    expect(contract.packaging).toBe('universal');
    expect([...contract.abis].sort()).toEqual(['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']);
    // Every core library must be required; an override would silently waive 16 KiB/ELF checks.
    for (const lib of ['libhermesvm.so', 'libreactnative.so', 'libc++_shared.so',
      'libexpo-modules-core.so', 'libfbjni.so']) {
      expect(contract.coreLibraries).toContain(lib);
    }
    // Overrides are only admissible with upstream evidence (see artifacts/*/native-inventory.json).
    expect(contract.libraryAbiOverrides).toEqual({});
  });

  it('drives the gradle capacity plugin instead of a duplicated ABI list', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the config plugin is CommonJS.
    const plugin = require('../../plugins/with-gradle-capacity');
    expect(plugin.CAPACITY_PROPERTIES.reactNativeArchitectures).toBe(contract.abis.join(','));
    expect(plugin.CAPACITY_PROPERTIES['expo.android.cmakeObjectPathMax']).toBe('250');
    expect(plugin.CAPACITY_PROPERTIES['android.cmakeVersion']).toBe('3.31.6');
    expect(plugin.CAPACITY_PROPERTIES['org.gradle.workers.max']).toBe('2');
  });

  it('is consumed by the QA build, the canonical verifier and the native inspector', () => {
    const build = fs.readFileSync(path.join(ROOT, 'scripts/android/build-internal-qa.ps1'), 'utf8');
    const verify = fs.readFileSync(path.join(ROOT, 'scripts/android/verify-internal-qa.ps1'), 'utf8');
    const compat = fs.readFileSync(path.join(ROOT, 'scripts/release/apk_native_compat.py'), 'utf8');
    const canonical = fs.readFileSync(path.join(ROOT, 'scripts/release/verify-apk.cjs'), 'utf8');

    expect(build).toContain('native-abi-contract.json');
    expect(build).toContain('$abiContract.abis');
    // The build must no longer hardcode an arm64-only ABI grant.
    expect(build).not.toMatch(/-PreactNativeArchitectures=arm64-v8a/);
    expect(verify).toContain('native-abi-contract.json');
    expect(verify).toContain('$contractPath');
    expect(compat).toContain('--contract');
    expect(compat).toContain('PAGE_ALIGNMENT');
    expect(canonical).toContain('BEUN_ABI_CONTRACT');
  });

});
