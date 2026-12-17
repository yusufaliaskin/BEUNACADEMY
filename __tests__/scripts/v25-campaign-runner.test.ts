import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

/**
 * V25 campaign-runner guardrails (A02 W2, blocker #3).
 *
 * The runner is a DRY-RUN emitter: it must NEVER invoke adb, must pin the VIEW
 * intent to the QA package with `-p` (CAPTURE-PLAN §2b), keep the root route on
 * an explicit `-n` component, and offer `--help` so a human reviews the emitted
 * queue before running it.
 *
 * Each test feeds a self-contained temp CSV so it never depends on the
 * gitignored artifacts/visual-review/V25 index existing on disk.
 */

const REPO_ROOT = process.cwd();
const RUNNER = path.join(REPO_ROOT, 'scripts', 'android', 'v25-campaign-runner.mjs');
const HEADER = 'screen_id,route,theme,ui_state,scroll_position,required_role,blocker_note';

function run(args: string[]) {
  return spawnSync(process.execPath, [RUNNER, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
}

function withCsv(dataRows: string[], body: (file: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beun-runner-'));
  const file = path.join(dir, 'index.csv');
  fs.writeFileSync(file, [HEADER, ...dataRows].join('\n') + '\n');
  try {
    body(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('VIEW-intent navigation pins the QA package with -p, not a bare positional', () => {
  withCsv(['student-login,/login,light,default,top,student,'], (file) => {
    const r = run(['--csv', file, '--format', 'text']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/-d "beunacademy-qa:\/\/login" -p dev\.beun\.academy/);
    expect(r.stdout).not.toMatch(/-d "beunacademy-qa:\/\/login" dev\.beun\.academy/);
  });
});

test('root-route navigation stays an explicit -n component', () => {
  withCsv(['system-splash,/,light,default,top,system,'], (file) => {
    const r = run(['--csv', file, '--format', 'text']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/am start -n dev\.beun\.academy\/\.MainActivity/);
    expect(r.stdout).not.toMatch(/-d "beunacademy-qa:\/\/" -p/);
  });
});

test('--help prints usage and exits 0 without reading a CSV or touching adb', () => {
  const r = run(['--help']);
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/usage:.*v25-campaign-runner/i);
  expect(r.stdout).toMatch(/--screen-id/);
  expect(r.stdout).toMatch(/DRY RUN|never invokes adb|does not invoke adb/i);
});
