import { isNewerVersionCode, parseVersionCode } from './version';

export function classifyReleaseAvailability(
  manifest: { packageName: string; channel: string; versionCode: number } | null,
  applicationId: string, installedCode: number | null,
): 'unavailable' | 'current' | 'newer' {
  if (!manifest || !applicationId || manifest.packageName !== applicationId || manifest.channel !== 'stable' ||
      installedCode === null || !Number.isInteger(installedCode) || installedCode <= 0 ||
      !Number.isInteger(manifest.versionCode) || manifest.versionCode <= 0) return 'unavailable';
  return isNewerVersionCode(manifest.versionCode, installedCode) ? 'newer' : 'current';
}

export function resolveInstalledVersion(
  platform: string, nativeName: string | null, nativeCode: string | null,
  configName: string | null, configCode: number | null,
): { name: string | null; code: number | null } {
  const web = platform === 'web';
  const name = web ? configName : nativeName;
  const code = web ? parseVersionCode(configCode == null ? null : String(configCode)) : parseVersionCode(nativeCode);
  return { name: name?.trim() || null, code };
}
