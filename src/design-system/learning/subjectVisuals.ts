import type { IconName } from '@/design-system/primitives/Icon';

export interface SubjectVisual {
  readonly icon: IconName;
  readonly tone: 'blue' | 'red';
}

const FALLBACK: SubjectVisual = { icon: 'school-outline', tone: 'blue' };

const VISUALS: Readonly<Record<string, SubjectVisual>> = {
  'python-programlama': { icon: 'code-slash-outline', tone: 'blue' },
  python: { icon: 'code-slash-outline', tone: 'blue' },
  'web-gelistirme': { icon: 'globe-outline', tone: 'red' },
  web: { icon: 'globe-outline', tone: 'red' },
  'veri-ve-sql': { icon: 'server-outline', tone: 'blue' },
  'veri-bilimi': { icon: 'server-outline', tone: 'blue' },
  sql: { icon: 'server-outline', tone: 'blue' },
  'siber-guvenlik': { icon: 'shield-checkmark-outline', tone: 'red' },
  guvenlik: { icon: 'shield-checkmark-outline', tone: 'red' },
  'yapay-zeka': { icon: 'hardware-chip-outline', tone: 'blue' },
  ai: { icon: 'hardware-chip-outline', tone: 'blue' },
};

function normalize(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replaceAll('ı', 'i')
    .replaceAll('ş', 's')
    .replaceAll('ğ', 'g')
    .replaceAll('ü', 'u')
    .replaceAll('ö', 'o')
    .replaceAll('ç', 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Stable course/category visual mapping so every subject gets a distinct outline icon. */
export function getSubjectVisual(value?: string | null): SubjectVisual {
  if (!value) return FALLBACK;
  const key = normalize(value);
  if (VISUALS[key]) return VISUALS[key];
  if (key.includes('python')) return VISUALS.python ?? FALLBACK;
  if (key.includes('web')) return VISUALS.web ?? FALLBACK;
  if (key.includes('sql') || key.includes('veri')) return VISUALS['veri-ve-sql'] ?? FALLBACK;
  if (key.includes('siber') || key.includes('guvenlik')) return VISUALS['siber-guvenlik'] ?? FALLBACK;
  if (key.includes('yapay') || key.includes('zeka')) return VISUALS['yapay-zeka'] ?? FALLBACK;
  return FALLBACK;
}