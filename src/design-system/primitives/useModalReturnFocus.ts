import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** Captures the opener before RN Web's passive focus trap moves focus and restores after dismissal. */
export function useModalReturnFocus(
  visible: boolean,
  returnFocusTarget?: () => boolean,
  nativeOpenerRef?: RefObject<unknown>,
): () => void {
  const openerRef = useRef<HTMLElement | null>(null);
  const capturedRef = useRef(false);

  useLayoutEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    if (capturedRef.current) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    capturedRef.current = true;
  }, [visible]);

  return useCallback(() => {
    const opener = openerRef.current;
    openerRef.current = null;
    capturedRef.current = false;
    if (Platform.OS !== 'web') {
      if (returnFocusTarget?.()) return;
      const host = nativeOpenerRef?.current;
      if (host && typeof AccessibilityInfo.sendAccessibilityEvent === 'function') {
        AccessibilityInfo.sendAccessibilityEvent(host as never, 'focus');
      }
      return;
    }
    if (typeof document === 'undefined') return;
    const restore = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (returnFocusTarget?.()) return;
      if (opener?.isConnected) opener.focus();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(restore));
    else setTimeout(restore, 0);
  }, [nativeOpenerRef, returnFocusTarget]);
}
