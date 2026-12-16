import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { useTheme } from '@/providers/ThemeProvider';
import { useLanguage } from '@/localization/languageStore';
import { Button, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  DEFAULT_TURNSTILE_BASE_URL,
  TURNSTILE_MESSAGES,
  TURNSTILE_ORIGIN_WHITELIST,
  TURNSTILE_SCRIPT_SRC,
  isAllowedTurnstileNavigationUrl,
  parseTurnstileWebViewMessage,
  resolveTurnstileSiteKey,
  type TurnstileWidgetProps,
} from './TurnstileWidget.types';

/**
 * The native WebView is loaded lazily: `react-native-webview` registers a
 * TurboModule that only exists inside a real app binary, so a static import
 * would break every non-native environment (tests, web bundling).
 */
type TurnstileWebViewComponent = React.ComponentType<WebViewProps>;

interface LoadedWebView {
  readonly component: TurnstileWebViewComponent | null;
  readonly failed: boolean;
}

let cachedWebView: LoadedWebView | null = null;

function loadWebViewComponent(): LoadedWebView {
  if (cachedWebView) return cachedWebView;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const module = require('react-native-webview') as { WebView: TurnstileWebViewComponent };
    cachedWebView = { component: module.WebView, failed: false };
  } catch {
    cachedWebView = { component: null, failed: true };
  }
  return cachedWebView;
}

/**
 * Content-Security-Policy for the inline widget document. Scripts are limited
 * to Cloudflare's challenge host (plus our own bootstrap script), frames and
 * connections are limited to the same origin, and no mixed content is allowed.
 */
const TURNSTILE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'unsafe-inline'",
  "frame-src https://challenges.cloudflare.com",
  "connect-src https://challenges.cloudflare.com",
  "img-src data: blob: https://challenges.cloudflare.com",
  "font-src data: https://challenges.cloudflare.com",
].join('; ');

function buildTurnstileHtml(options: {
  siteKey: string;
  theme: 'light' | 'dark';
  language: 'tr' | 'en';
  action?: string;
}): string {
  /**
   * The config is injected into an inline `<script>` element, whose content the
   * HTML parser terminates at the first `</script` — regardless of JS quoting.
   * The site key is a build-time value and no upstream layer constrains its
   * character set (`resolveTurnstileSiteKey` only trims), so every `<` is
   * escaped to a JS unicode sequence. The parsed value is identical, so valid
   * Cloudflare keys are unaffected; only script breakout is removed.
   */
  const configJson = JSON.stringify({
    sitekey: options.siteKey,
    theme: options.theme,
    language: options.language,
    action: options.action ?? 'login',
  }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="${options.language}">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${TURNSTILE_CSP}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <style>
    html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
    #cf-turnstile { width: 100%; display: flex; justify-content: center; align-items: center; min-height: 65px; }
  </style>
  <script src="${TURNSTILE_SCRIPT_SRC}" async defer onload="window.__initTurnstile && window.__initTurnstile()" onerror="window.__postTurnstile({type:'error',code:'SCRIPT_LOAD_FAILED'})"></script>
</head>
<body>
  <div id="cf-turnstile"></div>
  <script>
    (function() {
      var cfg = ${configJson};
      var widgetId = null;
      window.__postTurnstile = function(msg) {
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify(msg));
          }
        } catch (e) {}
      };
      window.__initTurnstile = function() {
        if (!window.turnstile) return;
        try {
          widgetId = window.turnstile.render('#cf-turnstile', {
            sitekey: cfg.sitekey,
            theme: cfg.theme,
            language: cfg.language,
            action: cfg.action,
            size: 'flexible',
            callback: function(token) { window.__postTurnstile({ type: 'token', token: token }); },
            'expired-callback': function() { window.__postTurnstile({ type: 'expired' }); },
            'timeout-callback': function() { window.__postTurnstile({ type: 'expired' }); },
            'error-callback': function(code) { window.__postTurnstile({ type: 'error', code: code || 'CHALLENGE_ERROR' }); }
          });
          setTimeout(function() {
            var h = document.body ? document.body.scrollHeight : 72;
            if (h > 40) window.__postTurnstile({ type: 'height', height: h });
          }, 250);
        } catch (e) {
          window.__postTurnstile({ type: 'error', code: 'RENDER_FAILED' });
        }
      };
      if (window.turnstile) window.__initTurnstile();
    })();
  </script>
</body>
</html>`;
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
 * Native Cloudflare Turnstile widget.
 *
 * Security posture: the widget lives in an inline HTML document with a strict
 * CSP, navigation is limited to Cloudflare's challenge host and the app origin,
 * file access and mixed content are disabled, and the only bridge is a
 * validated `postMessage` schema (never an arbitrary JS call from the page).
 */
export function TurnstileWidget({
  siteKey,
  onToken,
  onExpire,
  onError,
  resetKey = 0,
  action,
  error,
  baseUrl = DEFAULT_TURNSTILE_BASE_URL,
  testID = 'turnstile-widget',
}: TurnstileWidgetProps) {
  const resolvedKey = resolveTurnstileSiteKey(siteKey);
  const { resolvedMode, colors } = useTheme();
  const isDark = resolvedMode === 'dark';
  const language = useLanguage();

  const [height, setHeight] = useState(72);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadErrorState, setLoadErrorState] = useState<{
    readonly attempt: string;
    readonly message: string;
  } | null>(null);

  /**
   * Identity of the current challenge attempt. A new attempt key remounts the
   * WebView, which both resets the widget and guarantees the previous widget
   * instance is destroyed before a new one is created.
   */
  const attempt = `${resetKey}:${reloadNonce}`;
  const loadError = loadErrorState?.attempt === attempt ? loadErrorState.message : null;

  const html = useMemo(
    () =>
      resolvedKey
        ? buildTurnstileHtml({
            siteKey: resolvedKey,
            theme: isDark ? 'dark' : 'light',
            language: language === 'en' ? 'en' : 'tr',
            action,
          })
        : '',
    [resolvedKey, isDark, language, action],
  );

  const originWhitelist = useMemo(() => {
    const base = baseUrl.trim();
    return base ? [...TURNSTILE_ORIGIN_WHITELIST, base] : [...TURNSTILE_ORIGIN_WHITELIST];
  }, [baseUrl]);

  /**
   * The WebView module is resolved on demand: the widget only needs it when a
   * site key is configured, and a missing native module degrades to an honest
   * error instead of crashing the screen.
   */
  const loadedWebView = useMemo<LoadedWebView | null>(
    () => (resolvedKey ? loadWebViewComponent() : null),
    [resolvedKey],
  );
  const WebViewComponent = loadedWebView?.component ?? null;

  // Keep the latest callbacks reachable from the WebView message handler
  // without re-creating the handler on every parent render.
  const onTokenRef = useLatest(onToken);
  const onExpireRef = useLatest(onExpire);
  const onErrorRef = useLatest(onError);

  useEffect(() => {
    if (!resolvedKey) return;
    if (!loadedWebView?.failed) return;
    onErrorRef.current?.('WEBVIEW_MODULE_FAILED');
  }, [resolvedKey, loadedWebView, onErrorRef]);

  if (!resolvedKey) return null;

  const handleMessage = (event: WebViewMessageEvent) => {
    const message = parseTurnstileWebViewMessage(event.nativeEvent.data);
    if (!message) return;
    if (message.type === 'token') {
      setLoadErrorState(null);
      onTokenRef.current(message.token);
      return;
    }
    if (message.type === 'expired') {
      onTokenRef.current(null);
      onExpireRef.current?.();
      return;
    }
    if (message.type === 'error') {
      onTokenRef.current(null);
      setLoadErrorState({ attempt, message: TURNSTILE_MESSAGES.challengeFailed });
      onErrorRef.current?.(message.code);
      return;
    }
    if (message.type === 'height') {
      setHeight(message.height);
    }
  };

  const moduleError = loadedWebView?.failed ? TURNSTILE_MESSAGES.loadFailed : null;
  const displayError = loadError ?? moduleError ?? error ?? null;

  return (
    <View
      testID={testID}
      accessibilityLabel={TURNSTILE_MESSAGES.label}
      style={[styles.container, { borderColor: displayError ? colors.danger : colors.border.subtle }]}
    >
      <View style={[styles.webViewWrap, { height }]}>
        {WebViewComponent ? (
          <WebViewComponent
            key={`${attempt}-${isDark ? 'dark' : 'light'}-${language}`}
            source={{ html, baseUrl }}
            originWhitelist={originWhitelist}
            javaScriptEnabled
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            mixedContentMode="never"
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            scrollEnabled={false}
            nestedScrollEnabled={false}
            onMessage={handleMessage}
            onShouldStartLoadWithRequest={(request: { readonly url: string }) =>
              isAllowedTurnstileNavigationUrl(request.url, baseUrl)
            }
            onError={() => {
              onTokenRef.current(null);
              setLoadErrorState({ attempt, message: TURNSTILE_MESSAGES.loadFailed });
              onErrorRef.current?.('WEBVIEW_ERROR');
            }}
            style={styles.webView}
          />
        ) : (
          <View style={styles.loadingSlot}>
            <Text variant="caption" tone="secondary" testID={`${testID}-loading`}>
              Güvenlik doğrulaması yükleniyor…
            </Text>
          </View>
        )}
      </View>
      {displayError ? (
        <View style={styles.errorRow}>
          <Text variant="caption" tone="danger" style={styles.errorText} testID={`${testID}-error`}>
            {displayError}
          </Text>
          {loadError || moduleError ? (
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
    padding: SPACING.xs,
    gap: SPACING.xs,
  },
  webViewWrap: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: RADIUS.sm,
  },
  webView: {
    backgroundColor: 'transparent',
  },
  loadingSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.xs,
  },
  errorText: {
    flex: 1,
  },
});
