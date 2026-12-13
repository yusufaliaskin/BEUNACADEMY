function releaseSigningIsNonDebug(production, signingFingerprint, debugFingerprint, approvedFingerprint) {
  if (!production) return true;
  const normalize = (value) => typeof value === 'string' ? value.replace(/:/g, '').toLowerCase() : '';
  const actual = normalize(signingFingerprint);
  const debug = normalize(debugFingerprint);
  const approved = normalize(approvedFingerprint);
  return /^[a-f0-9]{64}$/.test(actual) && /^[a-f0-9]{64}$/.test(debug) &&
    /^[a-f0-9]{64}$/.test(approved) && actual !== debug && actual === approved;
}

const HEX64 = /^[a-f0-9]{64}$/;

const normalize = (value) => (typeof value === 'string' ? value.replace(/:/g, '').toLowerCase() : '');

function classifySigning({ signingCertSha256, debugCertSha256, approvedReleaseCertSha256, productionPackage } = {}) {
  const signing = normalize(signingCertSha256);
  const debug = normalize(debugCertSha256);
  const approved = normalize(approvedReleaseCertSha256);
  const signerKnown = HEX64.test(signing);
  const isDebugCertificate = !HEX64.test(debug) ? null : !signerKnown ? false : signing === debug;
  const approvedMatch = signerKnown && HEX64.test(approved) && signing === approved;

  let artifactKind;
  if (productionPackage) {
    artifactKind = approvedMatch ? 'production-release'
      : isDebugCertificate === true ? 'production-debug-signed'
      : 'production-unapproved';
  } else {
    artifactKind = isDebugCertificate === true ? 'internal-qa-debug'
      : isDebugCertificate === null ? 'internal-qa-unknown-signer'
      : 'internal-qa-release-signed';
  }

  const productionSigningVerified = artifactKind === 'production-release' && isDebugCertificate === false;

  const labels = {
    'production-release': productionSigningVerified
      ? 'Production release signed with the approved certificate'
      : 'Production certificate matches the approved signer, but the debug fingerprint is unknown — signer identity unverified',
    'production-debug-signed': 'PRODUCTION package is debug-signed — NOT a production release',
    'production-unapproved': 'Production package signed by an unapproved or unreadable certificate — NOT a production release',
    'internal-qa-debug': 'Internal QA artifact signed with the debug certificate — NOT a production release',
    'internal-qa-unknown-signer': 'Internal QA artifact with an unreadable signing certificate — NOT a production release',
    'internal-qa-release-signed': 'Internal QA artifact signed with a release certificate — NOT a production release',
  };

  return { artifactKind, isDebugCertificate, productionSigningVerified, label: labels[artifactKind] };
}

module.exports = { releaseSigningIsNonDebug, classifySigning };
