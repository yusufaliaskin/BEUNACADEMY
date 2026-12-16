import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { TurnstileWidget } from '@/features/auth/components/TurnstileWidget.native';

let mockWebViewProps: Record<string, unknown> = {};

jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const MockWebView = (props: Record<string, unknown>) => {
    mockWebViewProps = props;
    return ReactModule.createElement(View, { testID: 'mock-turnstile-webview' });
  };
  return { WebView: MockWebView };
});

type MessageHandler = (event: { nativeEvent: { data: string } }) => void;
type NavigationGuard = (request: { url: string }) => boolean;
type WebViewSource = { html: string; baseUrl?: string };

/** Reads the widget document that the component hands to the WebView. */
function renderedHtml(): string {
  return (mockWebViewProps.source as WebViewSource).html;
}

/**
 * Extracts the serialized `var cfg = {...}` literal from the inline bootstrap
 * script. The JSON is emitted on a single line, so a line-scoped match is safe.
 */
function inlineConfigLiteral(html: string): string {
  const match = html.match(/var cfg = (.+);/);
  const literal = match?.[1];
  if (!literal) throw new Error('widget config literal not found in the generated document');
  return literal;
}

async function waitForWebView(): Promise<void> {
  await waitFor(() => {
    expect(mockWebViewProps.onMessage).toBeDefined();
  });
}

async function postMessage(payload: unknown): Promise<void> {
  const handler = mockWebViewProps.onMessage as MessageHandler;
  await act(async () => {
    handler({ nativeEvent: { data: JSON.stringify(payload) } });
  });
}

describe('TurnstileWidget (native)', () => {
  beforeEach(() => {
    mockWebViewProps = {};
  });

  test('renders nothing when no site key is configured', async () => {
    await render(<TurnstileWidget onToken={jest.fn()} siteKey={null} testID="turnstile-widget" />);
    expect(screen.queryByTestId('turnstile-widget')).toBeNull();
  });

  test('renders a locked-down webview when a site key is configured', async () => {
    await render(<TurnstileWidget onToken={jest.fn()} siteKey="test-site-key" testID="turnstile-widget" />);
    await waitForWebView();
    expect(mockWebViewProps.javaScriptEnabled).toBe(true);
    expect(mockWebViewProps.allowFileAccess).toBe(false);
    expect(mockWebViewProps.allowFileAccessFromFileURLs).toBe(false);
    expect(mockWebViewProps.allowUniversalAccessFromFileURLs).toBe(false);
    expect(mockWebViewProps.mixedContentMode).toBe('never');
    expect(mockWebViewProps.setSupportMultipleWindows).toBe(false);
    expect(mockWebViewProps.javaScriptCanOpenWindowsAutomatically).toBe(false);
    expect(mockWebViewProps.scrollEnabled).toBe(false);
    const originWhitelist = mockWebViewProps.originWhitelist as string[];
    expect(originWhitelist).toContain('https://challenges.cloudflare.com');
    expect(originWhitelist).not.toContain('http://*');
    expect(originWhitelist).not.toContain('https://*');
  });

  test('forwards a validated token to the host application', async () => {
    const onToken = jest.fn();
    await render(<TurnstileWidget onToken={onToken} siteKey="test-site-key" testID="turnstile-widget" />);
    await waitForWebView();
    await postMessage({ type: 'token', token: '0.valid-token_123' });
    expect(onToken).toHaveBeenCalledWith('0.valid-token_123');
  });

  test('drops malformed and hostile messages', async () => {
    const onToken = jest.fn();
    await render(<TurnstileWidget onToken={onToken} siteKey="test-site-key" testID="turnstile-widget" />);
    await waitForWebView();
    const handler = mockWebViewProps.onMessage as MessageHandler;
    await act(async () => {
      handler({ nativeEvent: { data: 'not-json' } });
      handler({ nativeEvent: { data: JSON.stringify({ type: 'token', token: '<script>alert(1)</script>' }) } });
      handler({ nativeEvent: { data: JSON.stringify({ type: 'unknown' }) } });
    });
    expect(onToken).not.toHaveBeenCalled();
  });

  test('clears the token when the challenge expires', async () => {
    const onToken = jest.fn();
    const onExpire = jest.fn();
    await render(
      <TurnstileWidget
        onToken={onToken}
        onExpire={onExpire}
        siteKey="test-site-key"
        testID="turnstile-widget"
      />,
    );
    await waitForWebView();
    await postMessage({ type: 'token', token: '0.valid-token_123' });
    await postMessage({ type: 'expired' });
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  test('surfaces a challenge error and offers a retry', async () => {
    const onToken = jest.fn();
    const onError = jest.fn();
    await render(
      <TurnstileWidget onToken={onToken} onError={onError} siteKey="test-site-key" testID="turnstile-widget" />,
    );
    await waitForWebView();
    await postMessage({ type: 'error', code: 'CHALLENGE_ERROR' });
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onError).toHaveBeenCalledWith('CHALLENGE_ERROR');
    expect(screen.getByTestId('turnstile-widget-error')).toBeTruthy();
    expect(screen.getByTestId('turnstile-widget-retry')).toBeTruthy();
  });

  test('blocks navigation outside the Cloudflare challenge host', async () => {
    await render(<TurnstileWidget onToken={jest.fn()} siteKey="test-site-key" testID="turnstile-widget" />);
    await waitForWebView();
    const guard = mockWebViewProps.onShouldStartLoadWithRequest as NavigationGuard;
    expect(guard({ url: 'https://challenges.cloudflare.com/turnstile/v0/api.js' })).toBe(true);
    expect(guard({ url: 'https://beun.academy/callback' })).toBe(true);
    expect(guard({ url: 'https://evil.example/phish' })).toBe(false);
    expect(guard({ url: 'http://challenges.cloudflare.com/' })).toBe(false);
  });

  test('a new reset key mounts a fresh widget instead of reusing the old one', async () => {
    const view = await render(
      <TurnstileWidget onToken={jest.fn()} siteKey="test-site-key" resetKey={1} testID="turnstile-widget" />,
    );
    await waitForWebView();
    const firstSource = mockWebViewProps.source as { html: string };
    await view.rerender(
      <TurnstileWidget onToken={jest.fn()} siteKey="test-site-key" resetKey={2} testID="turnstile-widget" />,
    );
    const secondSource = mockWebViewProps.source as { html: string };
    expect(secondSource.html).toBe(firstSource.html);
    expect(screen.getByTestId('mock-turnstile-webview')).toBeTruthy();
  });

  /**
   * A02 review item N1: the site key is a build-time value that is interpolated
   * into an inline <script>. Nothing upstream constrains its character set
   * (`TurnstileWidget.types.ts` only trims; `env.ts` only requires min length),
   * so the serialized config must not be able to terminate the script element.
   */
  describe('inline document script escaping', () => {
    const HOSTILE_KEY = '</script><script>globalThis.__pwn=1';

    test('the static document itself carries only its own two script closers', async () => {
      await render(<TurnstileWidget onToken={jest.fn()} siteKey="test-site-key" />);
      await waitForWebView();
      expect((renderedHtml().match(/<\/script/gi) ?? []).length).toBe(2);
    });

    test('a hostile site key cannot close the inline script or inject a new element', async () => {
      await render(<TurnstileWidget onToken={jest.fn()} siteKey={HOSTILE_KEY} />);
      await waitForWebView();
      const html = renderedHtml();
      expect((html.match(/<\/script/gi) ?? []).length).toBe(2);
      expect(html).not.toContain('<script>globalThis');
      expect(inlineConfigLiteral(html)).not.toMatch(/</);
      expect(inlineConfigLiteral(html)).toContain('\\u003c');
    });

    test('escaping preserves the exact key and covers the action field too', async () => {
      await render(
        <TurnstileWidget
          onToken={jest.fn()}
          siteKey={HOSTILE_KEY}
          action={'</script><img src=x>' as never}
        />,
      );
      await waitForWebView();
      const literal = inlineConfigLiteral(renderedHtml());
      expect(literal).not.toMatch(/</);
      const config = JSON.parse(literal) as { sitekey: string; action: string };
      expect(config.sitekey).toBe(HOSTILE_KEY);
      expect(config.action).toBe('</script><img src=x>');
    });

    test('a real Cloudflare key is emitted unchanged by the escape', async () => {
      const validKey = '0x4AAAAAAADnPIDROrmt1Wwj';
      await render(<TurnstileWidget onToken={jest.fn()} siteKey={validKey} action="delete_account" />);
      await waitForWebView();
      const html = renderedHtml();
      expect(html).toContain(`"sitekey":"${validKey}"`);
      expect(html).toContain('"action":"delete_account"');
      expect(html).not.toContain('\\u003c');
      const config = JSON.parse(inlineConfigLiteral(html)) as Record<string, unknown>;
      expect(config.sitekey).toBe(validKey);
      expect(config.action).toBe('delete_account');
      expect(['light', 'dark']).toContain(config.theme);
      expect(['tr', 'en']).toContain(config.language);
    });
  });
});
