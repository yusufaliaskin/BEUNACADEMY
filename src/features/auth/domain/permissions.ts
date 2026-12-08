import type { UserRole } from '@/contracts/models';

/**
 * Capability families shared by UI guards and server contracts.
 * The database remains the authority; this map only keeps client surfaces honest.
 */
export type Capability =
  | 'learning.read'
  | 'learning.enroll'
  | 'learning.progress.write'
  | 'content.create'
  | 'content.edit.assigned'
  | 'content.submit_review'
  | 'content.publish'
  | 'media.upload.assigned'
  | 'analytics.course.read'
  | 'instructor.manage'
  | 'user.manage'
  | 'platform.manage'
  | 'audit.read';

const USER_CAPABILITIES: readonly Capability[] = [
  'learning.read',
  'learning.enroll',
  'learning.progress.write',
];

const INSTRUCTOR_CAPABILITIES: readonly Capability[] = [
  ...USER_CAPABILITIES,
  'content.create',
  'content.edit.assigned',
  'content.submit_review',
  'media.upload.assigned',
  'analytics.course.read',
];

const ADMIN_CAPABILITIES: readonly Capability[] = [
  ...INSTRUCTOR_CAPABILITIES,
  'content.publish',
  'instructor.manage',
  'user.manage',
  'platform.manage',
  'audit.read',
];

export const ROLE_CAPABILITIES: Record<UserRole, readonly Capability[]> = {
  user: USER_CAPABILITIES,
  instructor: INSTRUCTOR_CAPABILITIES,
  admin: ADMIN_CAPABILITIES,
};

export function hasCapability(role: UserRole | null | undefined, capability: Capability): boolean {
  return Boolean(role && ROLE_CAPABILITIES[role].includes(capability));
}

export function canAccessStudio(role: UserRole | null | undefined): boolean {
  return hasCapability(role, 'content.create') || hasCapability(role, 'instructor.manage');
}

/** Default workspace after sign-in; backend-resolved role decides, never user input. */
export function resolveWorkspaceRoute(role: UserRole | null | undefined): '/(tabs)/home' | '/studio' {
  return canAccessStudio(role) ? '/studio' : '/(tabs)/home';
}
