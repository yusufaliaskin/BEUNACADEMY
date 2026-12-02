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
  icon: './assets/brand/kurumsallogo-tr.png',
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
      foregroundImage: './assets/brand/kurumsallogo-tr.png',
    },
  },
  web: {
    bundler: 'metro',
    // Mobile-first product: the web preview is a client SPA. Static SSR added a
    // second Metro module registry that desynchronized in dev ("unknown module").
    output: 'single',
  },
  plugins: [
    ['expo-router', { root: './src/app' }],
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
