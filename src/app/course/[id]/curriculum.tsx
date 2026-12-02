import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CurriculumScreen } from '@/features/courses/ui/CurriculumScreen';

export default function CourseCurriculumRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const courseId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
  return <CurriculumScreen courseId={courseId} />;
}
