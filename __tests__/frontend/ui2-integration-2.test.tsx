import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { StudioCoverField } from '@/features/studio/ui/StudioCoverField';
import { DeleteAccountDialog } from '@/features/settings/ui/DeleteAccountDialog';

const mockUploadCourseCover = jest.fn();
const mockCleanupAbandonedCourseCover = jest.fn();

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///cover.jpg', mimeType: 'image/jpeg', fileSize: 1024 }],
  }),
}));

jest.mock('@/features/studio/data/courseCoverService', () => ({
  uploadCourseCover: (...args: unknown[]) => mockUploadCourseCover(...args),
  cleanupAbandonedCourseCover: (...args: unknown[]) => mockCleanupAbandonedCourseCover(...args),
}));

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

describe('UI2-INTEGRATION-2 StudioCoverField & DeleteAccountDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes AbortSignal to uploadCourseCover and cancels in-flight upload on cancel press', async () => {
    let capturedSignal: AbortSignal | undefined;
    let rejectUpload!: (e: unknown) => void;
    mockUploadCourseCover.mockImplementationOnce((input: { signal?: AbortSignal }) => {
      capturedSignal = input.signal;
      return new Promise((_, reject) => {
        rejectUpload = reject;
      });
    });

    await wrap(<StudioCoverField courseId="c-1" coverKey={null} onUploaded={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('studio-course-cover-pick'));

    await waitFor(() => expect(screen.getByTestId('studio-course-cover-cancel')).toBeTruthy());
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    await fireEvent.press(screen.getByTestId('studio-course-cover-cancel'));
    expect(capturedSignal?.aborted).toBe(true);

    rejectUpload(new AppError({ code: 'VALIDATION', messageKey: 'studio.coverUploadCancelled', safeMessage: 'Kapak yükleme işlemi iptal edildi.' }));
    await waitFor(() => expect(screen.getByText('Kapak yükleme işlemi iptal edildi.')).toBeTruthy());
  });

  it('cleans up previous unsaved pending cover when a replacement cover is uploaded', async () => {
    mockUploadCourseCover
      .mockResolvedValueOnce({ coverKey: 'courses/c-1/covers/first.jpg', publicUrl: 'https://cdn/first.jpg' })
      .mockResolvedValueOnce({ coverKey: 'courses/c-1/covers/second.jpg', publicUrl: 'https://cdn/second.jpg' });
    mockCleanupAbandonedCourseCover.mockResolvedValueOnce({ ok: true, data: undefined });

    await wrap(<StudioCoverField courseId="c-1" coverKey={null} onUploaded={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('studio-course-cover-pick'));
    await waitFor(() => expect(mockUploadCourseCover).toHaveBeenCalledTimes(1));

    await fireEvent.press(screen.getByTestId('studio-course-cover-pick'));
    await waitFor(() => expect(mockCleanupAbandonedCourseCover).toHaveBeenCalledWith('courses/c-1/covers/first.jpg'));
  });

  it('DeleteAccountDialog normalizes Turkish lowercase hesabımı sil to HESABIMI SIL', async () => {
    const onConfirm = jest.fn();
    await wrap(
      <DeleteAccountDialog
        visible
        passwordRequired={false}
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText('Hesap Silme Onay İfadesi'), 'hesabımı sil');
    await fireEvent.press(screen.getByText('Silme Talebi Gönder'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
