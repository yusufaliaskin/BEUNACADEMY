import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AuthRepository } from '@/contracts/repositories';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { RegisterScreen } from '@/features/auth/ui/RegisterScreen';
import { LIGHT_COLORS } from '@/design-system/tokens';

jest.mock('@/features/legal/data/legalRepository', () => ({
  ...jest.requireActual('@/features/legal/data/legalRepository'),
  listPublishedLegalDocuments: jest.fn().mockResolvedValue([
    { id: 'terms-1', documentType: 'terms', title: 'Kullanım Koşulları', version: 3, locale: 'tr-TR', content: 'Koşullar' },
    { id: 'privacy-1', documentType: 'privacy', title: 'Gizlilik Politikası', version: 2, locale: 'tr-TR', content: 'Gizlilik' },
    { id: 'kvkk-1', documentType: 'kvkk', title: 'KVKK Aydınlatma Metni', version: 1, locale: 'tr-TR', content: 'KVKK' },
  ]),
}));

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const authRepo = {
  getSession: jest.fn().mockResolvedValue({ ok: true, data: null }),
  onAuthStateChange: jest.fn().mockReturnValue(() => {}),
  signInWithPassword: jest.fn(),
  signUp: jest.fn(),
  requestPasswordReset: jest.fn(),
  updatePassword: jest.fn(),
  signOut: jest.fn(),
} as unknown as AuthRepository;

async function renderRegister() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: 640 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider initialPreference="light">
        <AuthGateProvider initialStatus="unauthenticated" initialSession={null}>
          <QueryClientProvider client={queryClient}>
            <RegisterScreen authRepo={authRepo} accessPolicyMode="open" />
          </QueryClientProvider>
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  mockPush.mockReset();
  mockReplace.mockReset();
});

describe('Register screen legal consent surface', () => {
  test('exposes every published legal document as a typed, reachable link', async () => {
    await renderRegister();

    const termsLink = await screen.findByRole('button', {
      name: 'Kullanım koşulları · Kullanım Koşulları (v3)',
    });
    const privacyLink = screen.getByRole('button', {
      name: 'Gizlilik bildirimi · Gizlilik Politikası (v2)',
    });
    const kvkkLink = screen.getByRole('button', {
      name: 'KVKK aydınlatma metni · KVKK Aydınlatma Metni (v1)',
    });

    await fireEvent.press(kvkkLink);
    expect(mockPush).toHaveBeenCalledWith('/legal/kvkk-1');

    await fireEvent.press(privacyLink);
    expect(mockPush).toHaveBeenCalledWith('/legal/privacy-1');

    await fireEvent.press(termsLink);
    expect(mockPush).toHaveBeenCalledWith('/legal/terms-1');
  });

  test('keeps the terms acknowledgement as an explicit unchecked checkbox', async () => {
    await renderRegister();
    const checkbox = await screen.findByRole('checkbox');
    expect(checkbox.props.accessibilityState).toEqual({ checked: false, disabled: false });
    expect(screen.getByText('Kullanım koşullarını kabul ediyorum')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kayıt Ol' }).props.accessibilityState?.disabled).toBe(true);
  });

  test('draws the themed focus ring on the email field', async () => {
    await renderRegister();
    const input = await screen.findByLabelText('E-posta');
    const wrapperStyle = StyleSheet.flatten(input.parent?.props.style as never) as Record<string, unknown>;
    expect(wrapperStyle.borderColor).not.toBe(LIGHT_COLORS.focus);

    await fireEvent(input, 'focus');
    const focusedStyle = StyleSheet.flatten(input.parent?.props.style as never) as Record<string, unknown>;
    expect(focusedStyle.borderColor).toBe(LIGHT_COLORS.focus);
  });

  test('gives every inline legal link a focusable, keyboard reachable target', async () => {
    await renderRegister();
    const link = await screen.findByRole('button', {
      name: 'KVKK aydınlatma metni · KVKK Aydınlatma Metni (v1)',
    });
    expect(typeof link.props.onFocus).toBe('function');
    expect(typeof link.props.onBlur).toBe('function');
    await waitFor(() => expect(link.props.accessibilityRole).toBe('button'));
  });
});
