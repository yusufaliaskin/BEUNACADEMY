import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { QuizResultScreen } from '@/features/assessment/ui/QuizResultScreen';

export default function QuizResultRoute() {
  const { id, clientAttemptId, courseId, lessonId, nextLessonId } = useLocalSearchParams<{
    id?: string;
    clientAttemptId?: string;
    courseId?: string;
    lessonId?: string;
    nextLessonId?: string;
  }>();

  return (
    <QuizResultScreen
      quizId={id ?? ''}
      clientAttemptId={clientAttemptId}
      courseId={courseId}
      lessonId={lessonId}
      nextLessonId={nextLessonId}
    />
  );
}
