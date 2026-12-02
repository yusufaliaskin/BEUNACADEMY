import React from 'react';
import { AccessibilityInfo, Text, Pressable } from 'react-native';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';
import { AuthGateProvider, useAuthGate } from '@/providers/AuthGateContext';
import { t, TR_STRINGS } from '@/localization';

function ThemeProbe() {
  const { resolvedMode, colors, highContrast, reduceMotion, setThemePreference, setHighContrast, setReduceMotion } =
    useTheme();
  return (
    <>
      <Text testID="mode">{resolvedMode}</Text>
      <Text testID="canvas">{colors.canvas}</Text>
      <Text testID="hc">{String(highContrast)}</Text>
      <Text testID="rm">{String(reduceMotion)}</Text>
      <Pressable testID="to-dark" onPress={() => setThemePreference('dark')}>
        <Text>Dark</Text>
      </Pressable>
      <Pressable testID="to-hc" onPress={() => setHighContrast(true)}>
        <Text>HC</Text>
      </Pressable>
      <Pressable testID="to-reduced-motion" onPress={() => setReduceMotion(true)}>
        <Text>Reduce motion</Text>
      </Pressable>
    </>
  );
}

function AuthProbe() {
  const { status, isAuthenticated, setSessionState, signOutLocal } = useAuthGate();
  return (
    <>
      <Text testID="auth-status">{status}</Text>
      <Text testID="auth-flag">{String(isAuthenticated)}</Text>
      <Pressable
        testID="auth-login"
        onPress={() =>
          setSessionState({
            status: 'authenticated',
            session: {
              user: { id: 'u1', email: 'ogrenci@beun.edu.tr', emailConfirmedAt: null },
              expiresAtUnixSeconds: 9999999999,
              isOfflineCached: false,
            },
          })
        }
      >
        <Text>Login</Text>
      </Pressable>
      <Pressable testID="auth-logout" onPress={signOutLocal}>
        <Text>Logout</Text>
      </Pressable>
    </>
  );
}

describe('F1 Localization & Providers', () => {
  it('preserves the user motion preference when the system preference changes', async () => {
    let onMotionChange: ((enabled: boolean) => void) | undefined;
    const listener = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((event, callback) => {
      if (event === 'reduceMotionChanged') onMotionChange = callback as (enabled: boolean) => void;
      return { remove: jest.fn() };
    });
    try {
      await render(<ThemeProvider><ThemeProbe /></ThemeProvider>);
      await act(() => onMotionChange?.(true));
      expect(screen.getByTestId('rm').props.children).toBe('true');
      await act(() => onMotionChange?.(false));
      expect(screen.getByTestId('rm').props.children).toBe('false');
      await fireEvent.press(screen.getByTestId('to-reduced-motion'));
      await act(() => onMotionChange?.(false));
      expect(screen.getByTestId('rm').props.children).toBe('true');
    } finally {
      listener.mockRestore();
    }
  });
  it('provides required Turkish UI copy constants', () => {
    expect(TR_STRINGS.common.continue).toBe('Devam et');
    expect(TR_STRINGS.common.retry).toBe('Tekrar dene');
    expect(TR_STRINGS.common.saved).toBe('Kaydedildi');
    expect(TR_STRINGS.common.storedOnDevice).toBe('Cihazda saklandı');
    expect(TR_STRINGS.common.syncPending).toBe('Senkronizasyon bekliyor');
    expect(t('common.continue')).toBe('Devam et');
  });

  it('switches ThemeProvider between light, dark, and highContrast modes', async () => {
    await render(
      <ThemeProvider initialPreference="light">
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('mode').props.children).toBe('light');
    expect(screen.getByTestId('canvas').props.children).toBe('#FFFFFF');

    await fireEvent.press(screen.getByTestId('to-dark'));
    expect(screen.getByTestId('mode').props.children).toBe('dark');
    expect(screen.getByTestId('canvas').props.children).toBe('#0B0F17');

    await fireEvent.press(screen.getByTestId('to-hc'));
    expect(screen.getByTestId('hc').props.children).toBe('true');
    expect(screen.getByTestId('canvas').props.children).toBe('#000000');
  });

  it('resolves AuthGateProvider loading -> unauthenticated -> authenticated cleanly', async () => {
    let resolveDeferred!: (value: null) => void;
    const resolveSession = jest.fn(
      () =>
        new Promise<null>((resolve) => {
          resolveDeferred = resolve;
        }),
    );

    await render(
      <AuthGateProvider resolveSession={resolveSession}>
        <AuthProbe />
      </AuthGateProvider>,
    );

    expect(screen.getByTestId('auth-status').props.children).toBe('loading');

    resolveDeferred(null);

    await waitFor(() => {
      expect(screen.getByTestId('auth-status').props.children).toBe('unauthenticated');
    });
    expect(screen.getByTestId('auth-flag').props.children).toBe('false');

    await fireEvent.press(screen.getByTestId('auth-login'));
    expect(screen.getByTestId('auth-status').props.children).toBe('authenticated');
    expect(screen.getByTestId('auth-flag').props.children).toBe('true');

    await fireEvent.press(screen.getByTestId('auth-logout'));
    expect(screen.getByTestId('auth-status').props.children).toBe('unauthenticated');
  });
});
