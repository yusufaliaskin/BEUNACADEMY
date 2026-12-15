import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { PreferenceSectionScreen } from '@/features/settings/ui/PreferenceSectionScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: { user: { id: 'user-1' } } }),
}));

describe('PreferenceSectionScreen (V19-30)', () => {
  it('renders an explicit loading indicator instead of a blank body while preferences are unresolved', async () => {
    const neverResolves = new Promise(() => {});
    const fakeRepo = {
      getPreferences: jest.fn(() => neverResolves),
    } as never;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });

    await render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <PreferenceSectionScreen section="appearance" profileRepo={fakeRepo} accountId="user-1" />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('settings-appearance-loading')).toBeTruthy();
  });
});
