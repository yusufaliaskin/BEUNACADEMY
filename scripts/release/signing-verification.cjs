function releaseSigningIsNonDebug(production, signingFingerprint, debugFingerprint, approvedFingerprint) {
  if (!production) return true;
  const normalize = (value) => typeof value === 'string' ? value.replace(/:/g, '').toLowerCase() : '';
  const actual = normalize(signingFingerprint);
  const debug = normalize(debugFingerprint);
  const approved = normalize(approvedFingerprint);
  return /^[a-f0-9]{64}$/.test(actual) && /^[a-f0-9]{64}$/.test(debug) &&
    /^[a-f0-9]{64}$/.test(approved) && actual !== debug && actual === approved;
}

module.exports = { releaseSigningIsNonDebug };
