const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PACKAGE = 'dev.beun.academy';
const DEFAULT_SCHEME = 'beunacademy';

function buildShortcutsXml({
  targetPackage = DEFAULT_PACKAGE,
  targetClass = `${DEFAULT_PACKAGE}.MainActivity`,
  scheme = DEFAULT_SCHEME,
} = {}) {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="explore"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_explore"
    android:shortcutLongLabel="@string/shortcut_explore">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${targetPackage}"
      android:targetClass="${targetClass}"
      android:data="${scheme}:///explore" />
  </shortcut>
  <shortcut
    android:shortcutId="continue"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_continue"
    android:shortcutLongLabel="@string/shortcut_continue">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${targetPackage}"
      android:targetClass="${targetClass}"
      android:data="${scheme}:///home" />
  </shortcut>
  <shortcut
    android:shortcutId="my-learning"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_learning"
    android:shortcutLongLabel="@string/shortcut_learning">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${targetPackage}"
      android:targetClass="${targetClass}"
      android:data="${scheme}:///my-learning" />
  </shortcut>
  <shortcut
    android:shortcutId="saved"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_saved"
    android:shortcutLongLabel="@string/shortcut_saved">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${targetPackage}"
      android:targetClass="${targetClass}"
      android:data="${scheme}:///saved" />
  </shortcut>
</shortcuts>
`;
}

const STRINGS = `  <string name="shortcut_explore">Keşfet</string>
  <string name="shortcut_continue">Devam et</string>
  <string name="shortcut_learning">Öğrenimlerim</string>
  <string name="shortcut_saved">Yer imleri</string>
`;

/**
 * Registers launcher shortcuts, the stable widget deep-link scheme and shortcut
 * labels so every `expo prebuild` keeps them (android/ is generated).
 */
function withNativeProduct(config) {
  const activeScheme =
    typeof config.scheme === 'string' && config.scheme.trim()
      ? config.scheme.trim()
      : DEFAULT_SCHEME;

  const withManifest = withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults.manifest.application?.[0];
    if (application) {
      application['meta-data'] = application['meta-data'] ?? [];
      if (!application['meta-data'].some((item) => item.$['android:name'] === 'android.app.shortcuts')) {
        application['meta-data'].push({
          $: {
            'android:name': 'android.app.shortcuts',
            'android:resource': '@xml/shortcuts',
          },
        });
      }
      const addMeta = (name, resource) => {
        if (!application['meta-data'].some((item) => item.$['android:name'] === name)) {
          application['meta-data'].push({ $: { 'android:name': name, 'android:resource': resource } });
        }
      };
      addMeta('expo.modules.notifications.default_notification_icon', '@drawable/notification_icon');
      addMeta('expo.modules.notifications.default_notification_color', '@color/notification_color');
      const activity = application.activity?.find((item) => item.$['android:name'] === '.MainActivity');
      const viewFilter = activity?.['intent-filter']?.find((filter) =>
        (filter.action ?? []).some((action) => action.$['android:name'] === 'android.intent.action.VIEW'),
      );
      if (viewFilter) {
        viewFilter.data = viewFilter.data ?? [];
        for (const scheme of [DEFAULT_SCHEME, activeScheme]) {
          if (!viewFilter.data.some((data) => data.$['android:scheme'] === scheme)) {
            viewFilter.data.push({ $: { 'android:scheme': scheme } });
          }
        }
      }
    }
    return cfg;
  });

  return withDangerousMod(withManifest, [
    'android',
    async (cfg) => {
      const root = cfg.modRequest.platformProjectRoot;
      const basePackage = cfg.android?.package || DEFAULT_PACKAGE;
      const targetClass = `${basePackage}.MainActivity`;

      const mainXmlDir = path.join(root, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(mainXmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(mainXmlDir, 'shortcuts.xml'),
        buildShortcutsXml({ targetPackage: basePackage, targetClass, scheme: activeScheme }),
      );

      // Debug builds apply `.dev` applicationIdSuffix via with-dev-application-id.js.
      const debugXmlDir = path.join(root, 'app', 'src', 'debug', 'res', 'xml');
      fs.mkdirSync(debugXmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(debugXmlDir, 'shortcuts.xml'),
        buildShortcutsXml({
          targetPackage: `${basePackage}.dev`,
          targetClass,
          scheme: 'beunacademy-dev',
        }),
      );

      const stringsPath = path.join(root, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
      let strings = fs.readFileSync(stringsPath, 'utf8');
      if (!strings.includes('shortcut_explore')) {
        strings = strings.replace('</resources>', `${STRINGS}</resources>`);
        fs.writeFileSync(stringsPath, strings);
      }

      const colorsPath = path.join(root, 'app', 'src', 'main', 'res', 'values', 'colors.xml');
      let colors = fs.readFileSync(colorsPath, 'utf8');
      if (!colors.includes('notification_color')) {
        colors = colors.replace('</resources>', '  <color name="notification_color">#0032A0</color>\n</resources>');
        fs.writeFileSync(colorsPath, colors);
      }
      return cfg;
    },
  ]);
}

withNativeProduct.buildShortcutsXml = buildShortcutsXml;
module.exports = withNativeProduct;
