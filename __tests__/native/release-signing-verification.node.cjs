const { test, expect } = require('@jest/globals');
const { releaseSigningIsNonDebug } = require('../../scripts/release/signing-verification.cjs');

test('production requires a known certificate different from the debug certificate', () => {
  const release = 'ab'.repeat(32);
  const debug = 'cd'.repeat(32);
  expect(releaseSigningIsNonDebug(true, null, debug, release)).toBe(false);
  expect(releaseSigningIsNonDebug(true, release, null, release)).toBe(false);
  expect(releaseSigningIsNonDebug(true, release, release, release)).toBe(false);
  expect(releaseSigningIsNonDebug(true, release, debug, null)).toBe(false);
  expect(releaseSigningIsNonDebug(true, release, debug, 'ef'.repeat(32))).toBe(false);
  expect(releaseSigningIsNonDebug(true, release, debug, release)).toBe(true);
  expect(releaseSigningIsNonDebug(false, debug, debug, null)).toBe(true);
});

const { classifySigning } = require('../../scripts/release/signing-verification.cjs');

const DEBUG = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
const RELEASE = '9b3f0a2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8';

test('a debug-signed QA artifact is never described as a production release', () => {
  const verdict = classifySigning({ signingCertSha256: DEBUG, debugCertSha256: DEBUG, productionPackage: false });
  expect(verdict).toMatchObject({ isDebugCertificate: true, artifactKind: 'internal-qa-debug', productionSigningVerified: false });
  expect(/NOT a production release/.test(verdict.label)).toBe(true);
});

test('QA artifacts whose signer is unknown are reported as unknown, not clean', () => {
  expect(classifySigning({ signingCertSha256: RELEASE, debugCertSha256: DEBUG, productionPackage: false })
    .artifactKind).toBe('internal-qa-release-signed');
  expect(classifySigning({ signingCertSha256: RELEASE, debugCertSha256: null, productionPackage: false })
    .isDebugCertificate).toBeNull();
});

test('production packages fail closed on the debug certificate or an unapproved signer', () => {
  expect(classifySigning({ signingCertSha256: DEBUG, debugCertSha256: DEBUG, approvedReleaseCertSha256: RELEASE,
    productionPackage: true })).toMatchObject({ artifactKind: 'production-debug-signed', productionSigningVerified: false });
  expect(classifySigning({ signingCertSha256: 'e'.repeat(32), debugCertSha256: DEBUG, approvedReleaseCertSha256: RELEASE,
    productionPackage: true }).artifactKind).toBe('production-unapproved');
  expect(classifySigning({ signingCertSha256: RELEASE, debugCertSha256: DEBUG, approvedReleaseCertSha256: RELEASE,
    productionPackage: true }).artifactKind).toBe('production-release');
  expect(classifySigning({ signingCertSha256: RELEASE, debugCertSha256: null, approvedReleaseCertSha256: RELEASE,
    productionPackage: true }).artifactKind).toBe('production-release');
  expect(classifySigning({ signingCertSha256: RELEASE, debugCertSha256: DEBUG, productionPackage: true })
    .artifactKind).toBe('production-unapproved');
});

test('colon-formatted and mixed-case fingerprints normalise identically', () => {
  const colon = DEBUG.replace(/([a-f0-9]{2})(?=[a-f0-9])/g, '$1:').toUpperCase();
  expect(classifySigning({ signingCertSha256: colon, debugCertSha256: DEBUG, productionPackage: false })
    .isDebugCertificate).toBe(true);
});
