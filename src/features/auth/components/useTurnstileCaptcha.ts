import { useCallback, useMemo, useState } from 'react';
import {
  TURNSTILE_MESSAGES,
  isTurnstileEnabled,
  resolveTurnstileSiteKey,
} from './TurnstileWidget.types';

export interface TurnstileCaptchaState {
  /** True when a public site key is configured; the widget renders only then. */
  readonly enabled: boolean;
  readonly siteKey: string | null;
  /** The single-use token issued by Cloudflare, or null when unsolved. */
  readonly token: string | null;
  /** Human-readable captcha problem, if any. */
  readonly error: string | null;
  /** Incremented on every reset; the widget re-renders a fresh challenge. */
  readonly resetKey: number;
  readonly handleToken: (token: string | null) => void;
  readonly handleExpire: () => void;
  readonly handleError: (code?: string) => void;
  readonly reset: () => void;
}

/**
 * Shared CAPTCHA state for the authentication screens.
 *
 * When no site key is configured the CAPTCHA stays completely disabled:
 * `enabled` is false, no widget renders and every auth call is sent without a
 * token, so the existing flows behave exactly as before.
 */
export function useTurnstileCaptcha(options?: {
  readonly siteKey?: string | null;
}): TurnstileCaptchaState {
  const siteKey = resolveTurnstileSiteKey(options?.siteKey);
  const enabled = isTurnstileEnabled(options?.siteKey);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const handleToken = useCallback((value: string | null) => {
    setToken(value);
    if (value) setError(null);
  }, []);

  const handleExpire = useCallback(() => {
    setToken(null);
    setError(TURNSTILE_MESSAGES.required);
  }, []);

  const handleError = useCallback(() => {
    setToken(null);
    setError(TURNSTILE_MESSAGES.challengeFailed);
  }, []);

  const reset = useCallback(() => {
    setToken(null);
    setError(null);
    setResetKey((value) => value + 1);
  }, []);

  return useMemo(
    () => ({
      enabled,
      siteKey,
      token,
      error,
      resetKey,
      handleToken,
      handleExpire,
      handleError,
      reset,
    }),
    [enabled, siteKey, token, error, resetKey, handleToken, handleExpire, handleError, reset],
  );
}
