import React from 'react';
import { InstructorStatisticsScreen } from '@/features/studio/ui/StudioWorkspaces';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function InstructorStatisticsRoute() {
  const { accountId } = useStudioWorkspace();
  return <InstructorStatisticsScreen accountId={accountId} />;
}
