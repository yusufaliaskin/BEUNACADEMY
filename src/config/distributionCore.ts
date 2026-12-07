export type DistributionChannel = 'development' | 'github' | 'play' | 'internal';
export type AppEnvironment = 'development' | 'staging' | 'production';

/**
 * Fail-closed channel resolution shared by app.config.ts and the runtime bundle.
 *
 * - Production builds must declare `github` or `play`.
 * - `development` is only accepted while the build itself is a development build.
 * - Unknown/missing values are rejected in production, never silently mapped to development.
 */
export function resolveDistributionChannel(
  raw: string | undefined,
  isDevelopmentBuild: boolean,
): DistributionChannel {
  if (raw === 'github' || raw === 'play' || raw === 'internal') return raw;
  if (raw === 'development') {
    if (!isDevelopmentBuild) {
      throw new Error('EXPO_PUBLIC_DISTRIBUTION_CHANNEL=development is not allowed in a production build.');
    }
    return 'development';
  }
  if (isDevelopmentBuild) return 'development';
  throw new Error('EXPO_PUBLIC_DISTRIBUTION_CHANNEL must be explicitly set to github or play in a production build.');
}

export function assertChannelMatchesAppEnv(channel: DistributionChannel, appEnv: AppEnvironment): void {
  if (appEnv === 'production' && channel === 'development') {
    throw new Error('APP_ENV=production requires a github or play distribution channel.');
  }
  if (channel === 'internal' && appEnv !== 'staging') {
    throw new Error('The internal distribution channel requires APP_ENV=staging.');
  }
}

export function isInAppApkUpdateSupported(channel: DistributionChannel): boolean {
  return channel === 'development' || channel === 'github';
}

/** Expo's android.permissions list for a given channel. */
export function resolveAndroidPermissions(channel: DistributionChannel): string[] {
  return isInAppApkUpdateSupported(channel) ? ['REQUEST_INSTALL_PACKAGES'] : [];
}

/** Explicit removals merged into the native manifest by Expo config. */
export function resolveBlockedAndroidPermissions(channel: DistributionChannel): string[] {
  const blocked = ['android.permission.RECORD_AUDIO'];
  if (!isInAppApkUpdateSupported(channel)) blocked.push('android.permission.REQUEST_INSTALL_PACKAGES');
  return blocked;
}

/** Update preview fixtures are development-only and never available on Play builds. */
export function isUpdatePreviewAllowed(isDev: boolean, channel: DistributionChannel): boolean {
  return isDev && isInAppApkUpdateSupported(channel);
}
