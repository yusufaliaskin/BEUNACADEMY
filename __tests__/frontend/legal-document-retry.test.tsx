import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { LegalDocumentScreen } from '@/features/legal/ui/LegalDocumentScreen';

const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: 'doc-1' }),
}));

const mockListPublishedLegalDocuments = jest.fn();

jest.mock('@/features/legal/data/legalRepository', () => ({
  listPublishedLegalDocuments: (...args: unknown[]) => mockListPublishedLegalDocuments(...args),
}));

function renderScreen() {
  return render(
    <ThemeProvider>
      <LegalDocumentScreen />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockBack.mockReset();
  mockReplace.mockReset();
  mockListPublishedLegalDocuments.mockReset();
});

test('error state retry reloads the document instead of navigating away', async () => {
  mockListPublishedLegalDocuments
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce([{ id: 'doc-1', title: 'Kullanım Koşulları', version: 3, content: 'Metin' }]);

  await renderScreen();
  await waitFor(() => expect(screen.getByText('Belge yüklenemedi.')).toBeTruthy());

  await fireEvent.press(screen.getByText('Tekrar dene'));

  await waitFor(() => expect(mockListPublishedLegalDocuments).toHaveBeenCalledTimes(2));
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByText('Metin')).toBeTruthy());
});

test('does not flash a skeleton for a fast load', async () => {
  mockListPublishedLegalDocuments.mockResolvedValue([
    { id: 'doc-1', title: 'Kullanım Koşulları', version: 3, content: 'Metin' },
  ]);

  await renderScreen();
  await waitFor(() => expect(screen.getByText('Metin')).toBeTruthy());
  expect(screen.queryByTestId('legal-loading-skeleton')).toBeNull();
});
