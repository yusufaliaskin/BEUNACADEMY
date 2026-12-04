export interface AppVersion {
  readonly versionName: string;
  readonly versionCode: number;
  readonly packageName: string;
}

export function parseVersionCode(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function isNewerVersionCode(candidate: number, current: number): boolean {
  return Number.isInteger(candidate) && Number.isInteger(current) && candidate > current;
}

export function isSemver(versionName: string): boolean {
  return /^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(versionName);
}

export function normalizeReleaseTag(tag: string): string {
  return tag.trim().replace(/^v/i, '');
}
