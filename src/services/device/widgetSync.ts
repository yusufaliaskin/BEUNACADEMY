import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { PaginatedResult } from '@/contracts/models';
import type { LearnerCourseEntry } from '@/features/courses/data/supabaseCatalogRepository';
import { getStudyProgress } from '@/features/learning/data/studySessionRepository';
import {
  clearWidgetSnapshot,
  publishWidgetSnapshot,
  widgetsAvailable,
  type WidgetSnapshot,
} from '../../../modules/beun-widgets/src';

let snapshotRevision = 0;
let snapshotAccountId: string | null = null;

function collectEntries(
  queryClient: QueryClient,
  accountId: string,
): LearnerCourseEntry[] {
  const queries = queryClient.getQueriesData<InfiniteData<PaginatedResult<LearnerCourseEntry>>>({
    queryKey: ['account', accountId, 'learner-courses'],
  });
  const entries = new Map<string, LearnerCourseEntry>();
  for (const [, data] of queries) {
    for (const page of data?.pages ?? []) {
      for (const entry of page.items) {
        const previous = entries.get(entry.course.id);
        if (!previous || (entry.progress.lastActivityAt ?? '') > (previous.progress.lastActivityAt ?? '')) {
          entries.set(entry.course.id, entry);
        }
      }
    }
  }
  return [...entries.values()];
}

export async function syncWidgetSnapshot(
  queryClient: QueryClient,
  accountId: string | null,
  signal?: AbortSignal,
): Promise<void> {
  if (!widgetsAvailable() || signal?.aborted) return;
  if (!accountId) {
    clearWidgetsForSignedOut();
    return;
  }
  if (snapshotAccountId !== accountId) {
    clearWidgetsForSignedOut();
    snapshotAccountId = accountId;
  }
  const revision = ++snapshotRevision;

  const entries = collectEntries(queryClient, accountId);
  if (entries.length === 0) {
    // No cached account data yet; the widget shows its real signed-in empty state.
    publishWidgetSnapshot({
      authed: true,
      courseId: null,
      courseTitle: null,
      lessonId: null,
      lessonTitle: null,
      progressPercent: 0,
      activeCourses: 0,
      completedLessons: 0,
      dailyGoalMinutes: 0,
      todayMinutes: 0,
    });
    return;
  }

  const ordered = [...entries].sort((a, b) => {
    const aTime = a.progress.lastActivityAt ?? '';
    const bTime = b.progress.lastActivityAt ?? '';
    return bTime.localeCompare(aTime);
  });
  const current = ordered[0]!;
  const activeCourses = entries.filter((entry) => !entry.progress.completedAt).length;
  const completedLessons = entries.reduce((sum, entry) => sum + entry.progress.completedLessons, 0);

  let dailyGoalMinutes = 0;
  let todayMinutes = 0;
  try {
    const study = await getStudyProgress(accountId);
    dailyGoalMinutes = study.dailyGoalMinutes;
    todayMinutes = study.todayMinutes;
  } catch {
    // Offline: the widget falls back to its goal-unknown state.
  }
  if (revision !== snapshotRevision || signal?.aborted) return;

  const snapshot: WidgetSnapshot = {
    authed: true,
    courseId: current.course.id,
    courseTitle: current.course.title,
    lessonId: current.progress.lastLessonId,
    lessonTitle: current.lastLessonTitle,
    progressPercent: Math.round(current.progress.percent),
    activeCourses,
    completedLessons,
    dailyGoalMinutes,
    todayMinutes,
  };
  publishWidgetSnapshot(snapshot);
}

export function clearWidgetsForSignedOut(): void {
  snapshotRevision += 1;
  snapshotAccountId = null;
  clearWidgetSnapshot();
}

export { requestWidgetPin, widgetsAvailable } from '../../../modules/beun-widgets/src';
export type { WidgetKind } from '../../../modules/beun-widgets/src';
