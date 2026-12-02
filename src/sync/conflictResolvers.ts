import type {
  BookmarkItem,
  LearningNote,
  LessonProgressStatus,
  StudyPlanEvent,
  VideoCheckpoint,
} from '@/contracts/models';

export interface NoteConflictResolution {
  readonly kind: 'local_wins' | 'remote_wins' | 'conflict_copy';
  readonly primary: LearningNote;
  readonly conflictCopy: LearningNote | null;
}

/**
 * Notes conflict rule (`06_DATABASE.md`):
 * - Newer local revision is never silently lost.
 * - Equal revision with divergent body produces an explicit conflict copy.
 * - Tombstone (`deletedAt`) is preserved when revision is newer or equal.
 */
export function resolveNoteConflict(
  local: LearningNote,
  remote: LearningNote,
): NoteConflictResolution {
  if (local.revision > remote.revision) {
    return { kind: 'local_wins', primary: local, conflictCopy: null };
  }
  if (remote.revision > local.revision && local.updatedAt <= remote.updatedAt) {
    return { kind: 'remote_wins', primary: remote, conflictCopy: null };
  }
  if (local.body === remote.body && local.deletedAt === remote.deletedAt) {
    return {
      kind: local.updatedAt >= remote.updatedAt ? 'local_wins' : 'remote_wins',
      primary: local.updatedAt >= remote.updatedAt ? local : remote,
      conflictCopy: null,
    };
  }
  const conflictCopy: LearningNote = {
    ...remote,
    id: `${remote.id}__conflict_${remote.revision}`,
    revision: remote.revision,
  };
  return {
    kind: 'conflict_copy',
    primary: local,
    conflictCopy,
  };
}

export interface PartialNotesReconcileResult {
  readonly merged: readonly LearningNote[];
  readonly conflicts: readonly NoteConflictResolution[];
}

/**
 * Partial server batch response updates/reconciles returned notes
 * and NEVER deletes unseen local notes or tombstones.
 */
export function reconcilePartialNotesBatch(
  localNotes: readonly LearningNote[],
  serverNotes: readonly LearningNote[],
): PartialNotesReconcileResult {
  const byId = new Map<string, LearningNote>();
  for (const note of localNotes) {
    byId.set(note.id, note);
  }

  const conflicts: NoteConflictResolution[] = [];
  for (const remote of serverNotes) {
    const existing = byId.get(remote.id);
    if (!existing) {
      byId.set(remote.id, remote);
      continue;
    }
    const resolved = resolveNoteConflict(existing, remote);
    byId.set(resolved.primary.id, resolved.primary);
    if (resolved.conflictCopy) {
      byId.set(resolved.conflictCopy.id, resolved.conflictCopy);
      conflicts.push(resolved);
    }
  }

  return {
    merged: Array.from(byId.values()),
    conflicts,
  };
}

export interface CalendarConflictResolution {
  readonly kind: 'local_wins' | 'remote_wins' | 'conflict_surfaced';
  readonly winner: StudyPlanEvent;
  readonly conflictingEvent: StudyPlanEvent | null;
}

/**
 * Calendar conflict rule: versioned edit/delete with timezone awareness;
 * divergent concurrent edits surface conflict rather than silently dropping local work.
 */
export function resolveCalendarConflict(
  local: StudyPlanEvent,
  remote: StudyPlanEvent,
): CalendarConflictResolution {
  if (local.revision > remote.revision) {
    return { kind: 'local_wins', winner: local, conflictingEvent: null };
  }
  if (remote.revision > local.revision && local.updatedAt <= remote.updatedAt) {
    return { kind: 'remote_wins', winner: remote, conflictingEvent: null };
  }
  if (
    local.startsAtUtc === remote.startsAtUtc &&
    local.timezone === remote.timezone &&
    local.title === remote.title &&
    local.deletedAt === remote.deletedAt
  ) {
    return { kind: 'remote_wins', winner: remote, conflictingEvent: null };
  }
  return {
    kind: 'conflict_surfaced',
    winner: local,
    conflictingEvent: remote,
  };
}

/**
 * Video checkpoint rule: higher revision wins; backward seek is legitimate on newer revision.
 */
export function resolveVideoPosition(
  local: VideoCheckpoint,
  remote: VideoCheckpoint,
): VideoCheckpoint {
  if (local.revision !== remote.revision) {
    return local.revision > remote.revision ? local : remote;
  }
  return local.updatedAt >= remote.updatedAt ? local : remote;
}

/**
 * Bookmark rule: desired-state reconciliation by revision.
 */
export function resolveBookmarkState(
  local: BookmarkItem,
  remote: BookmarkItem,
): BookmarkItem {
  if (local.revision !== remote.revision) {
    return local.revision > remote.revision ? local : remote;
  }
  return local.updatedAt >= remote.updatedAt ? local : remote;
}

const COMPLETION_RANK: Readonly<Record<LessonProgressStatus, number>> = {
  not_started: 0,
  in_progress: 1,
  completed: 2,
};

/**
 * Lesson completion rule: monotonic — never regresses from `completed`
 * without an explicit server reset.
 */
export function resolveLessonCompletion(
  local: LessonProgressStatus,
  remote: LessonProgressStatus,
): LessonProgressStatus {
  return COMPLETION_RANK[local] >= COMPLETION_RANK[remote] ? local : remote;
}
