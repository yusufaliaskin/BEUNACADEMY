import React from 'react';
import { Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { AuthSession } from '@/contracts/models';
import { AuthGateProvider, useAuthGate } from '@/providers/AuthGateContext';

function Harness() {
  const { status, setSessionState } = useAuthGate();
  return (
    <>
      <Text testID="gate-status">{status}</Text>
      <Pressable
        testID="publish-session"
        onPress={() => setSessionState({
          status: 'authenticated',
          session: {
            user: { id: 'user-1', email: null, emailConfirmedAt: null },
            expiresAtUnixSeconds: 4_000_000_000,
            isOfflineCached: false,
          },
        })}
      />
    </>
  );
}

describe('AuthGate session restore race', () => {
  it('does not let a late resolveSession result override an interactive sign-in transition', async () => {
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

    await fireEvent.press(screen.getByTestId('publish-session'));
    expect(screen.getByTestId('gate-status').props.children).toBe('authenticated');

    await act(async () => {
      resolveSession(null);
      await Promise.resolve();
    });

    expect(screen.getByTestId('gate-status').props.children).toBe('authenticated');
  });
});
