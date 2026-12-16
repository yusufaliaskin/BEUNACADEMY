import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { Button, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  TURNSTILE_MESSAGES,
  TURNSTILE_SCRIPT_SRC,
  resolveTurnstileSiteKey,
  type TurnstileWidgetProps,
} from './TurnstileWidget.types';

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  language?: string;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'error-callback'?: (code?: string) => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

/**
 * Loads Cloudflare's explicit-render bundle once per document. The script is
 * always served from HTTPS and no secret key is ever requested or stored.
 */
export function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Turnstile tarayıcı ortamında çalışır.'));
  }
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile-script="true"]');
    const onLoad = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        scriptPromise = null;
        reject(new Error('Güvenlik doğrulaması başlatılamadı.'));
      }
    };
    const onError = () => {
      scriptPromise = null;
      reject(new Error('Güvenlik doğrulaması yüklenemedi.'));
    };

    if (existing) {
      existing.addEventListener('load', onLoad, { once: true });
      existing.addEventListener('error', onError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.dataset.turnstileScript = 'true';
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Mirrors the newest callback into a ref after every commit. Refs must never
 * be written during render, so the sync happens in an effect.
 */
function useLatest<T>(value: T): React.MutableRefObject<T> {
  const ref = React.useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Web Cloudflare Turnstile widget.
 *
 * The official script is loaded from `challenges.cloudflare.com` over HTTPS,
 * the widget is rendered explicitly into a container, and every callback is
 * validated before it reaches the app. Unmounting removes the widget so no
 * duplicate instance can survive a screen change.
 */
export function TurnstileWidget({
  siteKey,
  onToken,
  onExpire,
  onError,
  resetKey = 0,
  action,
  error,
  testID = 'turnstile-widget',
}: TurnstileWidgetProps) {
  const resolvedKey = resolveTurnstileSiteKey(siteKey);
  const { resolvedMode, colors } = useTheme();
  const isDark = resolvedMode === 'dark';
  const language = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useLatest(onToken);
  const onExpireRef = useLatest(onExpire);
  const onErrorRef = useLatest(onError);

  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadingState, setLoadingState] = useState<{ attempt: string; loading: boolean }>({
    attempt: `${resetKey}:0`,
    loading: true,
  });
  const [loadErrorState, setLoadErrorState] = useState<{
    readonly attempt: string;
    readonly message: string;
  } | null>(null);

  /**
   * Identity of the current challenge attempt. A new attempt key removes the
   * previous widget and renders a fresh one, which resets the challenge and
   * prevents duplicate widget instances.
   */
  const attempt = `${resetKey}:${reloadNonce}`;
  const loading = loadingState.attempt === attempt ? loadingState.loading : true;
  const loadError = loadErrorState?.attempt === attempt ? loadErrorState.message : null;

  useEffect(() => {
    if (!resolvedKey) return;
    let active = true;
    const currentAttempt = attempt;

    void loadTurnstileScript()
      .then((api) => {
        if (!active || !containerRef.current) return;
        if (widgetIdRef.current) {
          try {
            api.remove(widgetIdRef.current);
          } catch {
            // The previous widget is already gone.
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: resolvedKey,
          action,
          language: language === 'en' ? 'en' : 'tr',
          theme: isDark ? 'dark' : 'light',
          size: 'flexible',
          callback: (token) => {
            setLoadErrorState(null);
            onTokenRef.current(token);
          },
          'expired-callback': () => {
            onTokenRef.current(null);
            onExpireRef.current?.();
          },
          'timeout-callback': () => {
            onTokenRef.current(null);
            onExpireRef.current?.();
          },
          'error-callback': (code) => {
            onTokenRef.current(null);
            setLoadErrorState({ attempt: currentAttempt, message: TURNSTILE_MESSAGES.challengeFailed });
            onErrorRef.current?.(code);
          },
        });
        setLoadingState({ attempt: currentAttempt, loading: false });
      })
      .catch(() => {
        if (!active) return;
        onTokenRef.current(null);
        setLoadErrorState({ attempt: currentAttempt, message: TURNSTILE_MESSAGES.loadFailed });
        onErrorRef.current?.('LOAD_FAILED');
        setLoadingState({ attempt: currentAttempt, loading: false });
      });

    return () => {
      active = false;
      if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors.
        }
        widgetIdRef.current = null;
      }
    };
  }, [resolvedKey, action, isDark, language, attempt, onTokenRef, onExpireRef, onErrorRef]);

  if (!resolvedKey) return null;

  const displayError = loadError ?? error ?? null;

  return (
    <View
      testID={testID}
      role="group"
      accessibilityLabel={TURNSTILE_MESSAGES.label}
      style={[styles.container, { borderColor: displayError ? colors.danger : colors.border.subtle }]}
    >
      {loading && !loadError ? (
        <Text variant="caption" tone="secondary" testID={`${testID}-loading`}>
          Güvenlik doğrulaması yükleniyor…
        </Text>
      ) : null}
      <View style={styles.webSlot}>
        <div ref={containerRef} style={{ width: '100%', minHeight: 65 }} />
      </View>
      {displayError ? (
        <View style={styles.errorRow}>
          <Text variant="caption" tone="danger" style={styles.errorText} testID={`${testID}-error`}>
            {displayError}
          </Text>
          {loadError ? (
            <Button
              label={TURNSTILE_MESSAGES.retry}
              variant="ghost"
              size="sm"
              onPress={() => setReloadNonce((value) => value + 1)}
              testID={`${testID}-retry`}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: SPACING.sm,
    gap: SPACING.xs,
  },
  webSlot: {
    width: '100%',
    minHeight: 65,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  errorText: {
    flex: 1,
  },
});
