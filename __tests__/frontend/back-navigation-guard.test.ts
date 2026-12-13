import fs from 'fs';
import path from 'path';

/**
 * Contract guard for the "a back affordance never dead-ends" invariant.
 *
 * Every `src/app/**` route is URL-openable on Expo Web and native deep links can
 * target any of them, so a bare `router.back()` on a cold entry is a silent no-op
 * (only a development-only GO_BACK warning) and the control is dead. Only the
 * design-system navigation primitive may pop the stack, because that is where the
 * history check lives. Static gate in the same style as
 * `translation-coverage.test.ts`, so the class cannot return.
 */

const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['src/app', 'src/features', 'src/components', 'src/design-system', 'src/providers'];
const PRIMITIVE = 'src/design-system/navigation/safeBack.ts';

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rel, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(rel);
  }
  return out;
}

function linesMatching(pattern: RegExp): string[] {
  return SCAN_DIRS
    .flatMap((dir) => collectFiles(dir))
    .filter((rel) => rel !== PRIMITIVE)
    .flatMap((rel) =>
      fs
        .readFileSync(path.join(ROOT, rel), 'utf8')
        .split('\n')
        .map((text, index) => ({ text: text.trim(), index: index + 1 }))
        .filter(({ text }) => pattern.test(text) && !text.startsWith('*') && !text.startsWith('//'))
        .map(({ text, index }) => `${rel}:${index}: ${text}`),
    );
}

test('no file outside the navigation primitive calls router.back() directly', () => {
  expect(linesMatching(/\brouter\.back\(\)/)).toEqual([]);
});

test('no file outside the navigation primitive duplicates the canGoBack history check', () => {
  expect(linesMatching(/\bcanGoBack\s*\(/)).toEqual([]);
});
