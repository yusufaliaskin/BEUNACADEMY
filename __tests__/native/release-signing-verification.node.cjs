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
