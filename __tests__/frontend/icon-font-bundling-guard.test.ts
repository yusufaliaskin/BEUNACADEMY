import fs from 'fs';
import path from 'path';

/**
 * Contract guard for icon font bundling.
 *
 * `@expo/vector-icons` resolves to `build/IconsLazy.js`, which `require()`s all fifteen icon
 * sets at module scope (lines 121-135), so a single barrel import drags ~19 `.ttf` files into
 * the graph — measured 4,080,156 B of `res/*.ttf` in the four-ABI QA APK — while the app renders
 * exactly one family. Deep imports keep the dependency graph to the set that is used, and this
 * gate stops the barrel from returning. Same static style as `back-navigation-guard.test.ts`.
 */

const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['src/app', 'src/features', 'src/components', 'src/design-system', 'src/providers', 'src/services'];
const BARREL_IMPORT = /from\s+['"]@expo\/vector-icons['"]/;
const DEEP_IMPORT = /from\s+['"]@expo\/vector-icons\/([A-Za-z0-9]+)['"]/g;

function collectFiles(dir: string, out: string[] = []): string[] {
  const absolute = path.join(ROOT, dir);
  if (!fs.existsSync(absolute)) return out;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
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

describe('icon font bundling contract', () => {
  const files = SCAN_DIRS.flatMap((dir) => collectFiles(dir));
  const barrelUsers = files.filter((rel) => BARREL_IMPORT.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
  const families = new Set<string>();
  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const match of text.matchAll(DEEP_IMPORT)) {
      const family = match[1];
      if (family) families.add(family);
    }
  }

  it('scans a non-trivial source surface', () => {
    assertScanned(files.length);
  });

  it('never imports the @expo/vector-icons barrel that bundles every font', () => {
    expect(barrelUsers).toEqual([]);
  });

  it('ships exactly the icon family the design system renders', () => {
    expect([...families].sort()).toEqual(['Ionicons']);
  });
});

function assertScanned(count: number) {
  if (count < 200) throw new Error('icon import scan shrank to ' + count + ' files; widen SCAN_DIRS');
}
