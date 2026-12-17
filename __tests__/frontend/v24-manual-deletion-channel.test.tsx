import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { DeleteAccountDialog } from '@/features/settings/ui/DeleteAccountDialog';
import { ManualDeletionRequestBlock } from '@/features/privacy/ui/ManualDeletionRequestBlock';
import { PrivacyScreen } from '@/features/privacy/ui/PrivacyScreen';

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    session: { user: { id: 'user-1', email: 'test@beun.edu.tr', providers: ['email'] } },
  }),
}));

jest.mock('@/features/privacy/data/privacyRepository', () => ({
  exportAccountData: jest.fn(),
  createPrivacyRequest: jest.fn(),
  listPrivacyRequests: jest.fn().mockResolvedValue([]),
  getPrivacyPreferences: jest.fn().mockResolvedValue({ analyticsOptIn: false, marketingOptIn: false }),
  updatePrivacyPreferences: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/config/env', () => {
  const actual = jest.requireActual('@/config/env');
  const mockEnv: Record<string, unknown> = { ...actual.env };
  return {
    ...actual,
    env: mockEnv,
    __setManualDeletionRequestEmail: (value?: string) => {
      if (value === undefined) delete mockEnv.manualDeletionRequestEmail;
      else mockEnv.manualDeletionRequestEmail = value;
    },
  };
});

function setChannel(value?: string): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const envModule = require('@/config/env') as {
    __setManualDeletionRequestEmail: (value?: string) => void;
  };
  envModule.__setManualDeletionRequestEmail(value);
}

async function renderBlock(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }}
    >
      <ThemeProvider initialPreference="light" initialReduceMotion>
        {ui}
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

/**
 * V24 Wave 4 (A01) — the deletion request path can be closed by the 0067 guard and
 * the Edge migration, so the app must keep a manual erasure channel visible.
 * The channel value comes from configuration and may be empty; nothing may be
 * invented and no dead link may be rendered.
 */
describe('Manual account-deletion request channel', () => {
  let openUrl: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    setChannel(undefined);
    openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    openUrl.mockRestore();
  });

  it('marks the channel as a draft awaiting institutional approval when no address is configured', async () => {
    await renderBlock(<ManualDeletionRequestBlock testID="manual-channel" />);

    expect(screen.getByText('Taslak — kurumsal onay bekliyor')).toBeTruthy();
    expect(screen.queryByTestId('manual-channel-action')).toBeNull();
    expect(screen.getByText('Destek kanalı henüz yayınlanmadı. Kurumsal onay sonrası adres burada görünecek.')).toBeTruthy();
  });

  it('shows the configured address and opens it on demand', async () => {
    setChannel('veri-sorumlusu@beun.edu.tr');
    await renderBlock(<ManualDeletionRequestBlock testID="manual-channel" />);

    expect(screen.getByText('veri-sorumlusu@beun.edu.tr')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('manual-channel-action'));
    await waitFor(() => {
      expect(openUrl).toHaveBeenCalledWith('mailto:veri-sorumlusu@beun.edu.tr');
    });
  });

  it('ignores a malformed configured address instead of rendering a broken link', async () => {
    setChannel('not-an-email');
    await renderBlock(<ManualDeletionRequestBlock testID="manual-channel" />);

    expect(screen.queryByTestId('manual-channel-action')).toBeNull();
    expect(screen.getByText('Destek kanalı henüz yayınlanmadı. Kurumsal onay sonrası adres burada görünecek.')).toBeTruthy();
  });

  it('shows the manual channel in the delete dialog when the request fails', async () => {
    await renderBlock(
      <DeleteAccountDialog
        visible
        errorMessage="Hesap silme talebi oluşturulamadı. Lütfen tekrar deneyin."
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByTestId('delete-account-manual-deletion-channel')).toBeTruthy();
    expect(screen.getByText('Taslak — kurumsal onay bekliyor')).toBeTruthy();
  });

  it('does not render the manual channel in the delete dialog while it is idle', async () => {
    await renderBlock(
      <DeleteAccountDialog visible onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(screen.queryByTestId('delete-account-manual-deletion-channel')).toBeNull();
  });

  it('keeps the manual channel visible on the privacy surface', async () => {
    await renderBlock(<PrivacyScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('privacy-manual-deletion-channel')).toBeTruthy();
    });
    expect(screen.getByText('Taslak — kurumsal onay bekliyor')).toBeTruthy();
  });
});
