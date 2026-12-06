import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { ThemePreferenceBridge } from '@/providers/ThemePreferenceBridge';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';
import type { ThemePreference } from '@/contracts';

let mockAccountId: string | null = 'first';
let mockPreference: ThemePreference | undefined = 'dark';
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: mockAccountId ? { user: { id: mockAccountId } } : null }),
}));
jest.mock('@/providers/AppServicesProvider', () => ({ useAppServices: () => ({ profile: {} }) }));
jest.mock('@/features/profile/hooks/useProfile', () => ({
  usePreferences: () => ({
    data: mockPreference === undefined ? undefined : { themePreference: mockPreference },
  }),
}));

function Probe() {
  const { themePreference } = useTheme();
  return <Text testID="saved-theme">{themePreference}</Text>;
}

function Tree() {
  return (
    <ThemeProvider>
      <ThemePreferenceBridge />
      <Probe />
    </ThemeProvider>
  );
}

beforeEach(() => {
  mockAccountId = 'first';
  mockPreference = 'dark';
});

function renderedTheme() {
  return screen.getByTestId('saved-theme').props.children;
}

it('hydrates the current account and returns to system while the next account loads', async () => {
  const view = await render(<Tree />);
  expect(renderedTheme()).toBe('dark');

  mockAccountId = 'second';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedTheme()).toBe('system');

  mockPreference = 'light';
  await view.rerender(<Tree />);
  expect(renderedTheme()).toBe('light');
});

it('does not leak the previous account theme into the next account', async () => {
  mockAccountId = 'dark-user';
  mockPreference = 'dark';
  const view = await render(<Tree />);
  expect(renderedTheme()).toBe('dark');

  mockAccountId = 'fresh-user';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedTheme()).toBe('system');
});

it('applies a saved system preference for the current account', async () => {
  mockAccountId = 'follower';
  mockPreference = 'system';
  await render(<Tree />);
  expect(renderedTheme()).toBe('system');
});

it('does not reset while the account is unchanged', async () => {
  mockAccountId = 'stable';
  mockPreference = 'dark';
  const view = await render(<Tree />);
  expect(renderedTheme()).toBe('dark');

  // Same account, preference temporarily unloaded: the applied theme must be kept.
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedTheme()).toBe('dark');
});

it('keeps the system default on first boot without an account', async () => {
  mockAccountId = null;
  mockPreference = 'dark';
  await render(<Tree />);
  expect(renderedTheme()).toBe('system');
});

it('keeps the auth-screen theme through login until the account preference arrives', async () => {
  mockAccountId = null;
  mockPreference = undefined;
  function DarkLoginTree() {
    return (
      <ThemeProvider initialPreference="dark">
        <ThemePreferenceBridge />
        <Probe />
      </ThemeProvider>
    );
  }
  const view = await render(<DarkLoginTree />);
  expect(renderedTheme()).toBe('dark');

  // Login transition: anonymous → account while preferences are still loading.
  mockAccountId = 'new-login';
  mockPreference = undefined;
  await view.rerender(<DarkLoginTree />);
  expect(renderedTheme()).toBe('dark');

  // The account's saved preference then applies normally.
  mockPreference = 'light';
  await view.rerender(<DarkLoginTree />);
  expect(renderedTheme()).toBe('light');
});
