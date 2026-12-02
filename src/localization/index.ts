import { TR_STRINGS } from './tr';

export { TR_STRINGS };

type NestedStringKeys<T, Prefix extends string = ''> = {
  [K in keyof T]: T[K] extends string
    ? `${Prefix}${K & string}`
    : T[K] extends (...args: never[]) => string
      ? never
      : T[K] extends Record<string, unknown>
        ? NestedStringKeys<T[K], `${Prefix}${K & string}.`>
        : never;
}[keyof T];

export type TranslationKey = NestedStringKeys<typeof TR_STRINGS>;

/**
 * Resolves a static Turkish UI string key cleanly.
 */
export function t(key: TranslationKey): string {
  const parts = key.split('.');
  let current: unknown = TR_STRINGS;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  return typeof current === 'string' ? current : key;
}
