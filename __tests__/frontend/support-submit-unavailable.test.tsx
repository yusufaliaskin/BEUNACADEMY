import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { SupportScreen } from '@/features/support/ui/SupportScreen';

const mockListMySupportRequests = jest.fn();
const mockCreateSupportRequest = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    session: { user: { id: 'user-1', email: 'test@beun.edu.tr', providers: ['email'] } },
  }),
}));

jest.mock('@/features/support/data/supportRepository', () => ({
  listMySupportRequests: (...args: unknown[]) => mockListMySupportRequests(...args),
  createSupportRequest: (...args: unknown[]) => mockCreateSupportRequest(...args),
}));

describe('SupportScreen (A02-NEW-06)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListMySupportRequests.mockResolvedValue([]);
  });

  it('preserves input and shows accessible alert when createSupportRequest fails with support.submitUnavailable', async () => {
    const msg = 'Destek talebi servisi henüz etkin değil. Lütfen daha sonra tekrar deneyin.';
    mockCreateSupportRequest.mockRejectedValueOnce(
      new AppError({ code: 'PENDING', messageKey: 'support.submitUnavailable', safeMessage: msg, retryable: true }),
    );

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <SupportScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await fireEvent.changeText(screen.getByLabelText('Konu'), 'Ders açılmıyor');
    await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Video oynatıcı yüklenirken hata veriyor.');
    await fireEvent.press(screen.getByText('Talebi Gönder'));

    await waitFor(() => expect(screen.getByText(msg)).toBeTruthy());
    expect(screen.getByText(msg).props.accessibilityRole).toBe('alert');
    expect(screen.getByLabelText('Konu').props.value).toBe('Ders açılmıyor');
    expect(screen.getByLabelText('Açıklama').props.value).toBe('Video oynatıcı yüklenirken hata veriyor.');
  });
});
