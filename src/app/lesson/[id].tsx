import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LessonScreen } from '@/features/learning/ui/LessonScreen';
import { LocalWrittenLessonScreen } from '@/features/learning/ui/LocalWrittenLessonScreen';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';

export default function LessonRoute() {
  const { id, courseId } = useLocalSearchParams<{ id?: string; courseId?: string }>();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  if (services?.localLearning) return <LocalWrittenLessonScreen localLearning={services.localLearning} accountId={session?.user.id ?? null} lessonId={id ?? ''} courseId={courseId ?? ''} />;
  return <LessonScreen lessonId={id ?? ''} courseId={courseId ?? ''} />;
}
