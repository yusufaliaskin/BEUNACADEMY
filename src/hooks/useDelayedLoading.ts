import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Delays the visible loading state so fast loads (< delayMs) never flash a skeleton.
 * Apple HIG: avoid loading indicators for content that appears within ~250ms.
 */
export function useDelayedLoading(isLoading: boolean, delayMs = 250): boolean {
  const [showLoading, setShowLoading] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isLoading) {
      clearTimer();
      // Reset synchronously so the first frame after load shows content, not skeleton.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShowLoading(false);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setShowLoading(true);
    }, delayMs);
    return clearTimer;
  }, [isLoading, delayMs, clearTimer]);

  return showLoading;
}
