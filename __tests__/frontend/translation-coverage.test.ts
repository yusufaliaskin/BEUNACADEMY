import fs from 'node:fs';
import path from 'node:path';
import { EN_STRINGS } from '@/localization/en';

const ROOT = path.resolve(__dirname, '../../src');
const EXEMPT = new Set(['BEÜN Academy', '‹', '›', '']);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function turkish(value: string): boolean {
  return /[çğıöşüÇĞİÖŞÜ]/.test(value);
}

describe('English translation coverage', () => {
  it('covers every Turkish UI property and JSX text node', () => {
    const missing = new Set<string>();
    for (const file of walk(ROOT)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/(?:label|title|description|placeholder|helperText|message|safeMessage)\s*[=:]\s*["']([^"'\n]{1,200})["']/g)) {
        const value = match[1]!.trim();
        if (turkish(value) && !(value in EN_STRINGS) && !EXEMPT.has(value)) missing.add(value);
      }
      for (const match of source.matchAll(/>\s*([^<>{} \n][^<>{}\n]{1,160}?)\s*</g)) {
        const value = match[1]!.trim();
        if (turkish(value) && !(value in EN_STRINGS) && !EXEMPT.has(value)) missing.add(value);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });
});
