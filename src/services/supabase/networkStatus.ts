import { Platform } from 'react-native';
import { onlineManager } from '@tanstack/react-query';

type NetworkStatusListener = () => void;

const listeners = new Set<NetworkStatusListener>();
let nativeOnline = true;
let detachWebListeners: (() => void) | null = null;

function readWebNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

function notifyListeners(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

function syncWebListeners(): void {
  const isWeb = Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (!isWeb || listeners.size === 0) {
    detachWebListeners?.();
    detachWebListeners = null;
    return;
  }
  if (detachWebListeners) return;

  const handleOnline = () => {
    nativeOnline = true;
    onlineManager.setOnline(true);
    notifyListeners();
  };
  const handleOffline = () => {
    onlineManager.setOnline(false);
    notifyListeners();
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  detachWebListeners = () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}

/**
 * Current connectivity snapshot.
 * - Web uses browser `navigator.onLine` combined with transport reachability.
 * - Native starts `true`, flips to `false` on transport failure, and recovers on
 *   request success or app foreground transition without background polling.
 */
export function isNetworkOnline(): boolean {
  if (Platform.OS === 'web') {
    return readWebNavigatorOnline();
  }
  return nativeOnline;
}

/** Records a reachable HTTP response from Supabase and clears any offline state. */
export function recordNetworkSuccess(): void {
  const wasOnline = isNetworkOnline();
  if (!nativeOnline) {
    nativeOnline = true;
  }
  if (Platform.OS === 'web' && readWebNavigatorOnline()) {
    onlineManager.setOnline(true);
  }
  if (!wasOnline && isNetworkOnline()) {
    notifyListeners();
  }
}

/** Records a non-aborted transport failure (network unreachable / timeout). */
export function recordNetworkFailure(): void {
  if (Platform.OS === 'web') {
    const webOnline = readWebNavigatorOnline();
    if (!webOnline) {
      onlineManager.setOnline(false);
    }
    return;
  }
  if (!nativeOnline) return;
  nativeOnline = false;
  notifyListeners();
}

/**
 * Re-arms native connectivity state when the app returns to the foreground so
 * user-initiated reads can recover without background polling timers.
 */
export function handleNetworkAppStateChange(state: string): void {
  if (Platform.OS === 'web') return;
  if (state !== 'active') return;
  if (!nativeOnline) {
    nativeOnline = true;
    notifyListeners();
  }
}

/** Subscribes to connectivity changes; attaches web listeners only while subscribed. */
export function subscribeNetworkStatus(listener: NetworkStatusListener): () => void {
  listeners.add(listener);
  syncWebListeners();
  return () => {
    listeners.delete(listener);
    syncWebListeners();
  };
}

/** Test-only reset to restore initial connectivity and detach any listeners. */
export function resetNetworkStatusForTests(): void {
  listeners.clear();
  nativeOnline = true;
  detachWebListeners?.();
  detachWebListeners = null;
}
