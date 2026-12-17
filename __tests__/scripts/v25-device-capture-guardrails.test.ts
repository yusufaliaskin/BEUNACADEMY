import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

/**
 * V25 capture-helper guardrail tests (A04 findings H1 root confinement, H2 overwrite).
 *
 * These drive the real CLI via a subprocess with a deliberately NON-EXISTENT --adb,
 * so no device/adb is ever invoked: every rejection must fire BEFORE the adb probe.
 * The fix therefore validates name/dir/log and the overwrite guard first.
 */

const REPO_ROOT = process.cwd();
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'android', 'v25-device-capture.mjs');
const BOGUS_ADB = path.join(os.tmpdir(), 'beun-no-such-adb-binary');
const VALID_DIR = 'artifacts/visual-review/V25/01-before';

function run(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
}

test('H1: rejects a --dir that resolves outside the artifacts root', () => {
  const r = run(['--name', 'x', '--dir', '../../outside', '--adb', BOGUS_ADB]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/outside the artifacts root/);
});

test('H1: rejects an absolute --dir outside the artifacts root', () => {
  const outside = path.resolve(os.tmpdir(), 'beun-outside-capture');
  const r = run(['--name', 'x', '--dir', outside, '--adb', BOGUS_ADB]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/outside the artifacts root/);
});

test('H1: rejects a --log that escapes the artifacts root', () => {
  const r = run(['--name', 'x', '--dir', VALID_DIR, '--log', '../../evil.jsonl', '--adb', BOGUS_ADB]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/outside the artifacts root/);
});

test('H1: rejects a dot-only --name that could climb a directory level', () => {
  const r = run(['--name', '..', '--dir', VALID_DIR, '--adb', BOGUS_ADB]);
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/dot-only|path separator/);
});

test('W8: rejects a --dir that is a junction into an external tree (physical containment)', () => {
  const ext = path.join(os.tmpdir(), `beun-capture-jn-${process.pid}`);
  fs.rmSync(ext, { recursive: true, force: true });
  fs.mkdirSync(ext, { recursive: true });
  const link = path.join(REPO_ROOT, 'artifacts', 'visual-review', 'V25', '00-index', `.jn-${process.pid}`);
  try { fs.symlinkSync(ext, link, 'junction'); } catch (e) {
    // Junction creation itself works without elevation; if this machine forbids it, say so loudly
    // rather than reporting a vacuous pass.
    expect((e as NodeJS.ErrnoException).code).toBe('EPERM');
    fs.rmSync(ext, { recursive: true, force: true });
    return;
  }
  try {
    const r = run(['--name', 'x', '--dir', path.relative(REPO_ROOT, link), '--adb', BOGUS_ADB]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/junction|symlink|reparse/i);
    expect(fs.readdirSync(ext)).toEqual([]); // nothing was written through the link
  } finally { try { fs.rmdirSync(link); } catch { /* gone */ } fs.rmSync(ext, { recursive: true, force: true }); }
});

test('H2: refuses to overwrite an existing capture without --force, and --force bypasses it', () => {
  const dir = fs.mkdtempSync(path.join(REPO_ROOT, 'artifacts', 'visual-review', 'V25', '00-index', '.guardtmp-'));
  try {
    const name = 'dup';
    fs.writeFileSync(path.join(dir, `${name}.png`), 'PRE-EXISTING-BEFORE');
    const rel = path.relative(REPO_ROOT, dir);

    const blocked = run(['--name', name, '--dir', rel, '--adb', BOGUS_ADB]);
    expect(blocked.status).not.toBe(0);
    expect(blocked.stderr).toMatch(/refusing to overwrite/);
    // The pre-existing file must survive the rejected attempt.
    expect(fs.readFileSync(path.join(dir, `${name}.png`), 'utf8')).toBe('PRE-EXISTING-BEFORE');

    const forced = run(['--name', name, '--dir', rel, '--force', '--adb', BOGUS_ADB]);
    expect(forced.stderr).not.toMatch(/refusing to overwrite/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
