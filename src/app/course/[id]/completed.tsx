import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CourseCompletionScreen } from '@/features/learning/ui/CourseCompletionScreen';

export default function CourseCompletionRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const courseId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
  return <CourseCompletionScreen courseId={courseId} />;
}
