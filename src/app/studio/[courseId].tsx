import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LocalStudioCourseScreen } from '@/features/studio/ui/LocalStudioCourseScreen';

export default function StudioCourseRoute() {
  const { courseId } = useLocalSearchParams<{ courseId?: string }>();
  return <LocalStudioCourseScreen courseId={courseId ?? ''} />;
}