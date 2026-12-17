#!/usr/bin/env node
/**
 * Field-level release artifact assertions for BEÜN Academy.
 *
 * `verify-apk.cjs --verify-only` exits 0 for a debug-signed QA APK too, because its checks are
 * artifact-kind agnostic (only production packages are pinned). Publishing decisions therefore must
 * not rest on the exit code alone: this script asserts each release property individually against
 * the source-declared expectations and fails closed with the measured value for every mismatch.
 *
 * Usage:
 *   node scripts/release/assert-release-artifact.cjs \
 *     --verification <verify-apk.json> --manifest <update-manifest.json> --apk <file.apk> \
 *     --expected-version 0.1.3 --expected-version-code 10 --expected-channel stable \
 *     [--abi-contract scripts/android/native-abi-contract.json] \
 *     [--not-sha256 <previous published sha256>] [--require-minimum-supported-version-code]
 *
 * Reads BEUN_RELEASE_CERT_SHA256 for the approved certificate pin. Prints hashes only, never secrets.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

const verificationPath = arg('verification');
const manifestPath = arg('manifest');
const apkPath = arg('apk');
if (!verificationPath || !manifestPath || !apkPath) {
  console.error('Required: --verification <json> --manifest <json> --apk <apk>');
  process.exit(2);
}
const expectedVersion = arg('expected-version');
const expectedVersionCode = arg('expected-version-code');
const expectedChannel = arg('expected-channel', 'stable');
const contractPath = arg('abi-contract');
const notSha256 = arg('not-sha256');

const verification = JSON.parse(fs.readFileSync(verificationPath, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const apkBytes = fs.readFileSync(apkPath);
const actualSha256 = crypto.createHash('sha256').update(apkBytes).digest('hex');

const results = [];
const check = (name, ok, measured) => results.push({ name, ok: Boolean(ok), measured });
const eq = (name, actual, expected) => check(name, String(actual) === String(expected), `${actual} (want ${expected})`);

const PRODUCTION_PACKAGE = 'dev.beun.academy';
const approvedCert = (process.env.BEUN_RELEASE_CERT_SHA256 || '').replace(/[^a-f0-9]/gi, '').toLowerCase();

check('verification.allChecksTrue',
  Object.entries(verification.checks || {}).every(([, ok]) => ok === true),
  Object.entries(verification.checks || {}).filter(([, ok]) => ok !== true).map(([k]) => k).join(',') || 'all true');
eq('identity.packageName', verification.packageName, PRODUCTION_PACKAGE);
check('identity.notInternalTestPackage', verification.internalTestPackage === false, String(verification.internalTestPackage));
check('identity.notDebuggable', verification.debuggable === false, String(verification.debuggable));
if (expectedVersion) eq('identity.versionName', verification.versionName, expectedVersion);
if (expectedVersionCode) eq('identity.versionCode', verification.versionCode, expectedVersionCode);
eq('identity.minSdk', verification.minSdk, 24);
check('identity.targetSdkAtLeast36', Number(verification.targetSdk) >= 36, String(verification.targetSdk));

check('signing.productionSigningVerified', verification.productionSigningVerified === true, String(verification.productionSigningVerified));
check('signing.artifactKindProductionRelease', verification.artifactKind === 'production-release', String(verification.artifactKind));
if (approvedCert) {
  eq('signing.certMatchesPin', verification.signingCertSha256, approvedCert);
  eq('manifest.certMatchesPin', manifest.signingCertSha256, approvedCert);
} else {
  check('signing.pinProvided', false, 'BEUN_RELEASE_CERT_SHA256 unset — pin equality unverified');
}
check('signing.verifierSawNonDebugSigner', verification.checks?.releaseSigningNotDebug === true, String(verification.checks?.releaseSigningNotDebug));

check('packaging.zipAligned16KiB', verification.checks?.zipAligned16KiB === true, String(verification.checks?.zipAligned16KiB));
check('packaging.nativeElfAndAbiCompatible', verification.checks?.nativeElfAndAbiCompatible === true, String(verification.checks?.nativeElfAndAbiCompatible));
check('packaging.hasEmbeddedBundle', verification.checks?.hasEmbeddedBundle === true, String(verification.checks?.hasEmbeddedBundle));
if (contractPath) {
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const want = [...contract.abis].sort().join(',');
  eq('packaging.apkAbisMatchContract', [...(verification.supportedAbis || [])].sort().join(','), want);
  eq('manifest.apkAbisMatchContract', [...(manifest.supportedAbis || [])].sort().join(','), want);
  eq('packaging.contractPackagingUniversal', contract.packaging, 'universal');
}
check('packaging.atLeastFourAbis', (verification.supportedAbis || []).length >= 4, `${(verification.supportedAbis || []).length} ABIs`);

eq('manifest.channel', manifest.channel, expectedChannel);
eq('manifest.packageName', manifest.packageName, PRODUCTION_PACKAGE);
if (expectedVersion) eq('manifest.versionName', manifest.versionName, expectedVersion);
if (expectedVersionCode) eq('manifest.versionCode', manifest.versionCode, expectedVersionCode);
eq('manifest.apkFileName', manifest.apkFileName, `BEUN-Academy-v${manifest.versionName}.apk`);
eq('integrity.sha256MatchesApkFile', manifest.sha256, actualSha256);
eq('integrity.sizeMatchesApkFile', manifest.sizeBytes, apkBytes.length);
eq('integrity.sha256IsHex64', /^[a-f0-9]{64}$/.test(manifest.sha256), 'true');
if (notSha256) {
  check('integrity.differsFromPreviousArtifact', actualSha256 !== notSha256.replace(/[^a-f0-9]/gi, '').toLowerCase(),
    actualSha256.slice(0, 12) + '…');
}
if (flag('require-minimum-supported-version-code')) {
  const floor = manifest.minimumSupportedVersionCode;
  check('gate.minimumSupportedVersionCodePresent', Number.isInteger(floor), String(floor));
  check('gate.floorBelowCurrent', Number.isInteger(floor) && floor <= manifest.versionCode, String(floor));
}

const failed = results.filter((entry) => !entry.ok);
for (const entry of results) {
  console.log(`${entry.ok ? 'PASS' : 'FAIL'} ${entry.name}: ${entry.measured}`);
}
console.log(JSON.stringify({
  verdict: failed.length ? 'FAIL_CLOSED' : 'RELEASE_ARTIFACT_OK',
  apk: path.resolve(apkPath),
  sha256: actualSha256,
  sizeBytes: apkBytes.length,
  versionName: verification.versionName,
  versionCode: verification.versionCode,
  packageName: verification.packageName,
  signingCertSha256: verification.signingCertSha256,
  supportedAbis: verification.supportedAbis,
  failed: failed.map((entry) => entry.name),
}, null, 2));
if (failed.length) {
  console.error(`FAIL_CLOSED ${failed.length} release assertion(s) failed: ${failed.map((entry) => entry.name).join(', ')}`);
  process.exit(1);
}
