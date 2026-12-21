import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { AuthGateProvider } from '@/providers/AuthGateContext';
import { ConsentsScreen } from '@/features/legal/ui/ConsentsScreen';
import {
  listMyAcceptances,
  listPublishedLegalDocuments,
} from '@/features/legal/data/legalRepository';

jest.mock('@/features/legal/data/legalRepository', () => ({
  ...jest.requireActual('@/features/legal/data/legalRepository'),
  listPublishedLegalDocuments: jest.fn(),
  listMyAcceptances: jest.fn(),
  consumePendingLegalAcceptance: jest.fn().mockResolvedValue([]),
  clearPendingLegalAcceptance: jest.fn().mockResolvedValue(undefined),
  acceptLegalDocuments: jest.fn().mockResolvedValue(undefined),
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
  title: 'Kullanım Koşulları ve Gizlilik Politikası',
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

async function renderConsents(fontScale = 1) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: 640 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider initialPreference="light" initialFontScale={fontScale}>
        <AuthGateProvider initialStatus="authenticated" initialSession={null}>
          <ConsentsScreen accountId="user-1" />
        </AuthGateProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  mockPush.mockReset();
  (listPublishedLegalDocuments as jest.Mock).mockReset();
  (listMyAcceptances as jest.Mock).mockReset();
  (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([terms, kvkk]);
  (listMyAcceptances as jest.Mock).mockResolvedValue([]);
});

describe('Consents screen', () => {
  test('keeps the KVKK notice informational and the terms acceptance explicit', async () => {
    await renderConsents();

    const kvkkCard = await screen.findByTestId('consents-card-kvkk-1');
    expect(within(kvkkCard).getByText('Bilgilendirme')).toBeTruthy();

    const termsCard = screen.getByTestId('consents-card-terms-1');
    expect(within(termsCard).getByText('Kabul gerekli')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kullanım Koşullarını Kabul Et' })).toBeTruthy();

    // The privacy notice and the explicit consent must not collapse into one checkbox.
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  test('shows the acceptance date once the terms are accepted', async () => {
    (listMyAcceptances as jest.Mock).mockResolvedValue([
      { documentId: 'terms-1', acceptedAt: '2026-12-20T10:00:00.000Z' },
    ]);
    await renderConsents();

    const termsCard = await screen.findByTestId('consents-card-terms-1');
    expect(within(termsCard).getByText('Kabul edildi: 2026-12-20')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kullanım Koşullarını Kabul Et' })).toBeNull();
  });

  test('does not clip the document title on a 320dp screen at 1.35 font scale', async () => {
    const previous = Dimensions.get('window');
    await act(async () => {
      Dimensions.set({ window: { width: 320, height: 640, scale: 2, fontScale: 1.35 } });
    });
    try {
      await renderConsents(1.35);
      const title = await screen.findByTestId('consents-doc-title-terms-1');
      expect(title.props.numberOfLines).toBeUndefined();
      expect(title.props.children).toBe(terms.title);

      const titleBlock = StyleSheet.flatten(title.parent?.props.style as never) as Record<string, unknown>;
      expect(titleBlock.flexShrink).toBe(1);
      expect(titleBlock.minWidth).toBe(0);

      const headerRow = screen.getByTestId('consents-card-header-terms-1');
      const headerStyle = StyleSheet.flatten(headerRow.props.style as never) as Record<string, unknown>;
      expect(headerStyle.flexWrap).toBe('wrap');
    } finally {
      await act(async () => {
        Dimensions.set({ window: previous });
      });
    }
  });

  test('opens a published document from its card', async () => {
    await renderConsents();
    const termsCard = await screen.findByTestId('consents-card-terms-1');
    await fireEvent.press(
      within(termsCard).getByRole('button', {
        name: 'Kullanım Koşulları ve Gizlilik Politikası (v3) belgesini görüntüle',
      }),
    );
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/settings/legal-document/[id]',
      params: { id: 'terms-1' },
    });
  });
});
