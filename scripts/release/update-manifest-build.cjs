/**
 * Pure half of the update-manifest publisher.
 *
 * The client (src/features/updates/domain/releaseManifest.ts) parses the published JSON with a
 * strict Zod schema and only recognises an APK asset named BEUN-Academy-vX.Y.Z.apk, so everything
 * that decision depends on lives here and is unit-tested from Jest as well as used by node.
 * Keeping it side-effect free means a mis-published release is rejected before anything is written.
 */

const CLIENT_APK_NAME = /^BEUN-Academy-v(\d+\.\d+\.\d+)\.apk$/;
const KNOWN_ABIS = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];

function deriveApkFileName(versionName) {
  if (typeof versionName !== 'string' || !CLIENT_APK_NAME.test(`BEUN-Academy-v${versionName}.apk`)) {
    throw new Error(`versionName "${versionName}" cannot form the client APK asset name (needs x.y.z semver)`);
  }
  return `BEUN-Academy-v${versionName}.apk`;
}

/** Extract identity, sdk levels and the native ABI list from `aapt2 dump badging` output. */
function parseBadging(text) {
  const source = String(text).replace(/\r\n/g, '\n');
  const pick = (pattern) => {
    const match = source.match(pattern);
    return match ? match[1] : null;
  };
  const positive = (...patterns) => {
    for (const pattern of patterns) {
      const raw = pick(pattern);
      if (raw === null) continue;
      const value = Number(raw);
      if (Number.isInteger(value) && value > 0) return value;
    }
    return null;
  };
  const abis = [...source.matchAll(/native-code:([^\n]*)/g)]
    .flatMap((match) => match[1].match(/'([^']+)'/g) ?? [])
    .map((token) => token.replace(/'/g, ''))
    .filter((abi, index, all) => abi.length > 0 && all.indexOf(abi) === index);
  return {
    packageName: pick(/package:\s*name='([^']+)'/),
    versionCode: positive(/package:[^\n]*\sversionCode='(\d+)'/, /versionCode='(\d+)'/),
    versionName: pick(/package:[^\n]*\sversionName='([^']+)'/) ?? pick(/versionName='([^']+)'/),
    // build-tools r37 spells the lower bound minSdkVersion; older aapt used sdkVersion.
    minSdk: positive(/(?:^|\n)\s*minSdkVersion:'(\d+)'/, /(?:^|\n)\s*sdkVersion:'(\d+)'/),
    targetSdk: positive(/targetSdkVersion:'(\d+)'/),
    abis,
  };
}

const normalizeCert = (value) => String(value ?? '').toLowerCase().replace(/[^a-f0-9]/g, '');

/**
 * Build the JSON object that will be published as update-manifest.json.
 * Throws instead of emitting a manifest the installed client would refuse or that would brick
 * the update flow (debug-signed "stable" release, ABIs outside the canonical contract).
 */
function buildUpdateManifest(input, options = {}) {
  const {
    badging, sha256, signingCertSha256, sizeBytes, publishedAt, releaseNotes,
    channel, minimumSupportedVersionCode, repository = 'yusufaliaskin/BEUNACADEMY',
  } = input;
  const { contract, debugCertSha256, warn = () => undefined } = options;

  const parsed = typeof badging === 'string' ? parseBadging(badging) : { ...badging };
  const { packageName, versionCode, versionName, minSdk, targetSdk } = parsed;
  const abis = Array.isArray(parsed.abis) ? parsed.abis : [];
  if (!packageName || !versionCode || !versionName || !minSdk || !targetSdk || !abis.length) {
    throw new Error(`Could not read required APK metadata (package/versionCode/versionName/minSdk/targetSdk/native-code): ${JSON.stringify({
      packageName, versionCode, versionName, minSdk, targetSdk, abis,
    })}`);
  }
  if (!sha256 || !signingCertSha256 || !sizeBytes) {
    throw new Error('sha256, signingCertSha256 and sizeBytes are mandatory for a publishable release.');
  }

  const resolvedChannel = channel ?? (packageName.endsWith('.qa') ? 'internal-test' : 'stable');
  if (!['stable', 'internal-test'].includes(resolvedChannel)) {
    throw new Error(`unknown release channel "${resolvedChannel}"`);
  }

  if (resolvedChannel === 'stable' && debugCertSha256
    && normalizeCert(signingCertSha256) === normalizeCert(debugCertSha256)) {
    throw new Error(
      'Refusing to publish a stable release signed with the debug certificate: the installed production app is '
      + 'signed with the release key, so Android rejects this APK at install time and the update never lands. '
      + 'Build with BEUN_RELEASE_STORE_FILE, or publish it with --channel internal-test.',
    );
  }

  if (Array.isArray(contract?.abis) && contract.abis.length) {
    const declared = contract.abis.filter((abi, index, all) => all.indexOf(abi) === index);
    const unknown = declared.filter((abi) => !KNOWN_ABIS.includes(abi));
    if (unknown.length) throw new Error(`ABI contract declares unsupported ABI(s): ${unknown.join(', ')}`);
    const present = abis.filter((abi) => declared.includes(abi));
    const missing = declared.filter((abi) => !abis.includes(abi));
    const extra = abis.filter((abi) => !declared.includes(abi));
    if (missing.length || extra.length || present.length !== abis.length) {
      const detail = `APK ABIs [${abis.join(', ')}] do not match the canonical contract [${declared.join(', ')}]`
        + `${missing.length ? ` — missing contract ABI: ${missing.join(', ')}` : ''}`
        + `${extra.length ? ` — undeclared ABI: ${extra.join(', ')}` : ''}`;
      // A production release must be the universal archive the contract describes; a QA build may
      // intentionally be narrower, but that deviation is surfaced instead of silently published.
      if (resolvedChannel === 'stable') throw new Error(detail);
      warn(`${detail} (internal-test release keeps its own ABI list)`);
    }
  }

  if (minimumSupportedVersionCode !== undefined && minimumSupportedVersionCode !== null) {
    if (!Number.isInteger(minimumSupportedVersionCode) || minimumSupportedVersionCode < 1
      || minimumSupportedVersionCode > versionCode) {
      throw new Error(`minimumSupportedVersionCode ${minimumSupportedVersionCode} must be an integer between 1 and versionCode ${versionCode}`);
    }
  }

  const apkFileName = deriveApkFileName(versionName);
  const manifest = {
    versionName,
    versionCode,
    packageName,
    channel: resolvedChannel,
    apkFileName,
    sha256,
    signingCertSha256: normalizeCert(signingCertSha256),
    sizeBytes,
    minSdk,
    targetSdk,
    supportedAbis: abis,
    publishedAt,
    releaseNotes: Array.isArray(releaseNotes) ? releaseNotes.slice(0, 30) : [],
    releaseNotesUrl: `https://github.com/${repository}/releases/tag/v${versionName}`,
    apkUrl: `https://github.com/${repository}/releases/download/v${versionName}/${apkFileName}`,
    internalTestPackage: resolvedChannel !== 'stable',
  };
  if (minimumSupportedVersionCode !== undefined && minimumSupportedVersionCode !== null) {
    manifest.minimumSupportedVersionCode = minimumSupportedVersionCode;
  }
  return manifest;
}

module.exports = { buildUpdateManifest, deriveApkFileName, parseBadging, normalizeCert, KNOWN_ABIS };
