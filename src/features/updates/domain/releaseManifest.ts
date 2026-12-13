import { z } from 'zod';

const SHA256 = /^[a-f0-9]{64}$/i;

export const ReleaseManifestSchema = z.object({
  versionName: z.string().refine((value) => /^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(value), 'invalid semver'),
  versionCode: z.number().int().positive(),
  packageName: z.string().min(3),
  // internal-test is parseable so a QA package can be published and inspected; the update flow only
  // offers a release whose channel and packageName match the running installation.
  channel: z.enum(['stable', 'internal-test']),
  apkFileName: z.string().regex(/^BEUN-Academy-v\d+\.\d+\.\d+\.apk$/),
  sha256: z.string().regex(SHA256),
  /** SHA-256 of the signing certificate, for display/web asset metadata (optional for old manifests). */
  signingCertSha256: z.string().regex(SHA256).optional(),
  sizeBytes: z.number().int().positive(),
  minSdk: z.number().int().positive(),
  targetSdk: z.number().int().positive().optional(),
  /** Builds below this versionCode cannot keep using the app; the update is not dismissible. */
  minimumSupportedVersionCode: z.number().int().positive().optional(),
  supportedAbis: z.array(z.enum(['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'])).min(1),
  publishedAt: z.string().datetime({ offset: true }),
  releaseNotes: z.array(z.string().min(1).max(500)).max(30),
  /** Informational keys the publisher emits next to the enforced contract. */
  releaseNotesUrl: z.string().url().optional(),
  /** Declared for web/inspection only; the client downloads the release asset GitHub advertises. */
  apkUrl: z.string().url().optional(),
  internalTestPackage: z.boolean().optional(),
}).strict().refine(
  (manifest) => manifest.minimumSupportedVersionCode === undefined
    || manifest.minimumSupportedVersionCode <= manifest.versionCode,
  { message: 'minimumSupportedVersionCode cannot exceed versionCode', path: ['minimumSupportedVersionCode'] },
);

export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

export function parseReleaseManifest(raw: unknown): ReleaseManifest {
  return ReleaseManifestSchema.parse(raw);
}

export interface UpdateGate {
  readonly updateAvailable: boolean;
  readonly mandatory: boolean;
}

/**
 * Decides whether a published release applies to this installation.
 * A missing floor is never treated as mandatory; an equal version code is never an update.
 */
export function evaluateUpdateGate(manifest: ReleaseManifest, currentVersionCode: number): UpdateGate {
  const updateAvailable = manifest.versionCode > currentVersionCode;
  const floor = manifest.minimumSupportedVersionCode;
  return { updateAvailable, mandatory: updateAvailable && floor !== undefined && currentVersionCode < floor };
}

/**
 * Cross-checks the certificate published with the release against the certificates the APK
 * actually carries. An absent manifest certificate stays permissive for older releases; a
 * declared one must appear in the inspected set (signer rotation must publish a new release).
 */
export function isSigningCertificateTrusted(manifest: ReleaseManifest, inspectedCertificates: readonly string[]): boolean {
  const expected = manifest.signingCertSha256;
  if (!expected) return true;
  const normalized = expected.toLowerCase();
  return inspectedCertificates.some((value) => value.toLowerCase() === normalized);
}

export function isTrustedGithubDownloadUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.pathname.includes('/releases/download/');
  } catch {
    return false;
  }
}
