/**
 * Publish gate: check a produced update-manifest.json against the schema the installed app uses.
 * Run with: npx tsx scripts/release/validate-update-manifest.mts <path/to/update-manifest.json>
 *
 * The client parser (src/features/updates/domain/releaseManifest.ts) is strict, so a manifest that
 * carries an unexpected key or the old BEUN-Academy.apk asset name is silently refused at runtime:
 * the release exists on GitHub but no installed app ever offers it. This gate turns that into a
 * non-zero exit before anything is published.
 */
import { readFileSync, existsSync } from 'node:fs';
import { isTrustedGithubDownloadUrl, parseReleaseManifest } from '../../src/features/updates/domain/releaseManifest';

const target = process.argv[2];
const expectedChannel = process.argv[3];
const contractPath = 'scripts/android/native-abi-contract.json';

if (!target || !existsSync(target)) {
  console.error('Usage: npx tsx scripts/release/validate-update-manifest.mts <update-manifest.json> [stable|internal-test]');
  process.exit(1);
}

let raw: unknown;
try {
  raw = JSON.parse(readFileSync(target, 'utf8'));
} catch (error) {
  console.error(`Manifest is not readable JSON: ${(error as Error).message}`);
  process.exit(1);
}

const problems: string[] = [];
let manifest: ReturnType<typeof parseReleaseManifest> | undefined;
try {
  manifest = parseReleaseManifest(raw);
} catch (error) {
  const issues = (error as { issues?: { path: (string | number)[], message: string }[] }).issues;
  problems.push(...(issues ?? [{ path: [], message: (error as Error).message }])
    .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`));
}

if (manifest) {
  if (expectedChannel && manifest.channel !== expectedChannel) {
    problems.push(`channel is "${manifest.channel}", expected "${expectedChannel}"`);
  }
  if (!isTrustedGithubDownloadUrl(manifest.apkUrl ?? '')) {
    problems.push(`apkUrl is not an HTTPS github.com release-download URL: ${manifest.apkUrl}`);
  }
  if (manifest.releaseNotes.length === 0) problems.push('releaseNotes is empty');
  const contract = existsSync(contractPath)
    ? JSON.parse(readFileSync(contractPath, 'utf8')) as { abis?: string[]; packaging?: string }
    : null;
  if (!contract) {
    problems.push(`ABI contract ${contractPath} is missing; cannot cross-check supportedAbis`);
  } else if (manifest.channel === 'stable') {
    const declared = contract.abis ?? [];
    const missing = declared.filter((abi) => !manifest.supportedAbis.includes(abi));
    const extra = manifest.supportedAbis.filter((abi) => !declared.includes(abi));
    if (missing.length) problems.push(`stable release is missing contract ABIs: ${missing.join(', ')}`);
    if (extra.length) problems.push(`stable release ships ABIs outside the contract: ${extra.join(', ')}`);
    if (contract.packaging !== 'universal') problems.push(`contract packaging must be universal, found ${contract.packaging}`);
  }
}

const verdict = {
  manifest: target,
  ok: problems.length === 0,
  channel: manifest?.channel ?? null,
  apkFileName: manifest?.apkFileName ?? null,
  versionCode: manifest?.versionCode ?? null,
  supportedAbis: manifest?.supportedAbis ?? null,
  minimumSupportedVersionCode: manifest?.minimumSupportedVersionCode ?? null,
  problems,
};
process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
if (problems.length) {
  process.stderr.write(`Manifest validation failed with ${problems.length} problem(s).\n`);
  process.exit(1);
}
console.error('Manifest satisfies the installed client contract.');
