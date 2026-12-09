const assert = require('node:assert/strict');
const test = require('node:test');
const { diagnosticError, redactDiagnostic } = require('./qa-diagnostics.cjs');

test('removes authentication headers, cookies, session values and link parameters', () => {
  const values = ['example-auth-value', 'example-cookie-value', 'example-refresh-value',
    'example-password-value', 'example-callback-value'];
  const input = [
    `- authorization: Bearer ${values[0]}`,
    `Set-Cookie: sb-session=${values[1]}; HttpOnly`,
    `{"session":{"refresh_token":"${values[2]}","password":"${values[3]}"}}`,
    `https://example.test/callback?code=${values[4]}&next=home`,
    'Console: finished',
  ].join('\n');
  const output = redactDiagnostic(input);
  for (const value of values) assert.equal(output.includes(value), false);
  assert.match(output, /Console: finished/);
});

test('raw errors and unrecognized error names stay out of emitted diagnostics', () => {
  assert.equal(diagnosticError(new TypeError('Cookie: private')), 'TypeError');
  assert.equal(diagnosticError({ name: 'payload-from-server', message: 'private' }), 'Error');
});
