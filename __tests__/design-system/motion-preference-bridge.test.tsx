import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { MotionPreferenceBridge } from '@/providers/MotionPreferenceBridge';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';

let mockAccountId: string | null = 'first';
let mockPreference: boolean | undefined = true;
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: mockAccountId ? { user: { id: mockAccountId } } : null }),
}));
jest.mock('@/providers/AppServicesProvider', () => ({ useAppServices: () => ({ profile: {} }) }));
jest.mock('@/features/profile/hooks/useProfile', () => ({
  usePreferences: () => ({ data: mockPreference === undefined ? undefined : { reduceMotion: mockPreference } }),
}));

function Probe() {
  const { userReduceMotion } = useTheme();
  return <Text testID="saved-motion">{String(userReduceMotion)}</Text>;
}

function Tree() {
  return (
    <ThemeProvider>
      <MotionPreferenceBridge />
      <Probe />
    </ThemeProvider>
  );
}

/** System Reduce Motion value reported by the platform in the current test. */
let mockSystemReduceMotion = false;
/** 'auto' resolves immediately; 'manual' keeps the promise pending until the test resolves it. */
let mockSystemReadMode: 'auto' | 'manual' = 'auto';
let pendingSystemReads: ((enabled: boolean) => void)[] = [];

beforeEach(() => {
  mockAccountId = 'first';
  mockPreference = true;
  mockSystemReduceMotion = false;
  mockSystemReadMode = 'auto';
  pendingSystemReads = [];
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => {
    if (mockSystemReadMode === 'auto') return Promise.resolve(mockSystemReduceMotion);
    return new Promise<boolean>((resolve) => pendingSystemReads.push(resolve));
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

function renderedMotion() {
  return screen.getByTestId('saved-motion').props.children;
}

/** Resolver of the Nth pending system read; fails loudly instead of passing on a missing read. */
function pendingRead(index: number): (enabled: boolean) => void {
  const resolver = pendingSystemReads[index];
  if (!resolver) throw new Error(`No pending system read at index ${index}`);
  return resolver;
}

it('hydrates the current account and falls back to the system setting while the next account loads', async () => {
  const view = await render(<Tree />);
  expect(renderedMotion()).toBe('true');

  mockAccountId = 'second';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('false');

  mockPreference = true;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('true');
});

it('applies the system setting instead of the previous account value on an account switch', async () => {
  mockSystemReduceMotion = true;
  mockAccountId = 'first';
  mockPreference = false;
  const view = await render(<Tree />);
  expect(renderedMotion()).toBe('false');

  // Previous account was off while the system asks for reduced motion: the next account
  // must follow the system setting, not the previous account's value.
  mockAccountId = 'second';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('true');
});

it('does not leak the previous account value into the next account while its preference loads', async () => {
  mockSystemReduceMotion = false;
  mockAccountId = 'reduced';
  mockPreference = true;
  const view = await render(<Tree />);
  expect(renderedMotion()).toBe('true');

  mockAccountId = 'fresh';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('false');

  // The new account's own saved preference still applies once it arrives.
  mockPreference = true;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('true');
});

it('applies a saved true preference for the current account', async () => {
  mockSystemReduceMotion = false;
  mockAccountId = 'account';
  mockPreference = true;
  await render(<Tree />);
  expect(renderedMotion()).toBe('true');
});

it('does not reset while the account is unchanged', async () => {
  mockSystemReduceMotion = true;
  mockAccountId = 'stable';
  mockPreference = false;
  const view = await render(<Tree />);
  expect(renderedMotion()).toBe('false');

  // Same account, preference temporarily unloaded: the applied value must be kept.
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(renderedMotion()).toBe('false');
});

it('keeps the neutral default on first boot without an account', async () => {
  mockSystemReduceMotion = true;
  mockAccountId = null;
  mockPreference = true;
  await render(<Tree />);
  expect(renderedMotion()).toBe('false');
});

it('ignores a stale system read that resolves after the account changed again', async () => {
  mockSystemReadMode = 'manual';
  mockAccountId = 'first';
  mockPreference = true;
  const view = await render(<Tree />);
  expect(renderedMotion()).toBe('true');

  mockAccountId = 'second';
  mockPreference = undefined;
  await view.rerender(<Tree />);
  expect(pendingSystemReads).toHaveLength(2); // mount read (ThemeProvider) + switch read
  const staleSwitchRead = pendingRead(1);

  mockAccountId = 'third';
  mockPreference = false;
  await view.rerender(<Tree />);
  const latestSwitchRead = pendingRead(2);
  expect(renderedMotion()).toBe('false');

  // The stale read for 'second' resolves after the account moved on: it must be discarded.
  await act(async () => {
    staleSwitchRead(true);
  });
  expect(renderedMotion()).toBe('false');

  // The saved preference of 'third' already won over its own pending system reset.
  await act(async () => {
    latestSwitchRead(true);
    pendingRead(0)(true);
  });
  expect(renderedMotion()).toBe('false');
});
