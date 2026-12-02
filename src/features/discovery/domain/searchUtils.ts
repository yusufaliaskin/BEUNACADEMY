/**
 * Normalizes text for Turkish (tr-TR) locale-aware search under Unicode NFC.
 * Explicitly folds İ -> i and I -> ı before tr-TR lowercasing.
 */
export function normalizeTurkishSearch(input: string): string {
  return input
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR');
}

/** Returns true if `haystack` contains `query` under Turkish NFC normalization. */
export function matchesTurkishSearch(haystack: string | null | undefined, query: string): boolean {
  if (!haystack) return false;
  const normalizedQuery = normalizeTurkishSearch(query);
  if (!normalizedQuery) return true;
  return normalizeTurkishSearch(haystack).includes(normalizedQuery);
}

export interface LatestRequestHandle {
  readonly id: number;
  readonly signal: AbortSignal;
}

export interface LatestRequestGuard {
  next(): LatestRequestHandle;
  isLatest(id: number): boolean;
  cancelAll(): void;
}

/**
 * Latest-request-wins guard for debounced search and async catalog queries.
 * Aborts the previous in-flight request whenever a newer request starts.
 */
export function createLatestRequestGuard(): LatestRequestGuard {
  let latestId = 0;
  let currentController: AbortController | null = null;

  return {
    next(): LatestRequestHandle {
      if (currentController) {
        currentController.abort('superseded');
      }
      latestId += 1;
      currentController = new AbortController();
      return {
        id: latestId,
        signal: currentController.signal,
      };
    },
    isLatest(id: number): boolean {
      return id === latestId;
    },
    cancelAll(): void {
      if (currentController) {
        currentController.abort('cancelled');
        currentController = null;
      }
      latestId += 1;
    },
  };
}
