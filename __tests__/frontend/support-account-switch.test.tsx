import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import SupportRoute from '@/app/settings/support';
import { ThemeProvider } from '@/providers/ThemeProvider';

let mockCurrentUserId: string | null = 'student-a';
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: mockCurrentUserId ? { user: { id: mockCurrentUserId } } : null }),
}));
jest.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));

const mockList = jest.fn();
const mockCreate = jest.fn();
jest.mock('@/features/support/data/supportRepository', () => ({
  listMySupportRequests: (...args: unknown[]) => mockList(...args),
  createSupportRequest: (...args: unknown[]) => mockCreate(...args),
}));

const requestForA = {
  id: 'aaaaaaaaaaaaaaaa',
  category: 'technical',
  subject: 'Önceki hesap talebi',
  description: 'Hesap A açıklaması',
  status: 'open',
  createdAt: '2026-12-01T10:00:00.000Z',
  adminResponse: null,
};
const requestForB = {
  ...requestForA,
  id: 'bbbbbbbbbbbbbbbb',
  subject: 'Yeni hesap talebi',
  description: 'Hesap B açıklaması',
};

test('account switch hides the previous account requests while the next account loads', async () => {
  let resolveB!: (items: typeof requestForB[]) => void;
  mockCurrentUserId = 'student-a';
  mockList.mockReset()
    .mockResolvedValueOnce([requestForA])
    .mockImplementationOnce(() => new Promise((resolve) => { resolveB = resolve; }));
  mockCreate.mockReset();

  const view = await render(<ThemeProvider><SupportRoute /></ThemeProvider>);
  await waitFor(() => expect(screen.getByText('Önceki hesap talebi')).toBeTruthy());

  mockCurrentUserId = 'student-b';
  await view.rerender(<ThemeProvider><SupportRoute /></ThemeProvider>);
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Önceki hesap talebi')).toBeNull();
  expect(screen.queryByText('Hesap A açıklaması')).toBeNull();

  await act(async () => { resolveB([requestForB]); });
  await waitFor(() => expect(screen.getByText('Yeni hesap talebi')).toBeTruthy());
  expect(screen.queryByText('Önceki hesap talebi')).toBeNull();
});
