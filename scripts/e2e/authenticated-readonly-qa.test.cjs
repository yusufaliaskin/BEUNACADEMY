'use strict';

const { test } = require('@jest/globals');
const assert = require('node:assert/strict');
const { allowsRequest, config, validateProjectOrigin } = require('./authenticated-readonly-qa.cjs');

const auth = 'https://project.invalid';
const web = 'http://localhost:18137';

test('only permits password login to the exact project during login', () => {
  const token = `${auth}/auth/v1/token?grant_type=password`;
  assert.equal(allowsRequest('POST', token, auth, web, true), true);
  assert.equal(allowsRequest('POST', token, auth, web, false), false);
  assert.equal(allowsRequest('POST', `${auth}/auth/v1/token?grant_type=refresh_token`, auth, web, true), false);
  assert.equal(allowsRequest('POST', 'https://other.invalid/auth/v1/token?grant_type=password', auth, web, true), false);
});

test('rejects data writes and unrelated origins', () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    assert.equal(allowsRequest(method, `${auth}/rest/v1/notification_reads`, auth, web, true), false);
  }
  assert.equal(allowsRequest('GET', 'https://other.invalid/', auth, web, false), false);
  assert.equal(allowsRequest('GET', `${auth}/rest/v1/profiles`, auth, web, false), true);
  assert.equal(allowsRequest('GET', `${web}/login`, auth, web, false), true);
});

test('designation is role-specific and never inferred from credentials', () => {
  const accounts = config({ BEUN_QA_VERIFIED_ROLES: 'student', BEUN_QA_ADMIN_EMAIL: 'example', BEUN_QA_ADMIN_PASSWORD: 'example' });
  assert.equal(accounts.find((a) => a.role === 'student').verified, true);
  assert.equal(accounts.find((a) => a.role === 'admin').verified, false);
});

test('configured authentication origin exactly matches the app project origin', () => {
  assert.equal(validateProjectOrigin(auth, auth), true);
  assert.equal(validateProjectOrigin(auth, 'https://other.invalid'), false);
  for (const malformed of ['https://user:pass@project.invalid', `${auth}/path`, `${auth}?x=1`, `${auth}#fragment`, 'http://project.invalid', `${auth}/`]) {
    assert.throws(() => validateProjectOrigin(malformed, auth));
    assert.throws(() => validateProjectOrigin(auth, malformed));
  }
});
