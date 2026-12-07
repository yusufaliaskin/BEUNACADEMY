import React from 'react';
import { StudioSupportScreen } from '@/features/studio/ui/StudioSupportScreen';

/**
 * Legacy feature export preserved as a thin wrapper around StudioSupportScreen
 * so every admin support entry point shares the exact same polished UI, keyboard handling, and guards.
 */
export function AdminSupportScreen() {
  return <StudioSupportScreen />;
}
