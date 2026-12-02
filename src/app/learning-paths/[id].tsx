import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LearningPathDetailScreen } from '@/features/learning/ui/LearningPathDetailScreen';

export default function LearningPathDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <LearningPathDetailScreen pathId={id ?? ''} />;
}
