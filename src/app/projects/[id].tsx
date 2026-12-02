import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ProjectDetailScreen } from '@/features/learning/ui/ProjectDetailScreen';

export default function ProjectDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <ProjectDetailScreen slug={id ?? ''} />;
}
