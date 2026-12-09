'use strict';

const errorNames = new Set([
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'TimeoutError', 'AbortError', 'TargetClosedError',
]);
const sensitiveKey = '(?:[\\w.-]*(?:password|passwd|token|secret|api[_-]?key|credential)|authorization|cookie|set-cookie|session)';

function redactDiagnostic(value, knownSecrets = []) {
  let input = String(value ?? '');
  for (const secret of knownSecrets) {
    if (secret) input = input.split(secret).join('[redacted]');
  }
  return input
    .replace(new RegExp(`^(\\s*(?:-\\s*)?${sensitiveKey}\\s*:)\\s*[^\\r\\n]*`, 'gim'), '$1 [redacted]')
    .replace(new RegExp(`(["']${sensitiveKey}["']\\s*:\\s*)(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')`, 'gi'), '$1"[redacted]"')
    .replace(new RegExp(`((?:[?&#]|\\b)(?:${sensitiveKey}|code|token_hash)=)[^&\\s"']+`, 'gi'), '$1[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sb_secret_[A-Za-z0-9_-]+)/g, '[redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted email]');
}

function diagnosticError(error) {
  return errorNames.has(error?.name) ? error.name : 'Error';
}

module.exports = { diagnosticError, redactDiagnostic };
