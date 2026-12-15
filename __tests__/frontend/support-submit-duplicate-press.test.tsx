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

test('ignores rapid duplicate presses while a support request is in flight', async () => {
  let resolveSubmit!: (request: typeof existing) => void;
  mockList.mockReset().mockResolvedValue([existing]);
  mockCreate.mockReset().mockImplementation(() => new Promise((resolve) => {
    resolveSubmit = resolve;
  }));

  await render(<ThemeProvider><SupportScreen /></ThemeProvider>);
  await waitFor(() => expect(screen.getByText('Önceki talep')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('Konu'), 'Yeni konu başlığı');
  await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Bu bir açıklama metnidir.');
  const submit = screen.getByTestId('support-submit');
  await waitFor(() => expect(submit.props.accessibilityState.disabled).toBe(false));

  await fireEvent.press(submit);
  await fireEvent.press(submit);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  resolveSubmit(existing);
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
});
