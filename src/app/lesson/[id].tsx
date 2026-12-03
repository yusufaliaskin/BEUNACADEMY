import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LessonScreen } from '@/features/learning/ui/LessonScreen';

export default function LessonRoute() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  return <LessonScreen lessonId={id ?? ''} courseId={courseId ?? ''} />;
}
