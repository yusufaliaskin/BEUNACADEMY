import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CoursePreviewScreen } from '@/features/courses/ui/CoursePreviewScreen';

export default function CoursePreviewRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const slug = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
  return <CoursePreviewScreen slug={slug} />;
}