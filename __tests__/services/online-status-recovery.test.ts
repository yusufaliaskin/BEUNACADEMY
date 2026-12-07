import React from 'react';
import { Platform, Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  handleNetworkAppStateChange,
  isNetworkOnline,
  recordNetworkFailure,
  recordNetworkSuccess,
  resetNetworkStatusForTests,
  subscribeNetworkStatus,
} from '@/services/supabase/networkStatus';

function StatusProbe() {
  const online = useOnlineStatus();
  return React.createElement(Text, { testID: 'status' }, online ? 'online' : 'offline');
}

describe('networkStatus & useOnlineStatus offline recovery', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    resetNetworkStatusForTests();
    onlineManager.setOnline(true);
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    resetNetworkStatusForTests();
    onlineManager.setOnline(true);
  });

  it('tracks native transport failures, updates useOnlineStatus, and recovers on success', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

    const rendered = await render(React.createElement(StatusProbe));
    expect(screen.getByTestId('status').props.children).toBe('online');
    expect(isNetworkOnline()).toBe(true);

    await act(async () => {
      recordNetworkFailure();
    });
    expect(isNetworkOnline()).toBe(false);
    expect(screen.getByTestId('status').props.children).toBe('offline');

    await act(async () => {
      recordNetworkSuccess();
    });
    expect(isNetworkOnline()).toBe(true);
    expect(screen.getByTestId('status').props.children).toBe('online');

    await rendered.unmount();
  });

  it('stays quiet in background and clears stale offline state when returning to active', () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });

    const listener = jest.fn();
    const unsubscribe = subscribeNetworkStatus(listener);

    recordNetworkFailure();
    expect(isNetworkOnline()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    handleNetworkAppStateChange('background');
    expect(isNetworkOnline()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    handleNetworkAppStateChange('active');
    expect(isNetworkOnline()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  it('attaches and cleans up browser online/offline listeners on web', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });

    const listeners = new Map<string, Set<() => void>>();
    const mockNavigator = { onLine: true };
    const mockWindow = {
      addEventListener: jest.fn((type: string, cb: () => void) => {
        const set = listeners.get(type) ?? new Set<() => void>();
        set.add(cb);
        listeners.set(type, set);
      }),
      removeEventListener: jest.fn((type: string, cb: () => void) => {
        listeners.get(type)?.delete(cb);
      }),
    };

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevNavigator = (globalThis as { navigator?: unknown }).navigator;
    (globalThis as { window?: unknown }).window = mockWindow;
    (globalThis as { navigator?: unknown }).navigator = mockNavigator;

    try {
      const rendered = await render(React.createElement(StatusProbe));
      expect(screen.getByTestId('status').props.children).toBe('online');
      expect(mockWindow.addEventListener).toHaveBeenCalledTimes(2);

      await act(async () => {
        mockNavigator.onLine = false;
        for (const cb of listeners.get('offline') ?? []) cb();
      });
      expect(screen.getByTestId('status').props.children).toBe('offline');
      expect(onlineManager.isOnline()).toBe(false);

      await act(async () => {
        mockNavigator.onLine = true;
        for (const cb of listeners.get('online') ?? []) cb();
      });
      expect(screen.getByTestId('status').props.children).toBe('online');
      expect(onlineManager.isOnline()).toBe(true);

      await rendered.unmount();
      expect(listeners.get('online')?.size ?? 0).toBe(0);
      expect(listeners.get('offline')?.size ?? 0).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { navigator?: unknown }).navigator = prevNavigator;
    }
  });
});
