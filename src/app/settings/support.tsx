import React from 'react';
import { SupportScreen } from '@/features/support/ui/SupportScreen';
import { useAuthGate } from '@/providers/AuthGateContext';

export default function SupportRoute() {
  const { session } = useAuthGate();
  return <SupportScreen key={session?.user.id ?? 'signed-out'} />;
}
