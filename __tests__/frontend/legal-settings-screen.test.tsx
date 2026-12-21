import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { LegalScreen } from '@/features/settings/ui/LegalScreen';
import { listPublishedLegalDocuments } from '@/features/legal/data/legalRepository';

jest.mock('@/features/legal/data/legalRepository', () => ({
  ...jest.requireActual('@/features/legal/data/legalRepository'),
  listPublishedLegalDocuments: jest.fn(),
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const terms = {
  id: 'terms-1',
  documentType: 'terms' as const,
  version: 3,
  title: 'Kullanım Koşulları',
  content: 'Koşullar',
  locale: 'tr-tr',
  effectiveAt: null,
  publishedAt: null,
};
const kvkk = {
  id: 'kvkk-1',
  documentType: 'kvkk' as const,
  version: 1,
  title: 'KVKK Aydınlatma Metni',
  content: 'KVKK',
  locale: 'tr-tr',
  effectiveAt: null,
  publishedAt: null,
};

async function renderLegal() {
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
        <QueryClientProvider client={queryClient}>
          <LegalScreen />
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  mockPush.mockReset();
  (listPublishedLegalDocuments as jest.Mock).mockReset();
});

describe('Legal settings screen', () => {
  test('shows a loading placeholder instead of a spinner flash while documents load', async () => {
    (listPublishedLegalDocuments as jest.Mock).mockReturnValue(new Promise(() => {}));
    await renderLegal();
    await waitFor(() =>
      expect(screen.getByTestId('legal-screen-loading', { includeHiddenElements: true })).toBeTruthy(),
    );
    expect(screen.queryByLabelText('Yasal belgeler yükleniyor')).toBeNull();
  });

  test('surfaces the failure with a retry action that refetches the documents', async () => {
    (listPublishedLegalDocuments as jest.Mock).mockRejectedValueOnce(new Error('network'));
    await renderLegal();

    await waitFor(() => expect(screen.getByText('Yasal belgeler yüklenemedi.')).toBeTruthy());
    expect(screen.getByTestId('legal-screen-retry')).toBeTruthy();

    (listPublishedLegalDocuments as jest.Mock).mockResolvedValueOnce([terms]);
    await fireEvent.press(screen.getByTestId('legal-screen-retry'));

    await waitFor(() => expect(screen.getByText('Kullanım Koşulları')).toBeTruthy());
    expect(listPublishedLegalDocuments).toHaveBeenCalledTimes(2);
  });

  test('explains the empty state when no institutional document is published', async () => {
    (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([]);
    await renderLegal();
    await waitFor(() =>
      expect(
        screen.getByText(
          'Yayımlanmış kurumsal metin bulunmuyor. Belgeler üniversite onayıyla yayımlandığında burada listelenir.',
        ),
      ).toBeTruthy(),
    );
  });

  test('lists every published document as a distinctly labelled row that opens the document', async () => {
    (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([terms, kvkk]);
    await renderLegal();

    const termsRow = await screen.findByRole('button', {
      name: 'Kullanım Koşulları (v3) belgesini görüntüle',
    });
    const kvkkRow = screen.getByRole('button', {
      name: 'KVKK Aydınlatma Metni (v1) belgesini görüntüle',
    });

    await fireEvent.press(kvkkRow);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/settings/legal-document/[id]',
      params: { id: 'kvkk-1' },
    });

    await fireEvent.press(termsRow);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/settings/legal-document/[id]',
      params: { id: 'terms-1' },
    });
  });

  test('links to the user consents screen', async () => {
    (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([terms]);
    await renderLegal();
    await fireEvent.press(await screen.findByRole('button', { name: 'Onaylarımı Görüntüle' }));
    expect(mockPush).toHaveBeenCalledWith('/settings/consents');
  });
});
