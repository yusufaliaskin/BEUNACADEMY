import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { DeleteAccountInput } from '@/contracts/models';
import { env, isTurnstileCaptchaExpected, isTurnstileConfigured } from '@/config/env';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  DeleteAccountDialog,
  DELETE_CONFIRMATION_PHRASE,
} from '@/features/settings/ui/DeleteAccountDialog';

jest.mock('@/config/env', () => {
  const actual = jest.requireActual('@/config/env');
  return {
    ...actual,
    env: { ...actual.env, turnstileSiteKey: undefined, EXPO_PUBLIC_TURNSTILE_SITE_KEY: undefined },
  };
});

// The mocked snapshot object, typed for the malformed-key scenario below.
const snapshotEnv = env as unknown as Record<string, unknown>;

jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const MockWebView = (props: Record<string, unknown>) =>
    ReactModule.createElement(View, { ...props, testID: 'mock-turnstile-webview' });
  return { WebView: MockWebView };
});

describe('DeleteAccountDialog with the CAPTCHA disabled', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
  });

  test('renders no challenge and submits the V23 payload without a captcha token', async () => {
    const onConfirm = jest.fn();
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={onConfirm} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    expect(screen.queryByTestId('delete-account-turnstile')).toBeNull();
    expect(screen.queryByTestId('delete-account-captcha-hint')).toBeNull();
    expect(screen.queryByTestId('mock-turnstile-webview')).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText('Hesap Silme Onay İfadesi'),
      DELETE_CONFIRMATION_PHRASE,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));

    expect(onConfirm).toHaveBeenCalledWith({
      reauthTokenOrPassword: '',
      confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
    });
  });

  test('the submitted payload carries no captchaToken key at all', async () => {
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
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const input = onConfirm.mock.calls[0]?.[0] as Record<string, unknown>;
    expect('captchaToken' in input).toBe(false);
    expect(Object.keys(input).sort()).toEqual(['confirmationPhrase', 'reauthTokenOrPassword']);
  });

  test('the confirm button stays usable without a challenge', async () => {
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

    expect(
      screen.getByRole('button', { name: 'Silme Talebi Gönder' }).props.accessibilityState?.disabled,
    ).toBe(false);
  });
});

// P2-1: a malformed built-in site key must look like "no widget", never like
// "no CAPTCHA intended". The dialog is UI-only, so the proof is that its emitted
// payload stays inside the repository's fail-closed branch.
describe('DeleteAccountDialog when the built site key was refused as malformed', () => {
  const MALFORMED = '</script><script>alert(1)</script>';

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = MALFORMED;
    snapshotEnv.turnstileSiteKey = undefined;
    snapshotEnv.turnstileSiteKeyStatus = 'invalid';
  });

  afterEach(() => {
    delete process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
    snapshotEnv.turnstileSiteKey = undefined;
    snapshotEnv.turnstileSiteKeyStatus = 'unset';
  });

  test('the environment still expects a CAPTCHA although the widget cannot render', () => {
    expect(isTurnstileConfigured(env)).toBe(false);
    expect(isTurnstileCaptchaExpected(env)).toBe(true);
  });

  test('no challenge renders and the malformed key never reaches the document', async () => {
    await render(
      <ThemeProvider>
        <DeleteAccountDialog visible passwordRequired={false} onConfirm={jest.fn()} onCancel={jest.fn()} />
      </ThemeProvider>,
    );

    expect(screen.queryByTestId('delete-account-turnstile')).toBeNull();
    expect(screen.queryByTestId('mock-turnstile-webview')).toBeNull();
    expect(JSON.stringify(screen.toJSON())).not.toContain(MALFORMED);
  });

  test('the emitted payload satisfies the repository fail-closed gate', async () => {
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
    await fireEvent.press(screen.getByRole('button', { name: 'Silme Talebi Gönder' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const input = onConfirm.mock.calls[0]?.[0] as DeleteAccountInput;
    expect('captchaToken' in input).toBe(false);
    // Exactly the condition SupabaseAuthRepository.deleteAccount refuses on.
    expect(!input.captchaToken?.trim() && isTurnstileCaptchaExpected(env)).toBe(true);
  });
});
