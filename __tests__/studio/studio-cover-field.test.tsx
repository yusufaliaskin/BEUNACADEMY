import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { StudioCoverField } from '@/features/studio/ui/StudioCoverField';

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('@/features/studio/data/courseCoverService', () => ({
  cleanupAbandonedCourseCover: jest.fn(),
  uploadCourseCover: jest.fn(),
}));

describe('StudioCoverField', () => {
  const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
  });

  it('falls back to placeholder on image error and recovers when coverKey changes', async () => {
    const view = await render(
      <ThemeProvider>
        <StudioCoverField courseId="c1" coverKey="broken.png" onUploaded={jest.fn()} />
      </ThemeProvider>,
    );

    const img = screen.getByLabelText('Kurs kapak önizlemesi');
    await fireEvent(img, 'error');
    expect(screen.getByText('Henüz kapak seçilmedi')).toBeTruthy();

    await view.rerender(
      <ThemeProvider>
        <StudioCoverField courseId="c1" coverKey="valid.png" onUploaded={jest.fn()} />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('Kurs kapak önizlemesi')).toBeTruthy();
  });
});
