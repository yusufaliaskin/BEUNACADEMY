import React from 'react';
import { render, screen } from '@testing-library/react-native';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
}));

jest.mock('@/features/onboarding/onboardingStorage', () => ({
  getOnboardingCompletedSync: () => true,
  readOnboardingCompleted: () => Promise.resolve(true),
}));

jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({ publicCatalog: {} }),
}));

type GateState = {
  status: 'loading' | 'unauthenticated' | 'guest' | 'authenticated';
  isAuthenticated: boolean;
  restoreError: string | null;
  enterGuestMode: () => void;
  retrySessionRestore: () => void;
};

let mockGate: GateState;

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => mockGate,
}));

// eslint-disable-next-line import/first
import IndexScreen from '@/app/index';
// eslint-disable-next-line import/first
import { ThemeProvider } from '@/providers/ThemeProvider';

function setGate(partial: Partial<GateState>) {
  mockGate = {
    status: 'loading',
    isAuthenticated: false,
    restoreError: null,
    enterGuestMode: jest.fn(),
    retrySessionRestore: jest.fn(),
    ...partial,
  };
}

async function renderIndex() {
  return render(
    <ThemeProvider initialPreference="light">
      <IndexScreen />
    </ThemeProvider>,
  );
}

describe('IndexScreen bootstrap routing', () => {
  beforeEach(() => {
    mockReplace.mockClear();
  });

  it('stays on the splash while the session is still restoring (no premature tab navigation)', async () => {
    setGate({ status: 'loading' });
    const view = await renderIndex();

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('splash-auth-gate')).toBeTruthy();
    await view.unmount();
  });

  it('does not navigate away while a restore error is shown', async () => {
    setGate({ status: 'unauthenticated', restoreError: 'Oturum doğrulanamadı.' });
    const view = await renderIndex();

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Oturum doğrulanamadı.')).toBeTruthy();
    await view.unmount();
  });

  it('routes an authenticated session to the home tabs', async () => {
    setGate({ status: 'authenticated', isAuthenticated: true });
    const view = await renderIndex();

    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    await view.unmount();
  });

  it('routes an unauthenticated user with completed onboarding to login', async () => {
    setGate({ status: 'unauthenticated', isAuthenticated: false });
    const view = await renderIndex();

    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
    await view.unmount();
  });
});
