export type TimedFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Bounds every Supabase request so a stalled network cannot leave a screen on an
 * endless skeleton. Caller aborts (account switch/query cancellation) are preserved.
 */
export function createTimedFetch(timeoutMs = 30_000, fetchImpl: TimedFetch = (input, init) => fetch(input, init)): TimedFetch {
  return async (input, init) => {
    const controller = new AbortController();
    const external = init?.signal ?? null;
    const abort = () => controller.abort();
    if (external?.aborted) controller.abort();
    else external?.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeoutMs);
    try {
      return await fetchImpl(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      external?.removeEventListener('abort', abort);
    }
  };
}
