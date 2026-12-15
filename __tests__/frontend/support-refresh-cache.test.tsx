import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { SupportScreen } from '@/features/support/ui/SupportScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: { user: { id: 'student-a' } } }),
}));
jest.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));

const mockList = jest.fn();
const mockCreate = jest.fn();
jest.mock('@/features/support/data/supportRepository', () => ({
  listMySupportRequests: (...args: unknown[]) => mockList(...args),
  createSupportRequest: (...args: unknown[]) => mockCreate(...args),
}));

const existing = {
  id: '0123456789abcdef',
  category: 'technical',
  subject: 'Önceki talep',
  description: 'Önceki talep açıklaması',
  status: 'open',
  createdAt: '2026-12-01T10:00:00.000Z',
  adminResponse: null,
};

test('keeps cached support requests visible when refresh fails and recovers on retry', async () => {
  const newlyCreated = { ...existing, id: 'fedcba9876543210', subject: 'Yeni talep' };
  mockList.mockReset()
    .mockResolvedValueOnce([existing])
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce([existing, newlyCreated]);
  mockCreate.mockReset().mockResolvedValue(newlyCreated);

  await render(<ThemeProvider><SupportScreen /></ThemeProvider>);
  await waitFor(() => expect(screen.getByText('Önceki talep')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('Konu'), 'Yeni konu başlığı');
  await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Bu bir açıklama metnidir.');
  await fireEvent.press(screen.getByTestId('support-submit'));

  await waitFor(() => expect(screen.getByText('Talepler yüklenemedi.')).toBeTruthy());
  expect(screen.getByText('Önceki talep')).toBeTruthy();
  expect(screen.getByText('Daha önce yüklenen talepleriniz gösterilmeye devam ediyor.')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('support-retry'));
  await waitFor(() => expect(screen.getByText('Yeni talep')).toBeTruthy());
  expect(screen.getByText('Önceki talep')).toBeTruthy();
  expect(screen.queryByText('Talepler yüklenemedi.')).toBeNull();
});
