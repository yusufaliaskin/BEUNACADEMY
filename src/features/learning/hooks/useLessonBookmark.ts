import { useCallback, useEffect, useState } from 'react';
import type { CourseId, LessonId, UserId } from '@/contracts/models';
import { isLessonBookmarked, setLessonBookmark } from '@/features/learning/data/lessonBookmarksRepository';

export function useLessonBookmark(accountId: UserId | null | undefined, lessonId: LessonId, courseId: CourseId) {
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void isLessonBookmarked(accountId, lessonId)
      .then((saved) => { if (active) setBookmarked(saved); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accountId, lessonId]);

  const toggleBookmark = useCallback(async () => {
    if (!accountId || bookmarkBusy) return;
    setBookmarkBusy(true);
    try {
      const next = !bookmarked;
      await setLessonBookmark({ userId: accountId, lessonId, courseId, saved: next });
      setBookmarked(next);
      return next;
    } catch {
      return bookmarked;
    } finally {
      setBookmarkBusy(false);
    }
  }, [accountId, bookmarkBusy, bookmarked, courseId, lessonId]);

  return { bookmarked, bookmarkBusy, toggleBookmark };
}
