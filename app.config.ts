import type { ConfigContext, ExpoConfig } from 'expo/config';

const APP_ENV = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';

/**
 * Safe development identifier.
 * Production `com.beun.academy` must NOT be used without institutional domain verification.
 */
const DEV_BUNDLE_IDENTIFIER = 'dev.beun.academy';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Beün Academy',
  slug: 'beun-academy',
  version: '1.0.0',
  scheme: 'beunacademy',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: DEV_BUNDLE_IDENTIFIER,
    infoPlist: {
      CFBundleDevelopmentRegion: 'tr',
      CFBundleLocalizations: ['tr'],
    },
  },
  android: {
    package: DEV_BUNDLE_IDENTIFIER,
    adaptiveIcon: {
      backgroundColor: '#FFFFFF',
    },
  },
  web: {
    bundler: 'metro',
    output: 'static',
  },
  plugins: [
    ['expo-router', { root: './src/app' }],
    'expo-status-bar',
    'expo-splash-screen',
    'expo-sqlite',
    'expo-secure-store',
    'expo-localization',
    'expo-video',
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    appEnv: APP_ENV,
    defaultLocale: 'tr-TR',
  },
});
