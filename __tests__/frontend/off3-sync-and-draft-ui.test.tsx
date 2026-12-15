import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { SyncStatusBanner, type SyncDisplayState } from '@/features/offline/ui/SyncStatusBanner';
import { DraftPersistenceBanner } from '@/features/offline/ui/DraftPersistenceBanner';

function wrap(ui: React.ReactElement) {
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

describe('OFF3 SyncStatusBanner', () => {
  const nonAlertStates: SyncDisplayState[] = ['local_saved', 'queued', 'syncing', 'confirmed'];
  const alertStates: SyncDisplayState[] = ['conflict', 'failed', 'unknown_outcome'];

  it.each(nonAlertStates)('renders %s without alert role and never falsely claims server confirmation when local/pending', async (state) => {
    await wrap(<SyncStatusBanner state={state} testID="sync-banner" />);
    const banner = screen.getByTestId('sync-banner');
    expect(banner.props.accessibilityRole).not.toBe('alert');
    if (state !== 'confirmed') {
      expect(screen.queryByText(/Sunucuya kaydedildi/i)).toBeNull();
    } else {
      expect(screen.getByText(/Sunucuya kaydedildi/i)).toBeTruthy();
    }
  });

  it.each(alertStates)('renders %s with accessibilityRole="alert"', async (state) => {
    await wrap(<SyncStatusBanner state={state} testID="sync-banner" />);
    const banner = screen.getByTestId('sync-banner');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(screen.queryByText(/Sunucuya kaydedildi/i)).toBeNull();
  });

  it('invokes onRetry for failed/unknown_outcome and onResolveConflict for conflict', async () => {
    const onRetry = jest.fn();
    const onResolveConflict = jest.fn();

    await wrap(<SyncStatusBanner state="failed" onRetry={onRetry} testID="sync-failed" />);
    await fireEvent.press(screen.getByTestId('sync-failed-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);

    await wrap(<SyncStatusBanner state="conflict" onResolveConflict={onResolveConflict} testID="sync-conflict" />);
    await fireEvent.press(screen.getByTestId('sync-conflict-resolve'));
    expect(onResolveConflict).toHaveBeenCalledTimes(1);
  });
});

describe('OFF3 DraftPersistenceBanner', () => {
  it('renders recovered state with Taslağı Geri Yükle and Vazgeç actions', async () => {
    const onRestore = jest.fn();
    const onDismiss = jest.fn();

    await wrap(
      <DraftPersistenceBanner
        state="recovered"
        updatedAtLabel="12:30"
        onRestore={onRestore}
        onDismiss={onDismiss}
        testID="draft-banner"
      />,
    );

    expect(screen.getByTestId('draft-banner')).toBeTruthy();
    await fireEvent.press(screen.getByText('Taslağı Geri Yükle'));
    await fireEvent.press(screen.getByText('Vazgeç'));
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders write_failed state with alert role and Tekrar Kaydet action without claiming saved', async () => {
    const onRetrySave = jest.fn();

    await wrap(
      <DraftPersistenceBanner
        state="write_failed"
        onRetrySave={onRetrySave}
        testID="draft-write-failed"
      />,
    );

    const banner = screen.getByTestId('draft-write-failed');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(screen.getByText(/kaydedilemedi/i)).toBeTruthy();
    await fireEvent.press(screen.getByText('Tekrar Kaydet'));
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it('renders quarantined state with alert role explaining safe quarantine', async () => {
    await wrap(<DraftPersistenceBanner state="quarantined" testID="draft-quarantined" />);
    const banner = screen.getByTestId('draft-quarantined');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(screen.getByText(/karantinaya alındı/i)).toBeTruthy();
  });
});
