import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { listMyAcceptances, listPublishedLegalDocuments } from '@/features/legal/data/legalRepository';
import { LegalConsentGate } from '@/features/legal/ui/LegalConsentGate';

jest.mock('@/providers/AuthGateContext', () => ({ useAuthGate: jest.fn() }));
jest.mock('@/features/legal/data/legalRepository', () => ({
  listPublishedLegalDocuments: jest.fn(),
  listMyAcceptances: jest.fn(),
  consumePendingLegalAcceptance: jest.fn().mockResolvedValue([]),
  clearPendingLegalAcceptance: jest.fn().mockResolvedValue(undefined),
  acceptLegalDocuments: jest.fn().mockResolvedValue(undefined),
}));

const terms = { id: 'terms-1', documentType: 'terms' as const, version: 1, title: 'Koşullar', content: 'Metin', locale: 'tr', effectiveAt: null, publishedAt: null };
const setAccount = (id: string) => (useAuthGate as jest.Mock).mockReturnValue({ session: { user: { id } } });
const tree = () => <ThemeProvider initialPreference="light"><LegalConsentGate /></ThemeProvider>;

test('switching accounts blocks until the new lookup settles and retries failures', async () => {
  (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([terms]);
  let resolveFirst!: (value: unknown) => void;
  (listMyAcceptances as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
  setAccount('first');
  const view = await render(tree());
  expect(screen.getByLabelText('Yasal belgeler yükleniyor')).toBeTruthy();
  await React.act(async () => resolveFirst([{ documentId: 'terms-1', acceptedAt: 'today' }]));
  await waitFor(() => expect(screen.queryByTestId('legal-consent-gate')).toBeNull());

  let rejectLookup!: (reason: Error) => void;
  (listMyAcceptances as jest.Mock).mockImplementationOnce(() => new Promise((_, reject) => { rejectLookup = reject; }));
  setAccount('second');
  await view.rerender(tree());
  expect(screen.getByLabelText('Yasal belgeler yükleniyor')).toBeTruthy();
  await waitFor(() => expect(rejectLookup).toBeDefined());
  await React.act(async () => rejectLookup(new Error('offline')));
  expect(await screen.findByText('Yasal belgeler yüklenemedi.')).toBeTruthy();
  (listMyAcceptances as jest.Mock).mockResolvedValueOnce([]);
  await fireEvent.press(screen.getByRole('button', { name: 'Tekrar Dene' }));
  expect(await screen.findByText('Koşullar (v1)')).toBeTruthy();
  expect(listMyAcceptances).toHaveBeenLastCalledWith('second');
});
