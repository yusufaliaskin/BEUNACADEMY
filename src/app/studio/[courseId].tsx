import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { StudioCourseScreen } from '@/features/studio/ui/StudioCourseScreen';

export default function StudioCourseRoute() {
  const { courseId } = useLocalSearchParams<{ courseId?: string }>();
  return <StudioCourseScreen courseId={courseId ?? ''} />;
}