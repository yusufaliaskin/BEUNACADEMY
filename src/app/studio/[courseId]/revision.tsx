import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CourseRevisionScreen } from '@/features/studio/ui/CourseRevisionScreen';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function CourseRevisionRoute() {
  const { courseId, revision } = useLocalSearchParams<{ courseId?: string; revision?: string }>();
  const { accountId, role } = useStudioWorkspace();
  const router = useRouter();
  const revisionNumber = Number(revision);
  const selectedRevision = Number.isSafeInteger(revisionNumber) && revisionNumber > 0 ? revisionNumber : undefined;
  return <CourseRevisionScreen key={`${accountId}/${courseId}/${revision}`} accountId={accountId}
    courseId={courseId ?? ''} revision={selectedRevision} admin={role === 'admin'}
    onBack={() => {
      if (router.canGoBack()) router.back();
      else router.replace('/studio');
    }} />;
}
