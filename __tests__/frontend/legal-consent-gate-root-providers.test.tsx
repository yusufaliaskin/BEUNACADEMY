import React from 'react';
import { Text } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import type { AuthSession } from '@/contracts/models';
import { listMyAcceptances, listPublishedLegalDocuments } from '@/features/legal/data/legalRepository';

jest.mock('@/features/legal/data/legalRepository', () => ({
  listPublishedLegalDocuments: jest.fn(),
  listMyAcceptances: jest.fn(),
  consumePendingLegalAcceptance: jest.fn().mockResolvedValue([]),
  clearPendingLegalAcceptance: jest.fn().mockResolvedValue(undefined),
  acceptLegalDocuments: jest.fn().mockResolvedValue(undefined),
}));

const terms = {
  id: 'terms-1',
  documentType: 'terms' as const,
  version: 1,
  title: 'Koşullar',
  content: 'Metin',
  locale: 'tr',
  effectiveAt: null,
  publishedAt: null,
};

const session: AuthSession = {
  user: { id: 'student-1', email: 'ogrenci@beun.edu.tr', emailConfirmedAt: '2026-11-01T10:00:00Z' },
  expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 3600,
  isOfflineCached: false,
};

describe('LegalConsentGate inside RootProviders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (listPublishedLegalDocuments as jest.Mock).mockResolvedValue([terms]);
    (listMyAcceptances as jest.Mock).mockResolvedValue([]);
  });

  it('renders the gate with the live authenticated session from AuthGateProvider', async () => {
    await render(
      <RootProviders resolveSession={async () => session}>
        <Text testID="app-child">Uygulama</Text>
      </RootProviders>,
    );

    expect(await screen.findByTestId('legal-consent-gate')).toBeTruthy();
    expect(await screen.findByText('Koşullar (v1)')).toBeTruthy();
    expect(screen.getByTestId('app-child')).toBeTruthy();
    await waitFor(() => expect(listMyAcceptances).toHaveBeenCalledWith('student-1'));
  });

  it('keeps the gate hidden without an authenticated session', async () => {
    await render(
      <RootProviders initialAuthStatus="unauthenticated">
        <Text testID="app-child">Uygulama</Text>
      </RootProviders>,
    );

    expect(screen.getByTestId('app-child')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('legal-consent-gate')).toBeNull());
    expect(listMyAcceptances).not.toHaveBeenCalled();
  });
});
