import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { FinalAssessmentScreen } from '@/features/assessment/ui/FinalAssessmentScreen';

export default function FinalAssessmentRoute() {
  const { courseId } = useLocalSearchParams<{ courseId?: string | string[] }>();
  const id = Array.isArray(courseId) ? (courseId[0] ?? '') : (courseId ?? '');
  return <FinalAssessmentScreen courseId={id} />;
}
