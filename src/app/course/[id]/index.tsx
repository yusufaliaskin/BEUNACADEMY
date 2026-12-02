import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CourseDetailScreen } from '@/features/courses/ui/CourseDetailScreen';

export default function CourseDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const courseId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
  return <CourseDetailScreen courseId={courseId} />;
}
