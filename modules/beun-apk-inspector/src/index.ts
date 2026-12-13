import { requireOptionalNativeModule } from 'expo-modules-core';

export interface ApkInspection {
  readonly packageName: string;
  readonly versionCode: number;
  readonly versionName: string;
  readonly minSdk: number;
  readonly abis: string[];
  readonly certificateSha256: string[];
  readonly signatureMatchesCurrent: boolean;
  readonly packageMatches: boolean;
  readonly versionMatches: boolean;
  readonly minSdkCompatible: boolean;
  readonly abiCompatible: boolean;
}

interface InspectorNativeModule {
  verifyFile?(apkPath: string, expectedSha256: string, expectedSize: number): Promise<boolean>;
  inspect(
    apkPath: string,
    expectedPackage: string | null,
    expectedVersionCode: number,
    manifestMinSdk: number,
    manifestAbis: string[],
  ): Promise<ApkInspection>;
}

export async function verifyApkFileBeforeInstall(apkPath: string, sha256: string, size: number): Promise<boolean> {
  if (!nativeModule?.verifyFile) throw new Error('APK_INTEGRITY_UNAVAILABLE');
  try {
    return await nativeModule.verifyFile(apkPath, sha256, size);
  } catch {
    throw new Error('APK_INTEGRITY_UNAVAILABLE');
  }
}

const nativeModule = requireOptionalNativeModule<InspectorNativeModule>('BeunApkInspector');

export function isApkInspectorAvailable(): boolean {
  return nativeModule !== null;
}

export async function inspectApkBeforeInstall(input: {
  readonly apkPath: string;
  readonly expectedPackage: string;
  readonly expectedVersionCode: number;
  readonly minSdk: number;
  readonly abis: readonly string[];
}): Promise<ApkInspection> {
  if (!nativeModule) throw new Error('APK_INSPECTOR_UNAVAILABLE');
  return nativeModule.inspect(
    input.apkPath,
    input.expectedPackage,
    input.expectedVersionCode,
    input.minSdk,
    [...input.abis],
  );
}
