import { z } from 'zod';

const SHA256 = /^[a-f0-9]{64}$/i;

export const ReleaseManifestSchema = z.object({
  versionName: z.string().refine((value) => /^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(value), 'invalid semver'),
  versionCode: z.number().int().positive(),
  packageName: z.string().min(3),
  channel: z.literal('stable'),
  apkFileName: z.string().regex(/^BEUN-Academy-v\d+\.\d+\.\d+\.apk$/),
  sha256: z.string().regex(SHA256),
  /** SHA-256 of the signing certificate, for display/web asset metadata (optional for old manifests). */
  signingCertSha256: z.string().regex(SHA256).optional(),
  sizeBytes: z.number().int().positive(),
  minSdk: z.number().int().positive(),
  supportedAbis: z.array(z.enum(['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'])).min(1),
  publishedAt: z.string().datetime({ offset: true }),
  releaseNotes: z.array(z.string().min(1).max(500)).max(30),
}).strict();

export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

export function parseReleaseManifest(raw: unknown): ReleaseManifest {
  return ReleaseManifestSchema.parse(raw);
}

export function isTrustedGithubDownloadUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.pathname.includes('/releases/download/');
  } catch {
    return false;
  }
}
