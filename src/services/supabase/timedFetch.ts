import {
  isNetworkOnline,
  recordNetworkFailure,
  recordNetworkSuccess,
} from './networkStatus';

export type TimedFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface TimedFetchOptions {
  /** Deduplicate concurrent identical GET/HEAD reads across callers (default: false). */
  readonly coalesceGets?: boolean;
  /** Maximum retries for transient failures on idempotent GET/HEAD reads (default: 0). */
  readonly maxGetRetries?: number;
  /** Delay before retrying a transient GET failure in ms (default: 250). */
  readonly retryDelayMs?: number;
  /** Report transport reachability to `networkStatus` (default: false). */
  readonly trackConnectivity?: boolean;
  /** Hard cap on concurrent tracked coalescing keys to bound RAM (default: 128). */
  readonly maxInFlightEntries?: number;
  /** Account/transport epoch supplier to isolate coalesced flights across account switches. */
  readonly getEpoch?: () => number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_IN_FLIGHT = 128;
const DEFAULT_RETRY_DELAY_MS = 250;
const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === 'AbortError') {
    return reason;
  }
  const error = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function createTimeoutError(): Error {
  const error = new Error('The network request timed out.');
  error.name = 'TimeoutError';
  return error;
}

function isAbortError(error: unknown): boolean {
  if (error === 'account_switched') return true;
  if (!error || typeof error !== 'object') return false;
  const record = error as { name?: unknown; code?: unknown };
  return record.name === 'AbortError' || record.code === 'ABORT_ERR';
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { name?: unknown; code?: unknown };
  return record.name === 'TimeoutError' || record.code === 'TIMEOUT';
}

function safeGetSignalReason(signal: AbortSignal | null | undefined): unknown {
  if (!signal) return undefined;
  try {
    return 'reason' in signal ? signal.reason : undefined;
  } catch {
    return undefined;
  }
}

function safeAbortController(controller: AbortController, reason?: unknown): void {
  try {
    if (reason !== undefined) {
      controller.abort(reason);
      return;
    }
    controller.abort();
  } catch {
    try {
      controller.abort();
    } catch {
      // Ignore polyfill/Hermes abort edge failures; timeout race still settles the caller.
    }
  }
}

function isAuthEndpoint(input: RequestInfo | URL): boolean {
  return resolveUrlString(input).toLowerCase().includes('/auth/v1/');
}

function fnv1aFingerprint(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

function resolveMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request && input.method) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function resolveUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return String(input);
}

function collectHeaders(input: RequestInfo | URL, init?: RequestInit): Headers {
  const headers = new Headers();
  const appendEntries = (source: HeadersInit | Headers) => {
    try {
      new Headers(source).forEach((value, key) => headers.set(key, value));
    } catch {
      if (Array.isArray(source)) {
        for (const entry of source) {
          if (entry && entry.length >= 2) {
            try {
              headers.set(String(entry[0]), String(entry[1]));
            } catch {
              // Skip invalid header name/value on RN whatwg-fetch.
            }
          }
        }
      } else if (source && typeof source === 'object') {
        for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
          if (value !== undefined && value !== null) {
            try {
              headers.set(key, String(value));
            } catch {
              // Skip invalid header name/value on RN whatwg-fetch.
            }
          }
        }
      }
    }
  };
  if (typeof Request !== 'undefined' && input instanceof Request) {
    appendEntries(input.headers);
  }
  if (init?.headers) {
    appendEntries(init.headers);
  }
  return headers;
}

function buildCoalesceKey(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  epoch: number,
): string | null {
  const method = resolveMethod(input, init);
  if (method !== 'GET' && method !== 'HEAD') return null;

  const url = resolveUrlString(input);
  if (isAuthEndpoint(url)) return null;

  const headers = collectHeaders(input, init);
  const cacheControl = (headers.get('cache-control') ?? '').toLowerCase();
  const pragma = (headers.get('pragma') ?? '').toLowerCase();
  if (cacheControl.includes('no-cache') || cacheControl.includes('no-store') || pragma.includes('no-cache')) {
    return null;
  }

  const auth = headers.get('authorization') ?? '';
  const apiKey = headers.get('apikey') ?? '';
  const authDigest = fnv1aFingerprint(`${auth}::${apiKey}`);
  const headerSlice = [
    headers.get('accept') ?? '',
    headers.get('accept-profile') ?? '',
    headers.get('range') ?? '',
    headers.get('prefer') ?? '',
  ].join('|');

  return `${epoch}::${method}::${url}::${authDigest}::${headerSlice}`;
}

function cloneResponse(response: Response): Response {
  if (typeof response.clone === 'function') {
    try {
      return response.clone();
    } catch {
      return response;
    }
  }
  return response;
}

function isTransientNetworkFailure(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== 'object') return false;
  const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
  return (
    message.includes('network request failed') ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('econnreset') ||
    message.includes('econnrefused') ||
    message.includes('etimedout') ||
    message.includes('eai_again') ||
    message.includes('socket hang up')
  );
}

function sleepWithSignal(delayMs: number, signal: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(safeGetSignalReason(signal)));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(safeGetSignalReason(signal)));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface InFlightGetEntry {
  readonly upstreamController: AbortController;
  readonly promise: Promise<Response>;
  activeWaiters: number;
}

/**
 * Bounds every Supabase request so a stalled network cannot leave a screen on an
 * endless skeleton, optionally coalescing concurrent identical GET reads and
 * performing bounded transient retries without hammering an offline device.
 */
export function createTimedFetch(
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl: TimedFetch = (input, init) => fetch(input, init),
  options: TimedFetchOptions = {},
): TimedFetch {
  const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const coalesceGets = options.coalesceGets ?? false;
  const maxGetRetries = Math.max(0, Math.trunc(options.maxGetRetries ?? 0));
  const retryDelayMs = Math.max(0, Math.trunc(options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS));
  const trackConnectivity = options.trackConnectivity ?? false;
  const maxInFlightEntries = Math.max(1, Math.trunc(options.maxInFlightEntries ?? DEFAULT_MAX_IN_FLIGHT));
  const getEpoch = options.getEpoch ?? (() => 0);

  const inFlightGets = new Map<string, InFlightGetEntry>();

  const executeAttempt = (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    externalSignal: AbortSignal | null,
  ): Promise<{ readonly response: Response; readonly timedOut: boolean }> => {
    if (externalSignal?.aborted) {
      return Promise.reject(createAbortError(safeGetSignalReason(externalSignal)));
    }

    const controller = new AbortController();
    let timedOut = false;
    let settled = false;
    const onExternalAbort = () => safeAbortController(controller, safeGetSignalReason(externalSignal));
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      externalSignal?.removeEventListener('abort', onExternalAbort);
    };

    return new Promise((resolve, reject) => {
      const settleResolve = (response: Response) => {
        if (settled) return;
        cleanup();
        resolve({ response, timedOut });
      };
      const settleReject = (caught: unknown) => {
        if (settled) return;
        cleanup();
        if (timedOut && !externalSignal?.aborted && (isAbortError(caught) || isTimeoutError(caught))) {
          reject(createTimeoutError());
          return;
        }
        reject(caught);
      };

      timer = setTimeout(() => {
        timedOut = true;
        safeAbortController(controller);
        // Defer the hard timeout rejection by one microtask so synchronous abort
        // listeners still propagate their error, while a stalled RN Android XHR
        // that drops `onabort` can NEVER hang the caller indefinitely.
        Promise.resolve().then(() => {
          if (!settled) {
            settleReject(createTimeoutError());
          }
        });
      }, effectiveTimeoutMs);

      try {
        fetchImpl(input, { ...init, signal: controller.signal }).then(settleResolve, settleReject);
      } catch (syncError) {
        settleReject(syncError);
      }
    });
  };

  const executeWithRetry = async (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    externalSignal: AbortSignal | null,
  ): Promise<Response> => {
    const method = resolveMethod(input, init);
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const allowRetries = isIdempotent && maxGetRetries > 0 && isNetworkOnline();
    const totalAttempts = allowRetries ? 1 + maxGetRetries : 1;

    for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
      const hasNextAttempt = attempt + 1 < totalAttempts;
      try {
        const { response } = await executeAttempt(input, init, externalSignal);
        if (hasNextAttempt && TRANSIENT_HTTP_STATUSES.has(response.status)) {
          await sleepWithSignal(retryDelayMs, externalSignal);
          continue;
        }
        if (trackConnectivity) {
          recordNetworkSuccess();
        }
        return response;
      } catch (caught) {
        if (externalSignal?.aborted) {
          throw caught;
        }
        const canRetryTransient =
          hasNextAttempt &&
          isNetworkOnline() &&
          isTransientNetworkFailure(caught);
        if (canRetryTransient) {
          await sleepWithSignal(retryDelayMs, externalSignal);
          continue;
        }
        if (trackConnectivity && (isTimeoutError(caught) || !isAbortError(caught))) {
          recordNetworkFailure();
        } else if (trackConnectivity && isAbortError(caught) && !externalSignal?.aborted) {
          // Request timed out locally -> surface transport failure for native offline detection.
          recordNetworkFailure();
        }
        throw caught;
      }
    }

    throw new Error('Unreachable timedFetch retry state');
  };

  return async (input, init) => {
    const callerSignal = init?.signal ?? null;
    if (callerSignal?.aborted) {
      throw createAbortError(safeGetSignalReason(callerSignal));
    }

    const requestEpoch = getEpoch();
    const isAuthRequest = isAuthEndpoint(input);
    const coalesceKey = coalesceGets ? buildCoalesceKey(input, init, requestEpoch) : null;
    if (!coalesceKey) {
      const response = await executeWithRetry(input, init, callerSignal);
      // Auth endpoints own account transitions and must never be self-aborted by an
      // overlapping epoch bump during login, MFA verification, or token refresh.
      if (!isAuthRequest && getEpoch() !== requestEpoch) {
        throw createAbortError('account_switched');
      }
      return response;
    }

    let entry = inFlightGets.get(coalesceKey);
    if (!entry) {
      if (inFlightGets.size >= maxInFlightEntries) {
        const response = await executeWithRetry(input, init, callerSignal);
        if (!isAuthRequest && getEpoch() !== requestEpoch) {
          throw createAbortError('account_switched');
        }
        return response;
      }
      const upstreamController = new AbortController();
      const created: InFlightGetEntry = {
        upstreamController,
        activeWaiters: 0,
        promise: executeWithRetry(input, init, upstreamController.signal).finally(() => {
          if (inFlightGets.get(coalesceKey) === created) {
            inFlightGets.delete(coalesceKey);
          }
        }),
      };
      inFlightGets.set(coalesceKey, created);
      entry = created;
    }

    entry.activeWaiters += 1;
    let released = false;
    const releaseWaiter = () => {
      if (released) return;
      released = true;
      entry.activeWaiters = Math.max(0, entry.activeWaiters - 1);
      if (entry.activeWaiters === 0) {
        if (inFlightGets.get(coalesceKey) === entry) {
          inFlightGets.delete(coalesceKey);
        }
        safeAbortController(entry.upstreamController);
      }
    };

    return new Promise<Response>((resolve, reject) => {
      const onCallerAbort = () => {
        releaseWaiter();
        reject(createAbortError(safeGetSignalReason(callerSignal)));
      };
      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

      entry.promise.then(
        (response) => {
          callerSignal?.removeEventListener('abort', onCallerAbort);
          if (callerSignal?.aborted) {
            reject(createAbortError(safeGetSignalReason(callerSignal)));
            return;
          }
          if (getEpoch() !== requestEpoch) {
            reject(createAbortError('account_switched'));
            return;
          }
          resolve(cloneResponse(response));
        },
        (error) => {
          callerSignal?.removeEventListener('abort', onCallerAbort);
          reject(error);
        },
      );
    });
  };
}
