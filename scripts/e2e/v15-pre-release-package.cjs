#!/usr/bin/env node
'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { unzipSync, zipSync } = require('fflate');

const root = path.resolve(__dirname, '../..');
const evidenceRoot = path.join(root, 'artifacts/v15');
const output = path.join(root, 'artifacts/pre-release-readiness/BEUN-Academy-PreRelease-Readiness.zip');
const manifestName = 'manifest.json';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const positiveCount = (value) => Number.isSafeInteger(value) && value > 0;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const successfulStatus = (value) => typeof value === 'string' && /^(?:pass(?:ed)?|success|ok)$/i.test(value);
const exitCode = (value) => value?.exitCode ?? value?.exit;
const checks = (value) => Array.isArray(value)
  ? value
  : value && typeof value === 'object' ? Object.values(value) : [];
const checkSucceeded = (check) => check === true || (
  check && typeof check === 'object' &&
  (check.pass ?? check.passed ?? check.ok ?? successfulStatus(check.status)) === true
);
function noFailure(value) {
  return value && [value.exitCode, value.exit].every((code) => code === undefined || code === 0) &&
    (value.failed === undefined || value.failed === false || value.failed === 0) &&
    value.success !== false && value.passed !== false && value.pass !== false && !value.failure &&
    (value.status === undefined || successfulStatus(value.status));
}

function lintSummary(value) {
  const results = Array.isArray(value) ? value : value?.results;
  if (!Array.isArray(results)) {
    return { exitCode: exitCode(value), errors: value?.errorCount ?? value?.errors,
      warnings: value?.warningCount ?? value?.warnings, passed: noFailure(value) && exitCode(value) === 0 &&
        (value.errorCount ?? value.errors ?? 0) === 0 };
  }
  const valid = results.length > 0 && results.every((file) => count(file?.errorCount) && count(file?.warningCount));
  const errors = valid ? results.reduce((sum, file) => sum + file.errorCount, 0) : null;
  const warnings = valid ? results.reduce((sum, file) => sum + file.warningCount, 0) : null;
  return { exitCode: exitCode(value), files: results.length, errors, warnings, passed: noFailure(value) && errors === 0 };
}

function jestSummary(value) {
  const suites = value?.numTotalTestSuites ?? value?.suites;
  const tests = value?.numTotalTests ?? value?.tests;
  const passedTests = value?.numPassedTests ?? value?.passedTests ?? (count(value?.passed) ? value.passed : undefined);
  const failedTests = value?.numFailedTests ?? value?.failedTests ?? value?.failed;
  const failedSuites = value?.numFailedTestSuites ?? value?.failedSuites;
  return { suites, tests, passedTests, failedTests, failedSuites, exitCode: exitCode(value),
    passed: noFailure(value) && (value.success === true || exitCode(value) === 0 || successfulStatus(value.status)) &&
      positiveCount(suites) && positiveCount(tests) && positiveCount(passedTests) && passedTests <= tests &&
      failedTests === 0 && (failedSuites ?? 0) === 0 && (value.numRuntimeErrorTestSuites ?? 0) === 0 &&
      value.wasInterrupted !== true };
}

function visualSummary(value, phase) {
  const { records, totalCaptures, blockedRoles, overflowCount, errorTextCount, consoleErrorRoutes,
    rightClipCount, clippedTextCount, overlapCount, smallTouchCount } = value;
  const expectedRoles = ['guest', 'student', 'admin'];
  const passed = noFailure(value) && value.phase === phase && Number.isFinite(Date.parse(value.generatedAt)) &&
    Array.isArray(blockedRoles) && blockedRoles.length === 0 &&
    positiveCount(totalCaptures) && Array.isArray(records) && records.length === totalCaptures &&
    [overflowCount, errorTextCount, consoleErrorRoutes].every((metric) => metric === 0) &&
    [rightClipCount, clippedTextCount, overlapCount, smallTouchCount].every(count) &&
    (phase === 'before' || (rightClipCount === 0 && clippedTextCount === 0)) &&
    expectedRoles.every((role) => records.some((record) => record?.role === role)) &&
    records.every((record) => record?.probe?.overflowX === false && record.probe.hasErrorText === false &&
      Array.isArray(record.consoleErrors) && record.consoleErrors.length === 0 &&
      typeof record.relPath === 'string' && positiveCount(record.bytes));
  return { passed, phase, generatedAt: value.generatedAt, totalCaptures, blockedRoles, overflowCount,
    errorTextCount, consoleErrorRoutes, rightClipCount, clippedTextCount, overlapCount, smallTouchCount };
}

const routeDispositions = new Map([
  ['captured', 'captured'], ['guest-fallback', 'guestFallback'], ['redirected', 'redirected'],
  ['already-covered', 'alreadyCovered'], ['structural', 'structural'], ['special', 'special'],
  ['dev-only', 'devOnly'], ['no-safe-fixture', 'noSafeFixture'],
]);
function routeSummary(value, after) {
  const { entries, categories, sourceRouteFiles, captureCount, consoleFailureCount, consoleFailures } = value;
  const validEntries = Array.isArray(entries) && entries.every((entry) =>
    typeof entry?.sourceFile === 'string' && routeDispositions.has(entry.disposition) &&
    (['captured', 'guest-fallback', 'redirected'].includes(entry.disposition) === Boolean(entry.capture)) &&
    (!entry.capture || (
      typeof entry.capture.screenshot === 'string' && entry.capture.horizontalOverflow === false &&
      typeof entry.capture.unmatched === 'boolean' && entry.capture.unmatched === false
    )));
  const observedCategories = Object.fromEntries([...routeDispositions.values()].map((name) => [name, 0]));
  if (validEntries) for (const entry of entries) observedCategories[routeDispositions.get(entry.disposition)]++;
  const passed = noFailure(value) && validEntries && positiveCount(sourceRouteFiles) &&
    entries.length === sourceRouteFiles && new Set(entries.map((entry) => entry.sourceFile)).size === sourceRouteFiles &&
    positiveCount(captureCount) && entries.filter((entry) => entry.capture).length === captureCount &&
    categories && Object.entries(observedCategories).every(([name, total]) => categories[name] === total) &&
    (categories.roleUnavailable ?? 0) === 0 && (categories.navigationFailed ?? 0) === 0 &&
    consoleFailureCount === 0 && Array.isArray(consoleFailures) && consoleFailures.length === 0 &&
    Date.parse(value.generatedAt) >= Date.parse(after?.generatedAt);
  return { passed: Boolean(passed), generatedAt: value.generatedAt, sourceRouteFiles, categories, captureCount, consoleFailureCount };
}

function securitySummary(value) {
  const results = checks(value.checks ?? value.results);
  if (Object.hasOwn(value, 'numTotalTests')) return jestSummary(value);
  const passed = noFailure(value) && (
    results.length > 0 ? results.every(checkSucceeded) :
      value.checks === undefined && value.results === undefined &&
      (exitCode(value) === 0 || successfulStatus(value.status) ||
        value.passed === true || value.success === true || value.pass === true)
  );
  return { passed: Boolean(passed), exitCode: exitCode(value), status: value.status, checks: results.length };
}

const inputs = [
  ['tsc', true, ['audit/tsc-final.json'], (value) => ({
    passed: noFailure(value) && exitCode(value) === 0 && (value.errorCount ?? value.errors ?? 0) === 0,
    exitCode: exitCode(value), errors: value.errorCount ?? value.errors,
  })],
  ['eslint', true, ['audit/eslint-v15.json', 'audit/eslint-final.json'], lintSummary],
  ['jest', true, ['audit/jest-v15.json', 'audit/jest-final.json'], jestSummary],
  ['visualBefore', true, ['audit/before-metrics.json'], (value) => visualSummary(value, 'before')],
  ['visualAfter', true, ['audit/after-metrics.json'], (value, verified) => {
    const summary = visualSummary(value, 'after');
    return { ...summary, passed: summary.passed &&
      Date.parse(summary.generatedAt) >= Date.parse(verified.visualBefore.generatedAt) };
  }],
  ['routeCoverage', true, ['route-supplement/route-coverage.json', 'audit/route-coverage.json'],
    (value, verified) => routeSummary(value, verified.visualAfter)],
  ['securityRegression', true, ['audit/security-regression.json'], securitySummary],
  ['hostedSmoke', false, ['audit/hosted-smoke.json']],
  ['responsive', false, ['audit/responsive-10width.json']],
  ['accessibility', false, ['audit/a11y-wcag.json']],
  ['authContract', false, ['audit/auth-contract-check.json']],
  ['apk', false, ['apk/apk-metadata.json', 'android-qa/APK-QA.json']],
  ['visualRecheck', false, ['audit/final-recheck-metrics.json']],
];

function readEvidence() {
  const sources = new Map();
  const verification = {};
  const blockers = [];
  for (const [name, required, candidates, summarize] of inputs) {
    const files = candidates.filter((file) => fs.existsSync(path.join(evidenceRoot, file)));
    if (files.length === 0) {
      verification[name] = { required, available: false };
      if (required) blockers.push(name + ' is missing (' + candidates[0] + ')');
      continue;
    }
    for (const file of files) {
      const bytes = fs.readFileSync(path.join(evidenceRoot, file));
      let value;
      try {
        value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('Invalid JSON evidence: ' + file);
      }
      if (!value || typeof value !== 'object') throw new Error('Invalid evidence structure: ' + file);
      sources.set(file, { bytes, value });
    }
    const [file] = files;
    const { value } = sources.get(file);
    const summary = summarize ? summarize(value, verification) : {
      status: value.status, exitCode: exitCode(value), success: value.success, failure: value.failure,
    };
    verification[name] = { required, available: true, file, ...summary };
    if (required && summary.passed !== true) blockers.push(name + ' failed validation (' + file + ')');
  }
  if (blockers.length > 0) throw new Error('Gate failures: ' + blockers.join('; '));
  return { sources, verification };
}

const suspiciousName = /(?:^|\/)(?:\.env(?:[./]|$)|\.npmrc$|\.netrc$|id_(?:rsa|dsa|ecdsa|ed25519)(?:$|\.)|(?:credentials|secrets|passwords)(?:\.[^/]+)?$)|\.(?:jks|keystore|p12|pfx|key|pem)$/i;
const credentialKey = /(?:^|[_-])(?:password|passwd|pwd|secret|token|api[_-]?key|authorization|credential|cookie|private[_-]?key|service[_-]?role[_-]?key)$/i;
const credentialBits = [
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  /\b(?:sb_secret_[\w-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/,
  /\b(?:bearer|basic)\s+[a-z0-9_./+=-]{10,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i,
  /[?&#](?:access_token|refresh_token|token_hash|password|client_secret|code)=[^&#\s]+/i,
];
const credentialAssignment = /(?:^|[\s"'{}(;])([\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|authorization|credential|cookie|private[_-]?key))["']?\s*[:=]\s*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s,;<>}"'|]+))/gim;
const harmlessValue = /^(?:|null|undefined|true|false|\[redacted\]|<redacted>|\*{3,})$/i;

function assertSafeContent(file, bytes) {
  const fail = () => { throw new Error('Credential material detected in ' + file); };
  const scan = (text) => {
    if (credentialBits.some((pattern) => pattern.test(text))) fail();
    for (const match of text.matchAll(credentialAssignment)) {
      const reference = match[4] && /^(?:process\.env|env)\.[A-Z_][A-Z0-9_]*$/.test(match[4]);
      if (!reference && !harmlessValue.test(match[2] ?? match[3] ?? match[4])) fail();
    }
  };
  if (file.endsWith('.png')) {
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw new Error('Invalid screenshot: ' + file);
    }
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const size = bytes.readUInt32BE(offset);
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      const end = offset + 12 + size;
      if (end > bytes.length) break;
      if (!['IHDR', 'PLTE', 'IDAT', 'tRNS', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs'].includes(type)) {
        throw new Error('Unsupported screenshot metadata: ' + file);
      }
      if (type === 'IEND' && size === 0 && end === bytes.length) return;
      offset = end;
    }
    throw new Error('Invalid screenshot layout: ' + file);
  }
  const text = bytes.toString('utf8');
  if (file.endsWith('.json')) {
    const scanJson = (value) => {
      if (typeof value === 'string') scan(value);
      else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          scan(key);
          if (credentialKey.test(key.replace(/([a-z])([A-Z])/g, '$1_$2')) &&
              (typeof child === 'string' && !harmlessValue.test(child) || typeof child === 'number')) fail();
          scanJson(child);
        }
      }
    };
    scanJson(JSON.parse(text.replace(/^\uFEFF/, '')));
  } else scan(text);
}

function validatePath(file) {
  if (!/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/i.test(file) ||
      file.split('/').some((segment) => /^\.+$/.test(segment)) || suspiciousName.test(file) ||
      !/\.(?:json|md|png)$/.test(file)) {
    throw new Error('Blocked package path');
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

function main() {
  const { sources, verification } = readEvidence();
  const work = fs.mkdtempSync(path.join(path.dirname(evidenceRoot), '.v15-package-'));
  try {
    const stage = path.join(work, 'stage');
    fs.mkdirSync(stage);
    const staged = new Set();
    function stageFile(file, bytes) {
      validatePath(file);
      if (staged.has(file)) throw new Error('Duplicate staged file: ' + file);
      const target = path.join(stage, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes, { flag: 'wx' });
      staged.add(file);
    }

    for (const [file, { bytes }] of sources) stageFile(file, bytes);
    for (const dir of ['docs', 'audit']) {
      for (const entry of fs.readdirSync(path.join(evidenceRoot, dir), { withFileTypes: true })) {
        if (entry.isFile() && (dir === 'docs' ? entry.name.endsWith('.md') :
          ['ANDROID_ENV_AUDIT.md', 'BEFORE_VISUAL_DEFECTS.json', 'BEFORE_VISUAL_DEFECTS.md',
            'AFTER_VISUAL_DEFECTS.md'].includes(entry.name))) {
          const file = dir + '/' + entry.name;
          stageFile(file, fs.readFileSync(path.join(evidenceRoot, file)));
        }
      }
    }
    for (const [gate, phase] of [
      ['visualBefore', 'before'], ['visualAfter', 'after'], ['visualRecheck', 'final-recheck'],
    ]) {
      if (!verification[gate].available) continue;
      const audit = sources.get(verification[gate].file).value;
      const prefix = 'artifacts/v15/' + phase + '/';
      if (audit.phase !== phase || !Array.isArray(audit.records)) throw new Error('Invalid visual evidence: ' + gate);
      for (const record of audit.records) {
        if (typeof record?.relPath !== 'string' || !record.relPath.startsWith(prefix) ||
            !record.relPath.endsWith('.png')) throw new Error('Unexpected visual evidence path');
        const file = record.relPath.slice('artifacts/v15/'.length);
        validatePath(file);
        const bytes = fs.readFileSync(path.join(evidenceRoot, file));
        if (bytes.length !== record.bytes) throw new Error('Visual evidence size mismatch: ' + file);
        stageFile(file, bytes);
      }
    }
    const routes = sources.get(verification.routeCoverage.file).value;
    for (const { capture } of routes.entries) {
      if (!capture) continue;
      const file = 'route-supplement/' + path.win32.basename(capture.screenshot);
      if (!file.endsWith('.png')) throw new Error('Unexpected route capture format');
      validatePath(file);
      stageFile(file, fs.readFileSync(path.join(evidenceRoot, file)));
    }

    const report = { version: 'V15', generatedAt: new Date().toISOString(), mandatoryGatesVerified: true,
      gates: verification };
    writeJson(path.join(stage, 'verification.json'), report);
    staged.add('verification.json');

    const files = [...staged].sort().map((file) => {
      const bytes = fs.readFileSync(path.join(stage, file));
      assertSafeContent(file, bytes);
      return { file, bytes: bytes.length, sha256: sha256(bytes) };
    });
    writeJson(path.join(stage, manifestName), { ...report, files });

    const manifestBytes = fs.readFileSync(path.join(stage, manifestName));
    assertSafeContent(manifestName, manifestBytes);
    const manifest = JSON.parse(manifestBytes);
    if (manifest.files.length !== staged.size || new Set(manifest.files.map(({ file }) => file)).size !== staged.size ||
        manifest.files.some(({ file }) => file === manifestName || !staged.has(file))) {
      throw new Error('Manifest scope does not match staged files');
    }
    const entries = Object.create(null);
    for (const { file, bytes, sha256: expected } of manifest.files) {
      const data = fs.readFileSync(path.join(stage, file));
      if (data.length !== bytes || sha256(data) !== expected) throw new Error('Staged hash mismatch: ' + file);
      entries[file] = data;
    }
    entries[manifestName] = manifestBytes;
    const zipPath = path.join(work, path.basename(output));
    fs.writeFileSync(zipPath, zipSync(entries, { level: 3 }), { flag: 'wx' });
    const archive = fs.readFileSync(zipPath);
    const unpacked = unzipSync(archive);
    if (Object.keys(unpacked).length !== Object.keys(entries).length ||
        Object.entries(entries).some(([file, data]) => !Object.hasOwn(unpacked, file) ||
          sha256(unpacked[file]) !== sha256(data))) {
      throw new Error('ZIP verification failed');
    }

    fs.mkdirSync(path.dirname(output), { recursive: true });
    for (const file of ['verification.json', manifestName]) {
      fs.renameSync(path.join(stage, file), path.join(evidenceRoot, file));
    }
    fs.renameSync(zipPath, output);
    console.log(JSON.stringify({ output, entries: Object.keys(unpacked).length, sha256: sha256(archive) }));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  // Filesystem diagnostics can contain untrusted paths. Report only controlled errors.
  console.error('FAIL_CLOSED: ' + (error.code ? 'Filesystem or runtime error (' + error.code + ')' : error.message));
  process.exitCode = 1;
}
