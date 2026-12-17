import type { ConfigContext, ExpoConfig } from 'expo/config';

// Duplicated intentionally: Expo transpiles only this entry file, so a relative
// TypeScript import would fail at config load time. The runtime counterpart is
// src/config/distributionCore.ts and the same cases are covered by tests.
type DistributionChannel = 'development' | 'github' | 'play' | 'internal';

function resolveDistributionChannel(raw: string | undefined, isDevelopmentBuild: boolean): DistributionChannel {
  if (raw === 'github' || raw === 'play' || raw === 'internal') return raw;
  if (raw === 'development') {
    if (!isDevelopmentBuild) throw new Error('EXPO_PUBLIC_DISTRIBUTION_CHANNEL=development is not allowed in a production build.');
    return 'development';
  }
  if (isDevelopmentBuild) return 'development';
  throw new Error('EXPO_PUBLIC_DISTRIBUTION_CHANNEL must be explicitly set to github or play in a production build.');
}

function isApkUpdateSupported(channel: DistributionChannel): boolean {
  return channel === 'development' || channel === 'github';
}

const rawAppEnv = process.env.EXPO_PUBLIC_APP_ENV;
const APP_ENV = rawAppEnv === 'production' || rawAppEnv === 'staging' ? rawAppEnv : 'development';
const DISTRIBUTION_CHANNEL = resolveDistributionChannel(
  process.env.EXPO_PUBLIC_DISTRIBUTION_CHANNEL,
  APP_ENV !== 'production',
);
if (APP_ENV === 'production' && DISTRIBUTION_CHANNEL === 'development') {
  throw new Error('APP_ENV=production requires a github or play distribution channel.');
}
const IS_INTERNAL_QA = DISTRIBUTION_CHANNEL === 'internal';
if (IS_INTERNAL_QA && APP_ENV !== 'staging') {
  throw new Error('The internal distribution channel requires APP_ENV=staging.');
}
// Google Play forbids self-updating binaries: the installer permission is removed
// explicitly through blockedPermissions as well as omitted from permissions.
const ANDROID_PERMISSIONS = isApkUpdateSupported(DISTRIBUTION_CHANNEL) ? ['REQUEST_INSTALL_PACKAGES'] : [];
const BLOCKED_ANDROID_PERMISSIONS = [
  'android.permission.RECORD_AUDIO',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.CAMERA',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_APP_BADGE',
  'com.anddoes.launcher.permission.UPDATE_COUNT',
  'com.android.launcher.permission.INSTALL_SHORTCUT',
  'com.android.launcher.permission.READ_SETTINGS',
  'com.android.launcher.permission.UNINSTALL_SHORTCUT',
  'com.android.launcher.permission.WRITE_SETTINGS',
  'com.htc.launcher.permission.READ_SETTINGS',
  'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.huawei.android.launcher.permission.CHANGE_BADGE',
  'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS',
  'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.oppo.launcher.permission.READ_SETTINGS',
  'com.oppo.launcher.permission.WRITE_SETTINGS',
  'com.sec.android.provider.badge.permission.READ',
  'com.sec.android.provider.badge.permission.WRITE',
  'com.sonyericsson.home.permission.BROADCAST_BADGE',
  'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'me.everything.badger.permission.BADGE_COUNT_READ',
  'me.everything.badger.permission.BADGE_COUNT_WRITE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  ...(isApkUpdateSupported(DISTRIBUTION_CHANNEL) ? [] : ['android.permission.REQUEST_INSTALL_PACKAGES']),
];

// Expo inlines EXPO_PUBLIC_* variables. Reject invalid credentials before Metro
// can embed them, including values in the legacy variable read by older setups.
for (const name of ['EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
  const value = process.env[name]?.trim();
  if (value && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error(`${name} must contain a Supabase publishable key.`);
  }
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
if (supabaseUrl) {
  let parsed: URL;
  try {
    parsed = new URL(supabaseUrl);
  } catch {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must contain a valid endpoint URL.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL must contain an endpoint URL without credentials or parameters.');
  }
}

/**
 * Safe development identifier.
 * Production `com.beun.academy` must NOT be used without institutional domain verification.
 */
const DEV_BUNDLE_IDENTIFIER = 'dev.beun.academy';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'BEUN Academy',
  slug: 'beun-academy',
  version: '0.1.3',
  // Separate deep-link schemes prevent OAuth callbacks from crossing between the
  // development client and the standalone app. Standalone builds set APP_ENV=production.
  scheme: IS_INTERNAL_QA ? 'beunacademy-qa' : APP_ENV === 'production' ? 'beunacademy' : 'beunacademy-dev',
  icon: './assets/brand/app-icon.png',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#0B1530',
  ios: {
    supportsTablet: true,
    bundleIdentifier: DEV_BUNDLE_IDENTIFIER,
    infoPlist: {
      CFBundleDevelopmentRegion: 'tr',
      CFBundleLocalizations: ['tr'],
      CFBundleDisplayName: 'BEUN Academy',
    },
  },
  android: {
    package: DEV_BUNDLE_IDENTIFIER,
    // Monotonically increasing. 9 is the published production artifact (0.1.2, signed with the
    // approved release certificate); a release may never reuse or lower a shipped number because
    // the in-app update gate compares versionCode strictly (releaseManifest.ts evaluateUpdateGate).
    versionCode: 10,
    permissions: ANDROID_PERMISSIONS,
    blockedPermissions: BLOCKED_ANDROID_PERMISSIONS,
    adaptiveIcon: {
      backgroundColor: '#FFFFFF',
      foregroundImage: './assets/brand/adaptive-icon-foreground.png',
      monochromeImage: './assets/brand/adaptive-icon-monochrome.png',
    },
  },
  web: {
    bundler: 'metro',
    backgroundColor: '#0B1530',
    themeColor: '#0B1530',
    splash: {
      backgroundColor: '#0B1530',
      resizeMode: 'contain',
      image: './assets/brand/kurumsallogo-tr.png',
    },
    // Mobile-first product: the web preview is a client SPA. Static SSR added a
    // second Metro module registry that desynchronized in dev ("unknown module").
    output: 'single',
  },
  plugins: [
    ['expo-router', { root: './src/app' }],
    './plugins/with-release-signing.js',
    './plugins/with-dev-application-id.js',
    './plugins/with-gradle-capacity.js',
    './plugins/with-internal-qa.js',
    './plugins/with-native-product.js',
    './plugins/with-network-security.js',
    'expo-status-bar',
    ['expo-splash-screen', {
      backgroundColor: '#0B1530',
      image: './assets/brand/kurumsallogo-tr.png',
      imageWidth: 160,
      resizeMode: 'contain',
      dark: {
        backgroundColor: '#0B1530',
        image: './assets/brand/kurumsallogo-tr.png',
      },
    }],
    'expo-font',
    'expo-secure-store',
    'expo-sqlite',
    './plugins/with-secure-store-backup.js',
    ['expo-image-picker', {
      photosPermission: 'Profil fotoğrafınızı seçmek için galeri erişimi kullanılır.',
    }],
    'expo-web-browser',
    'expo-localization',
    'expo-video',
    ['expo-notifications', {
      icon: './assets/brand/notification-icon.png',
      color: '#0032A0',
      defaultChannel: 'announcements',
    }],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    appEnv: APP_ENV,
    distributionChannel: DISTRIBUTION_CHANNEL,
    defaultLocale: 'tr-TR',
  },
});
