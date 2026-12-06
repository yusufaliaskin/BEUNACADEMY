/**
 * Distribution channel is a build-time decision, not a user setting.
 *
 * - development: Expo dev client / local builds.
 * - github: standalone release distributed through GitHub Releases (in-app APK update).
 * - play: Google Play build. Store policy forbids self-updating binaries, so the
 *   GitHub release check, download and APK installer must stay disabled and the
 *   REQUEST_INSTALL_PACKAGES permission must be excluded at build time.
 */
export type DistributionChannel = 'development' | 'github' | 'play';

export function resolveDistributionChannel(raw?: string): DistributionChannel {
  if (raw === 'github' || raw === 'play') return raw;
  return 'development';
}

export const DISTRIBUTION_CHANNEL: DistributionChannel = resolveDistributionChannel(
  process.env.EXPO_PUBLIC_DISTRIBUTION_CHANNEL,
);

/** Only development and GitHub standalone builds may self-install an APK update. */
export function isInAppApkUpdateSupported(channel: DistributionChannel = DISTRIBUTION_CHANNEL): boolean {
  return channel === 'development' || channel === 'github';
}
