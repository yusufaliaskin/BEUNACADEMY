import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { PrivacyScreen } from '@/features/privacy/ui/PrivacyScreen';

const mockExportAccountData = jest.fn();
const mockCreatePrivacyRequest = jest.fn();
const mockListPrivacyRequests = jest.fn();
const mockGetPrivacyPreferences = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    session: { user: { id: 'user-1', email: 'test@beun.edu.tr', providers: ['email'] } },
  }),
}));

jest.mock('@/features/privacy/data/privacyRepository', () => ({
  exportAccountData: (...args: unknown[]) => mockExportAccountData(...args),
  createPrivacyRequest: (...args: unknown[]) => mockCreatePrivacyRequest(...args),
  listPrivacyRequests: (...args: unknown[]) => mockListPrivacyRequests(...args),
  getPrivacyPreferences: (...args: unknown[]) => mockGetPrivacyPreferences(...args),
  updatePrivacyPreferences: jest.fn(),
}));

describe('PrivacyScreen (A02-NEW-04)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPrivacyPreferences.mockResolvedValue({ analyticsOptIn: false, marketingOptIn: false });
    mockListPrivacyRequests.mockResolvedValue([]);
  });

  it('shows accessible error and never claims export complete when exportAccountData fails with privacy.exportIncomplete', async () => {
    const msg = 'Verileriniz eksiksiz okunamadı; dışa aktarma oluşturulmadı. Lütfen tekrar deneyin.';
    mockExportAccountData.mockRejectedValueOnce(
      new AppError({ code: 'UNKNOWN', messageKey: 'privacy.exportIncomplete', safeMessage: msg, retryable: true }),
    );

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <PrivacyScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => expect(screen.getByText('Verilerimi Dışa Aktar')).toBeTruthy());
    await fireEvent.press(screen.getByText('Verilerimi Dışa Aktar'));

    await waitFor(() => expect(screen.getByText(msg)).toBeTruthy());
    expect(screen.getByText(msg).props.accessibilityRole).toBe('alert');
    expect(screen.queryByText(/Verileriniz oluşturuldu/)).toBeNull();
    expect(mockCreatePrivacyRequest).not.toHaveBeenCalled();
  });
});
