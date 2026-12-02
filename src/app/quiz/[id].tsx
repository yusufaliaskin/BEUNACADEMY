import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuizScreen } from '@/features/assessment/ui/QuizScreen';

export default function QuizRoute() {
  const { id, courseId, lessonId, nextLessonId } = useLocalSearchParams<{
    id?: string;
    courseId?: string;
    lessonId?: string;
    nextLessonId?: string;
  }>();

  return (
    <QuizScreen
      quizId={id ?? ''}
      courseId={courseId}
      lessonId={lessonId}
      nextLessonId={nextLessonId}
    />
  );
}
