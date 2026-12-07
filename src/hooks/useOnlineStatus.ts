import { useSyncExternalStore } from 'react';
import {
  isNetworkOnline,
  subscribeNetworkStatus,
} from '@/services/supabase/networkStatus';

/** Live connectivity signal across web (`navigator.onLine`) and native transport health. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeNetworkStatus, isNetworkOnline, () => true);
}
