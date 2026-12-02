import React from 'react';
import { AppState } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { AppServicesProvider } from '@/providers/AppServicesProvider';
import type { AppServices } from '@/services/integration';
import * as Network from 'expo-network';

jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(),
  getNetworkStateAsync: jest.fn(),
}));

test('restored account syncs on reconnect and foreground and removes listeners', async () => {
  let authChange!: (session: { user: { id: string } } | null) => void;
  let networkChange!: (state: { isConnected: boolean; isInternetReachable: boolean; type?: 'CELLULAR' }) => void;
  let appChange!: (state: string) => void;
  const removeNetwork = jest.fn();
  const removeApp = jest.fn();
  const unsubscribe = jest.fn();
  const setNetworkType = jest.fn();
  jest.spyOn(Network, 'addNetworkStateListener').mockImplementation((cb) => { networkChange = cb as typeof networkChange; return { remove: removeNetwork }; });
  jest.spyOn(Network, 'getNetworkStateAsync').mockResolvedValue({ isConnected: false });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => { appChange = cb as typeof appChange; return { remove: removeApp }; });
  const services = {
    auth: { onAuthStateChange: (cb: typeof authChange) => { authChange = cb; return unsubscribe; } },
    transitionAccount: jest.fn().mockResolvedValue(undefined),
    syncNow: jest.fn().mockResolvedValue(null),
    getSyncCoordinator: () => null,
    downloadManager: { setNetworkType },
  } as unknown as AppServices;
  const view = await render(<AppServicesProvider services={services}><></></AppServicesProvider>);
  await act(async () => { appChange('active'); });
  await act(async () => { authChange({ user: { id: 'a' } }); });
  await waitFor(() => expect(services.transitionAccount).toHaveBeenCalledWith('a'));
  await act(async () => { networkChange({ isConnected: true, isInternetReachable: true, type: 'CELLULAR' }); });
  expect(setNetworkType).toHaveBeenLastCalledWith('cellular');
  await waitFor(() => expect(services.syncNow).toHaveBeenCalledTimes(1));
  await act(async () => { appChange('active'); });
  await waitFor(() => expect(services.syncNow).toHaveBeenCalledTimes(2));
  await view.unmount();
  expect(unsubscribe).toHaveBeenCalled();
  expect(removeNetwork).toHaveBeenCalled();
  expect(removeApp).toHaveBeenCalled();
});

test('drains multiple batches and cancels the outgoing account on switch', async () => {
  let authChange!: (session: { user: { id: string } } | null) => void;
  let networkChange!: (state: { isConnected: boolean; isInternetReachable: boolean }) => void;
  let appChange!: (state: string) => void;
  jest.spyOn(Network, 'addNetworkStateListener').mockImplementation((cb) => { networkChange = cb as typeof networkChange; return { remove: jest.fn() }; });
  jest.spyOn(Network, 'getNetworkStateAsync').mockResolvedValue({ isConnected: false });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => { appChange = cb as typeof appChange; return { remove: jest.fn() }; });
  const cancel = jest.fn();
  const syncNow = jest.fn().mockResolvedValueOnce({ attemptedCount: 20, cancelled: false }).mockResolvedValue({ attemptedCount: 1, cancelled: false });
  const services = {
    auth: { onAuthStateChange: (cb: typeof authChange) => { authChange = cb; return jest.fn(); } },
    transitionAccount: jest.fn().mockResolvedValue(undefined),
    syncNow,
    getSyncCoordinator: () => ({ cancel }),
  } as unknown as AppServices;
  const view = await render(<AppServicesProvider services={services}><></></AppServicesProvider>);
  await act(async () => { appChange('active'); authChange({ user: { id: 'a' } }); });
  await waitFor(() => expect(services.transitionAccount).toHaveBeenCalledWith('a'));
  await act(async () => { networkChange({ isConnected: true, isInternetReachable: true }); });
  await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(2));
  await act(async () => { authChange({ user: { id: 'a' } }); });
  await waitFor(() => expect(services.transitionAccount).toHaveBeenCalledTimes(2));
  expect(cancel).not.toHaveBeenCalled();
  await act(async () => { authChange({ user: { id: 'b' } }); });
  await waitFor(() => expect(services.transitionAccount).toHaveBeenCalledWith('b'));
  expect(cancel).toHaveBeenCalledTimes(1);
  await act(async () => { authChange(null); });
  await waitFor(() => expect(services.transitionAccount).toHaveBeenLastCalledWith(null));
  expect(cancel).toHaveBeenCalledTimes(2);
  await view.unmount();
});
