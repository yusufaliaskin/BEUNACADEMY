import { createContext, useContext } from 'react';
import type { UserId } from '@/contracts/models';

export const StudioWorkspaceContext = createContext<{
  readonly accountId: UserId;
  readonly role: 'instructor' | 'admin';
} | null>(null);

export function useStudioWorkspace() {
  const workspace = useContext(StudioWorkspaceContext);
  if (!workspace) throw new Error('Studio screens require an authorized workspace.');
  return workspace;
}
