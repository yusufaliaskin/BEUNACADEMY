import React from 'react';
import { StudioScreen } from '@/features/studio/ui/StudioScreen';
import { useStudioWorkspace } from '@/providers/StudioWorkspaceContext';

export default function StudioCoursesRoute() {
  const { accountId, role } = useStudioWorkspace();
  return <StudioScreen accountId={accountId} role={role} />;
}
