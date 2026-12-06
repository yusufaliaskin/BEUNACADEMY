import {
  assertChannelMatchesAppEnv,
  isInAppApkUpdateSupported as supportsApkUpdates,
  isUpdatePreviewAllowed,
  resolveDistributionChannel,
  type AppEnvironment,
  type DistributionChannel,
} from './distributionCore';

export type { DistributionChannel } from './distributionCore';
export { resolveDistributionChannel } from './distributionCore';

const isDevelopmentBuild =
  typeof __DEV__ !== 'undefined' ? Boolean(__DEV__) : process.env.NODE_ENV !== 'production';

export const DISTRIBUTION_CHANNEL: DistributionChannel = resolveDistributionChannel(
  process.env.EXPO_PUBLIC_DISTRIBUTION_CHANNEL,
  isDevelopmentBuild,
);

const appEnv = (process.env.EXPO_PUBLIC_APP_ENV ?? (isDevelopmentBuild ? 'development' : 'production')) as AppEnvironment;
assertChannelMatchesAppEnv(DISTRIBUTION_CHANNEL, appEnv);

export function isInAppApkUpdateSupported(channel: DistributionChannel = DISTRIBUTION_CHANNEL): boolean {
  return supportsApkUpdates(channel);
}

export const UPDATE_PREVIEW_ALLOWED = isUpdatePreviewAllowed(
  typeof __DEV__ !== 'undefined' ? Boolean(__DEV__) : isDevelopmentBuild,
  DISTRIBUTION_CHANNEL,
);
