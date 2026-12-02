import React from 'react';
import { MyLearningScreen } from '@/features/library/ui/MyLearningScreen';
import { LocalMyLearningScreen } from '@/features/learning/ui/LocalMyLearningScreen';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';

export default function MyLearningTabRoute() {
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  if (services?.localLearning) return <LocalMyLearningScreen localLearning={services.localLearning} accountId={session?.user.id ?? null} />;
  return <MyLearningScreen />;
}
