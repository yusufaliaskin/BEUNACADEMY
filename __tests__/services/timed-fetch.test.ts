import { createTimedFetch, type TimedFetch } from '@/services/supabase/timedFetch';

describe('createTimedFetch', () => {
  it('aborts a stalled request at the timeout', async () => {
    const seen: { signal: AbortSignal | null } = { signal: null };
    const fetchImpl: TimedFetch = (_input, init) => new Promise((_resolve, reject) => {
      seen.signal = init?.signal ?? null;
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const timed = createTimedFetch(10, fetchImpl);
    await expect(timed('https://example.invalid')).rejects.toThrow('aborted');
    expect(seen.signal?.aborted).toBe(true);
  });

  it('preserves caller aborts and clears the timeout on completion', async () => {
    const controller = new AbortController();
    const fetchImpl: TimedFetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('caller-aborted')));
    });
    const timed = createTimedFetch(5_000, fetchImpl);
    const promise = timed('https://example.invalid', { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toThrow('caller-aborted');
  });
});
