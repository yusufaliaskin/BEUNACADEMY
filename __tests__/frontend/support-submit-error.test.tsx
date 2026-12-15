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

const mockListMySupportRequests = jest.fn();
const mockCreateSupportRequest = jest.fn();

jest.mock('@/features/support/data/supportRepository', () => ({
  listMySupportRequests: (...args: unknown[]) => mockListMySupportRequests(...args),
  createSupportRequest: (...args: unknown[]) => mockCreateSupportRequest(...args),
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

function renderScreen() {
  return render(
    <ThemeProvider>
      <SupportScreen />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockListMySupportRequests.mockReset().mockResolvedValue([existing]);
  mockCreateSupportRequest.mockReset();
});

test('a failed submit keeps the already loaded requests visible', async () => {
  mockCreateSupportRequest.mockRejectedValue(new Error('network'));

  await renderScreen();
  await waitFor(() => expect(screen.getByText('Önceki talep')).toBeTruthy());

  await fireEvent.changeText(screen.getByLabelText('Konu'), 'Yeni konu başlığı');
  await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Bu bir açıklama metnidir.');

  const submit = screen.getByTestId('support-submit');
  await waitFor(() => expect(submit.props.accessibilityState.disabled).toBe(false));
  await fireEvent.press(submit);

  await waitFor(() => expect(mockCreateSupportRequest).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText('Talep gönderilemedi. Lütfen tekrar deneyin.')).toBeTruthy());

  expect(screen.getByText('Önceki talep')).toBeTruthy();
  expect(screen.queryByTestId('support-retry')).toBeNull();
});

test('reuses one request key across retries and resets it after success', async () => {
  mockCreateSupportRequest
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(existing)
    .mockResolvedValueOnce({ ...existing, id: 'fedcba9876543210' });

  await renderScreen();
  await waitFor(() => expect(screen.getByText('Önceki talep')).toBeTruthy());

  await fireEvent.changeText(screen.getByLabelText('Konu'), 'Yeni konu başlığı');
  await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Bu bir açıklama metnidir.');

  const submit = screen.getByTestId('support-submit');
  await waitFor(() => expect(submit.props.accessibilityState.disabled).toBe(false));
  await fireEvent.press(submit);

  await waitFor(() => expect(mockCreateSupportRequest).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText('Talep gönderilemedi. Lütfen tekrar deneyin.')).toBeTruthy());
  const firstKey = mockCreateSupportRequest.mock.calls[0]![2];
  expect(typeof firstKey).toBe('string');

  // Same payload retried without edits reuses the key so the server can deduplicate.
  await fireEvent.press(screen.getByTestId('support-submit'));
  await waitFor(() => expect(mockCreateSupportRequest).toHaveBeenCalledTimes(2));
  expect(mockCreateSupportRequest.mock.calls[1]![2]).toBe(firstKey);

  await waitFor(() => expect(screen.getByTestId('support-submit').props.accessibilityState.disabled).toBe(true));
  await fireEvent.changeText(screen.getByLabelText('Konu'), 'Yeni bir konu');
  await fireEvent.changeText(screen.getByLabelText('Açıklama'), 'Yeni bir açıklama metni.');
  await fireEvent.press(screen.getByTestId('support-submit'));

  await waitFor(() => expect(mockCreateSupportRequest).toHaveBeenCalledTimes(3));
  expect(mockCreateSupportRequest.mock.calls[2]![2]).not.toBe(firstKey);
});
