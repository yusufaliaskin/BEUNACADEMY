import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ProjectListScreen } from '@/features/learning/ui/ProjectListScreen';

export default function CourseProjectsRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <ProjectListScreen courseId={id ?? ''} />;
}
