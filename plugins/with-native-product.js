const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const SHORTCUTS = `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="explore"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_explore"
    android:shortcutLongLabel="@string/shortcut_explore">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetClass="dev.beun.academy.MainActivity"
      android:data="beunacademy:///explore" />
  </shortcut>
  <shortcut
    android:shortcutId="continue"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_continue"
    android:shortcutLongLabel="@string/shortcut_continue">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetClass="dev.beun.academy.MainActivity"
      android:data="beunacademy:///home" />
  </shortcut>
  <shortcut
    android:shortcutId="my-learning"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_learning"
    android:shortcutLongLabel="@string/shortcut_learning">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetClass="dev.beun.academy.MainActivity"
      android:data="beunacademy:///my-learning" />
  </shortcut>
  <shortcut
    android:shortcutId="saved"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_saved"
    android:shortcutLongLabel="@string/shortcut_saved">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetClass="dev.beun.academy.MainActivity"
      android:data="beunacademy:///saved" />
  </shortcut>
</shortcuts>
`;

const STRINGS = `  <string name="shortcut_explore">Keşfet</string>
  <string name="shortcut_continue">Devam et</string>
  <string name="shortcut_learning">Öğrenimlerim</string>
  <string name="shortcut_saved">Yer imleri</string>
`;

/**
 * Registers launcher shortcuts, the stable widget deep-link scheme and shortcut
 * labels so every `expo prebuild` keeps them (android/ is generated).
 */
module.exports = function withNativeProduct(config) {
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
        if (!viewFilter.data.some((data) => data.$['android:scheme'] === 'beunacademy')) {
          viewFilter.data.push({ $: { 'android:scheme': 'beunacademy' } });
        }
      }
    }
    return cfg;
  });

  return withDangerousMod(withManifest, [
    'android',
    async (cfg) => {
      const root = cfg.modRequest.platformProjectRoot;
      const xmlDir = path.join(root, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'shortcuts.xml'), SHORTCUTS);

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
};
