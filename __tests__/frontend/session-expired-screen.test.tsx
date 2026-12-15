import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import SessionExpiredRoute from '@/app/session-expired';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

describe('SessionExpiredRoute (V19-35)', () => {
  beforeEach(() => {
    mockReplace.mockClear();
  });

  it('renders session expired message and navigates to login on action press', async () => {
    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <SessionExpiredRoute />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('session-expired-screen')).toBeTruthy();
    expect(screen.getByText('Oturum Süresi Doldu')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('session-expired-login'));
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });
});
