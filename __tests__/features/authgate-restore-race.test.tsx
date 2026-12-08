import React from 'react';
import { Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { AuthSession } from '@/contracts/models';
import { AuthGateProvider, useAuthGate } from '@/providers/AuthGateContext';

function Harness() {
  const { status, enterGuestMode } = useAuthGate();
  return (
    <>
      <Text testID="gate-status">{status}</Text>
      <Pressable testID="enter-guest" onPress={enterGuestMode} />
    </>
  );
}

describe('AuthGate session restore race', () => {
  it('does not let a late resolveSession result override an explicit guest transition', async () => {
    let resolveSession!: (value: AuthSession | null) => void;
    const pending = new Promise<AuthSession | null>((resolve) => {
      resolveSession = resolve;
    });

    await render(
      <AuthGateProvider resolveSession={() => pending}>
        <Harness />
      </AuthGateProvider>,
    );

    expect(screen.getByTestId('gate-status').props.children).toBe('loading');

    await fireEvent.press(screen.getByTestId('enter-guest'));
    expect(screen.getByTestId('gate-status').props.children).toBe('guest');

    await act(async () => {
      resolveSession(null);
      await Promise.resolve();
    });

    expect(screen.getByTestId('gate-status').props.children).toBe('guest');
  });
});
