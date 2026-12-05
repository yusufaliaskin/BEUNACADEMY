import { createContext, useContext } from 'react';

export interface CourseLikeState {
  readonly likedCourseIds: ReadonlySet<string>;
  readonly counts: Readonly<Record<string, number>>;
  readonly busyCourseIds: ReadonlySet<string>;
  readonly canLike: boolean;
  readonly toggleLike: (courseId: string) => void;
}

const CourseLikeContext = createContext<CourseLikeState | null>(null);

export const CourseLikeProviderContext = CourseLikeContext.Provider;

export function useCourseLikeState(courseId: string): {
  readonly liked: boolean;
  readonly count: number;
  readonly busy: boolean;
  readonly canLike: boolean;
  readonly toggleLike: (() => void) | null;
} {
  const state = useContext(CourseLikeContext);
  if (!state) return { liked: false, count: 0, busy: false, canLike: false, toggleLike: null };
  return {
    liked: state.likedCourseIds.has(courseId),
    count: state.counts[courseId] ?? 0,
    busy: state.busyCourseIds.has(courseId),
    canLike: state.canLike,
    toggleLike: () => state.toggleLike(courseId),
  };
}
