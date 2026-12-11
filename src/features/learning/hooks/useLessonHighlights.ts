import { useCallback, useEffect, useState } from 'react';
import type { LessonId, UserId } from '@/contracts/models';
import {
  addLessonHighlight,
  deleteLessonHighlight,
  listLessonHighlights,
  type LessonHighlight,
} from '@/features/learning/data/lessonHighlightsRepository';
import type { ExtendedLessonBlock } from '@/features/learning/ui/LessonBlockRenderer';

function highlightSnippet(block: ExtendedLessonBlock): string {
  const value = block as unknown as Record<string, unknown>;
  for (const key of ['text', 'title', 'prompt']) {
    if (typeof value[key] === 'string' && (value[key] as string).trim()) return (value[key] as string).slice(0, 400);
  }
  if (Array.isArray(value.points)) {
    return value.points.filter((item): item is string => typeof item === 'string').join(' · ').slice(0, 400);
  }
  if (Array.isArray(value.headers) && Array.isArray(value.rows)) {
    return [...value.headers, ...value.rows.flat()].filter((item): item is string => typeof item === 'string').join(' | ').slice(0, 400);
  }
  return 'Ders içeriği';
}

export function useLessonHighlights(accountId: UserId | null | undefined, lessonId: LessonId) {
  const [highlights, setHighlights] = useState<LessonHighlight[]>([]);
  const [highlightBusy, setHighlightBusy] = useState(false);

  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void listLessonHighlights(accountId, lessonId)
      .then((items) => { if (active) setHighlights(items); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accountId, lessonId]);

  const saveHighlight = useCallback(async (block: ExtendedLessonBlock): Promise<string> => {
    if (!accountId || highlightBusy) return 'Vurgu kaydedilemedi.';
    setHighlightBusy(true);
    try {
      const snippet = highlightSnippet(block);
      await addLessonHighlight({ userId: accountId, lessonId, blockId: block.id, snippet });
      setHighlights(await listLessonHighlights(accountId, lessonId));
      return 'İçerik vurgulandı.';
    } catch {
      return 'Vurgu kaydedilemedi.';
    } finally {
      setHighlightBusy(false);
    }
  }, [accountId, highlightBusy, lessonId]);

  const removeHighlight = useCallback(async (highlight: LessonHighlight) => {
    if (!accountId) return;
    await deleteLessonHighlight(accountId, highlight.id).catch(() => undefined);
    setHighlights(await listLessonHighlights(accountId, lessonId).catch(() => []));
  }, [accountId, lessonId]);

  return { highlights, highlightBusy, saveHighlight, removeHighlight };
}
