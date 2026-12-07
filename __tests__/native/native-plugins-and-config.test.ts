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
    expect(config.name).toBe('BEÜN Academy');
    expect(config.version).toBe('0.1.2');
    expect(config.android.versionCode).toBe(3);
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
