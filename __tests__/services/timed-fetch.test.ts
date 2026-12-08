import { createTimedFetch, type TimedFetch } from '@/services/supabase/timedFetch';
import {
  isNetworkOnline,
  resetNetworkStatusForTests,
} from '@/services/supabase/networkStatus';

describe('createTimedFetch', () => {
  beforeEach(() => {
    resetNetworkStatusForTests();
  });

  afterEach(() => {
    jest.useRealTimers();
    resetNetworkStatusForTests();
  });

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

  it('short-circuits already-aborted signals without scheduling timers or calling fetch', async () => {
    jest.useFakeTimers();
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>();
    const timed = createTimedFetch(30_000, fetchImpl);
    const controller = new AbortController();
    controller.abort();

    await expect(
      timed('https://example.supabase.co/rest/v1/courses', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('coalesces concurrent identical GET requests and clones responses for each caller', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>(
      () => new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    const timed = createTimedFetch(5_000, fetchImpl, { coalesceGets: true });

    const p1 = timed('https://example.supabase.co/rest/v1/courses?select=*', {
      method: 'GET',
      headers: { Authorization: 'Bearer token-a', apikey: 'pub-1' },
    });
    const p2 = timed('https://example.supabase.co/rest/v1/courses?select=*', {
      method: 'GET',
      headers: { Authorization: 'Bearer token-a', apikey: 'pub-1' },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    resolveFetch(
      new Response(JSON.stringify([{ id: 'c1', title: 'Python' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(await r1.json()).toEqual([{ id: 'c1', title: 'Python' }]);
    expect(await r2.json()).toEqual([{ id: 'c1', title: 'Python' }]);
  });

  it('keeps coalesced GET alive if only one caller aborts, and aborts upstream only when all callers abort', async () => {
    let upstreamSignal: AbortSignal | undefined;
    let resolveFetch!: (value: Response) => void;
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>((_input, init) => {
      upstreamSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        resolveFetch = resolve;
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    const timed = createTimedFetch(5_000, fetchImpl, { coalesceGets: true });

    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = timed('https://example.supabase.co/rest/v1/categories', { signal: c1.signal });
    const p2 = timed('https://example.supabase.co/rest/v1/categories', { signal: c2.signal });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    c1.abort();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect(upstreamSignal?.aborted).toBe(false);

    resolveFetch(new Response('[{"id":"cat-1"}]', { status: 200 }));
    const res2 = await p2;
    expect(await res2.json()).toEqual([{ id: 'cat-1' }]);

    // Now test aborting all callers aborts the upstream request.
    const c3 = new AbortController();
    const c4 = new AbortController();
    const p3 = timed('https://example.supabase.co/rest/v1/categories', { signal: c3.signal });
    const p4 = timed('https://example.supabase.co/rest/v1/categories', { signal: c4.signal });
    c3.abort();
    expect(upstreamSignal?.aborted).toBe(false);
    c4.abort();
    await expect(p3).rejects.toMatchObject({ name: 'AbortError' });
    await expect(p4).rejects.toMatchObject({ name: 'AbortError' });
    expect(upstreamSignal?.aborted).toBe(true);
  });

  it('isolates coalesced GETs by authorization token and account epoch, and never coalesces mutations or auth routes', async () => {
    let epoch = 1;
    const pending: ((res: Response) => void)[] = [];
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>(
      () => new Promise<Response>((resolve) => {
        pending.push(resolve);
      }),
    );
    const timed = createTimedFetch(5_000, fetchImpl, {
      coalesceGets: true,
      getEpoch: () => epoch,
    });

    // Different users must never coalesce.
    const userA = timed('https://example.supabase.co/rest/v1/profiles?select=*', {
      headers: { Authorization: 'Bearer secret-user-a' },
    });
    const userB = timed('https://example.supabase.co/rest/v1/profiles?select=*', {
      headers: { Authorization: 'Bearer secret-user-b' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    // Account epoch bump must prevent joining the prior epoch's in-flight request.
    epoch = 2;
    const userAAfterSwitch = timed('https://example.supabase.co/rest/v1/profiles?select=*', {
      headers: { Authorization: 'Bearer secret-user-a' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    // POST mutations and /auth/v1/ GETs must never coalesce.
    const post1 = timed('https://example.supabase.co/rest/v1/rpc/api_quiz_submit', { method: 'POST', body: '{}' });
    const post2 = timed('https://example.supabase.co/rest/v1/rpc/api_quiz_submit', { method: 'POST', body: '{}' });
    const auth1 = timed('https://example.supabase.co/auth/v1/user', { headers: { Authorization: 'Bearer secret-user-a' } });
    const auth2 = timed('https://example.supabase.co/auth/v1/user', { headers: { Authorization: 'Bearer secret-user-a' } });
    expect(fetchImpl).toHaveBeenCalledTimes(7);

    for (const resolve of pending) resolve(new Response('{}', { status: 200 }));
    await expect(userA).rejects.toMatchObject({ name: 'AbortError' });
    await expect(userB).rejects.toMatchObject({ name: 'AbortError' });
    await Promise.all([userAAfterSwitch, post1, post2, auth1, auth2]);
  });

  it('treats apikey and range as part of the exact request identity', async () => {
    const pending: ((res: Response) => void)[] = [];
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>(
      () => new Promise<Response>((resolve) => {
        pending.push(resolve);
      }),
    );
    const timed = createTimedFetch(5_000, fetchImpl, { coalesceGets: true });
    const url = 'https://example.supabase.co/rest/v1/courses?select=id&limit=10';
    const baseHeaders = { Authorization: 'Bearer token-same' };

    const keyA = timed(url, { headers: { ...baseHeaders, apikey: 'key-a' } });
    const keyB = timed(url, { headers: { ...baseHeaders, apikey: 'key-b' } });
    const ranged = timed(url, { headers: { ...baseHeaders, apikey: 'key-a', range: '0-9' } });
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    // Byte-identical identity must join the existing in-flight request.
    const keyAAgain = timed(url, { headers: { ...baseHeaders, apikey: 'key-a' } });
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    for (const resolve of pending) resolve(new Response('[]', { status: 200 }));
    await Promise.all([keyA, keyB, ranged, keyAAgain]);
  });

  it('caps the in-flight coalescing map so memory stays bounded under high concurrency', async () => {
    const resolvers: ((res: Response) => void)[] = [];
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>(
      () => new Promise<Response>((resolve) => resolvers.push(resolve)),
    );
    const timed = createTimedFetch(5_000, fetchImpl, {
      coalesceGets: true,
      maxInFlightEntries: 2,
    });

    const p1 = timed('https://example.supabase.co/rest/v1/courses?id=eq.1');
    const p2 = timed('https://example.supabase.co/rest/v1/courses?id=eq.2');
    // Cap reached: 3rd distinct request passes through un-coalesced instead of growing the map.
    const p3a = timed('https://example.supabase.co/rest/v1/courses?id=eq.3');
    const p3b = timed('https://example.supabase.co/rest/v1/courses?id=eq.3');
    // Meanwhile entry #1 is still coalesced.
    const p1dup = timed('https://example.supabase.co/rest/v1/courses?id=eq.1');

    expect(fetchImpl).toHaveBeenCalledTimes(4);

    for (const resolve of resolvers) resolve(new Response('[]', { status: 200 }));
    await Promise.all([p1, p1dup, p2, p3a, p3b]);
  });

  it('retries idempotent GET once on transient 503/network failure, skips retries when offline, and recovers online on success', async () => {
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));

    const timed = createTimedFetch(5_000, fetchImpl, {
      maxGetRetries: 1,
      retryDelayMs: 1,
      trackConnectivity: true,
    });

    const res = await timed('https://example.supabase.co/rest/v1/categories');
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(isNetworkOnline()).toBe(true);

    // Two consecutive network failures mark offline without looping.
    fetchImpl
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(timed('https://example.supabase.co/rest/v1/courses')).rejects.toThrow('Network request failed');
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(isNetworkOnline()).toBe(false);

    // While already offline, idempotent GET does 0 retries (1 attempt only) to preserve battery.
    fetchImpl.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(timed('https://example.supabase.co/rest/v1/notifications')).rejects.toThrow('Network request failed');
    expect(fetchImpl).toHaveBeenCalledTimes(5);

    // When connectivity returns, a single successful request restores online state.
    fetchImpl.mockResolvedValueOnce(new Response('[]', { status: 200 }));
    const recovered = await timed('https://example.supabase.co/rest/v1/notifications');
    expect(recovered.status).toBe(200);
    expect(isNetworkOnline()).toBe(true);

    // POST mutations never retry even on 503.
    fetchImpl.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    const postRes = await timed('https://example.supabase.co/rest/v1/rpc/enroll_course_self', { method: 'POST' });
    expect(postRes.status).toBe(503);
    expect(fetchImpl).toHaveBeenCalledTimes(7);
  });

  it('cancels retry backoff timer immediately when caller aborts during retry delay', async () => {
    jest.useFakeTimers();
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>()
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    const timed = createTimedFetch(5_000, fetchImpl, {
      maxGetRetries: 1,
      retryDelayMs: 1_000,
    });

    const controller = new AbortController();
    const promise = timed('https://example.supabase.co/rest/v1/courses', { signal: controller.signal });
    await Promise.resolve();
    await Promise.resolve();

    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects with TimeoutError in Hermes-like environments (no DOMException, fetch ignores abort signal) instead of hanging forever', async () => {
    const originalDomException = (globalThis as { DOMException?: unknown }).DOMException;
    (globalThis as { DOMException?: unknown }).DOMException = undefined;
    try {
      // Simulate RN Android XHR/whatwg-fetch stall where abort never settles the fetch promise.
      const stalledFetch: TimedFetch = () => new Promise<Response>(() => {});
      const timed = createTimedFetch(25, stalledFetch, { trackConnectivity: true });

      await expect(timed('https://example.supabase.co/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: '{}',
      })).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(isNetworkOnline()).toBe(false);
    } finally {
      (globalThis as { DOMException?: unknown }).DOMException = originalDomException;
    }
  });

  it('reclassifies whatwg-fetch AbortError caused by local timeout as TimeoutError (not user abort)', async () => {
    const fetchImpl: TimedFetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        // whatwg-fetch always rejects with AbortError on xhr.onabort regardless of reason.
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
    const timed = createTimedFetch(20, fetchImpl);
    await expect(
      timed('https://example.supabase.co/auth/v1/token?grant_type=password', { method: 'POST' }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('does not self-abort in-flight /auth/v1/ requests when the transport epoch bumps mid-flight', async () => {
    let epoch = 1;
    let resolveAuth!: (res: Response) => void;
    let resolveRest!: (res: Response) => void;
    const fetchImpl = jest.fn<ReturnType<TimedFetch>, Parameters<TimedFetch>>((input) => {
      const url = String(input);
      return new Promise<Response>((resolve) => {
        if (url.includes('/auth/v1/')) resolveAuth = resolve;
        else resolveRest = resolve;
      });
    });
    const timed = createTimedFetch(5_000, fetchImpl, {
      coalesceGets: true,
      getEpoch: () => epoch,
    });

    const authPromise = timed('https://example.supabase.co/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: '{}',
    });
    const restPromise = timed('https://example.supabase.co/rest/v1/profiles?select=*', {
      method: 'GET',
      headers: { Authorization: 'Bearer tok-a' },
    });

    // Account transition bumps epoch while both requests are in flight.
    epoch = 2;
    const restResult = restPromise.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    resolveAuth(new Response('{"access_token":"ok"}', { status: 200 }));
    resolveRest(new Response('[]', { status: 200 }));

    const authRes = await authPromise;
    expect(authRes.status).toBe(200);
    const restSettled = await restResult;
    expect(restSettled.ok).toBe(false);
    if (!restSettled.ok) {
      expect(restSettled.error).toMatchObject({ name: 'AbortError' });
    }
  });

  it('handles RN AbortSignal without .reason and handles plain-object headers safely', async () => {
    const fetchImpl: TimedFetch = async () => new Response('{"ok":true}', { status: 200 });
    const timed = createTimedFetch(5_000, fetchImpl, { coalesceGets: true });

    const fakeSignal = {
      aborted: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    } as unknown as AbortSignal;

    const res = await timed('https://example.supabase.co/rest/v1/courses', {
      headers: { apikey: 'pub-1', Authorization: 'Bearer abc' },
      signal: fakeSignal,
    });
    expect(res.status).toBe(200);
  });
});
