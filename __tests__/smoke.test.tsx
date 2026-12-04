import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { parseEnv } from '@/config/env';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import IndexScreen from '@/app/index';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: mockReplace,
    back: jest.fn(),
  }),
}));

describe('P00 Bootstrap Smoke Tests', () => {
  beforeEach(() => {
    mockReplace.mockClear();
  });

  it('parses default environment safely without secrets', () => {
    const parsed = parseEnv({});
    expect(parsed.EXPO_PUBLIC_APP_ENV).toBe('development');
    expect(parsed.EXPO_PUBLIC_AUTH_POLICY).toBe('open_registration');
    expect(parsed.EXPO_PUBLIC_SUPABASE_URL).toBeUndefined();
  });

  it('rejects invalid Supabase URL', () => {
    expect(() => parseEnv({ EXPO_PUBLIC_SUPABASE_URL: 'not-a-url' })).toThrow();
  });

  it('renders IndexScreen with Beün Academy title and triggers AuthGate redirect', async () => {
    await render(<IndexScreen />);
    expect(screen.getByTestId('splash-brand-logo')).toBeTruthy();
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/onboarding');
  });

  it('catches render errors in ErrorBoundary', async () => {
    const ThrowingChild = () => {
      throw new Error('Test boom');
    };
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      <ErrorBoundary>
        <ThrowingChild />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Bir hata oluştu')).toBeTruthy();
    expect(screen.getByText('Test boom')).toBeTruthy();
    spy.mockRestore();
  });

  it('renders normal children inside ErrorBoundary', async () => {
    await render(
      <ErrorBoundary>
        <Text>Healthy</Text>
      </ErrorBoundary>,
    );
    expect(screen.getByText('Healthy')).toBeTruthy();
  });
});
