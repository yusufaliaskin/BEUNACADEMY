import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  DeleteAccountDialog,
  DELETE_CONFIRMATION_PHRASE,
} from '@/features/settings/ui/DeleteAccountDialog';

jest.mock('@/config/env', () => {
  const actual = jest.requireActual('@/config/env');
  return { ...actual, env: { ...actual.env, turnstileSiteKey: 'test-site-key' } };
});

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

async function solveChallenge(token = 'delete-captcha-token'): Promise<void> {
  const handler = mockWebViewProps.onMessage as (event: { nativeEvent: { data: string } }) => void;
  await act(async () => {
    handler({ nativeEvent: { data: JSON.stringify({ type: 'token', token }) } });
  });
}

async function postMessage(payload: Record<string, unknown>): Promise<void> {
  const handler = mockWebViewProps.onMessage as (event: { nativeEvent: { data: string } }) => void;
  await act(async () => {
    handler({ nativeEvent: { data: JSON.stringify(payload) } });
  });
}

describe('DeleteAccountDialog with an enabled CAPTCHA', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebViewProps = {};
  });

  test('renders the challenge and blocks the confirm until it is solved', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('delete-account-turnstile')).toBeTruthy();
    expect(screen.getByTestId('delete-account-captcha-hint')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );

    const confirmButton = screen.getByRole('button', { name: 'Silme Talebi Gönder' });
    expect(confirmButton.props.accessibilityState?.disabled).toBe(true);

    await solveChallenge();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
      ).toBe(false);
    });
    expect(screen.queryByTestId('delete-account-captcha-hint')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));
    expect(onConfirm).toHaveBeenCalledWith({
      reauthTokenOrPassword: '',
      confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
      captchaToken: 'delete-captcha-token',
    });
  });

  test('a failed request drops the consumed token and requires a new challenge', async () => {
    const onConfirm = jest.fn();
    const view = await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await solveChallenge();
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    // The host screen reports the failure; the challenge must be solved again.
    await view.rerender(
      <ThemeProvider>
        <DeleteAccountDialog
          visible
          passwordRequired={false}
          errorMessage="Hesap silme talebi gönderilemedi."
          onConfirm={onConfirm}
          onCancel={jest.fn()}
        />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
      ).toBe(true);
    });
    expect(screen.getByText('Hesap silme talebi gönderilemedi.')).toBeTruthy();
  });

  test('an expired challenge clears the token and a press submits nothing', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await solveChallenge('consumed-delete-token');
    await postMessage({ type: 'expired' });

    expect(
      screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
    ).toBe(true);
    expect(screen.getByTestId('delete-account-turnstile-error').props.children).toBe(
      'Güvenlik doğrulamasını tamamlayın.',
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('a fresh challenge after expiry replaces the token in the submitted payload', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await solveChallenge('stale-delete-token');
    await postMessage({ type: 'expired' });
    await solveChallenge('fresh-delete-token');

    expect(
      screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
    ).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0]?.[0]).toMatchObject({ captchaToken: 'fresh-delete-token' });
  });

  test('a challenge error fails closed and keeps the submission blocked', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await solveChallenge('delete-captcha-token');
    await postMessage({ type: 'error', code: 'invalid-input-response' });

    expect(
      screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
    ).toBe(true);
    expect(screen.getByTestId('delete-account-turnstile-error').props.children).toBe(
      'Güvenlik doğrulaması tamamlanamadı. Lütfen tekrar deneyin.',
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('an expired challenge fails closed and clears the token', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await solveChallenge();

    const handler = mockWebViewProps.onMessage as (event: { nativeEvent: { data: string } }) => void;
    await act(async () => {
      handler({ nativeEvent: { data: JSON.stringify({ type: 'expired' }) } });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
      ).toBe(true);
    });
  });
});
