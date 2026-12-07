import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as ExpoRouter from 'expo-router';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import {
  getStudyProgress,
  recordStudyMinutes,
  type StudyProgress,
} from '@/features/learning/data/studySessionRepository';

const routerFocusEffect = (ExpoRouter as unknown as {
  useFocusEffect?: (effect: () => void | (() => void)) => void;
}).useFocusEffect;

const FLUSH_THRESHOLD_MINUTES = 5;
const MAX_BATCH_MINUTES = 60;

interface StudySessionTrackerOptions {
  readonly lessonId: string | null;
  readonly enabled?: boolean;
}

/**
 * Counts only focused, foreground lesson time. One-second ticks are accumulated
 * client-side and persisted as whole minutes through the idempotent RPC; the
 * same operation id is reused after a failed flush so retries cannot double count.
 */
export function useStudySessionTracker({ lessonId, enabled = true }: StudySessionTrackerOptions) {
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const userId = canAccessPersonalData ? accountId : null;
  const [focused, setFocused] = useState(!routerFocusEffect);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [progress, setProgress] = useState<StudyProgress | null>(null);
  const secondsRef = useRef(0);
  const pendingRef = useRef(0);
  const sequenceRef = useRef(0);
  const flushBusyRef = useRef(false);
  const lessonRef = useRef(lessonId);
  const sessionToken = useId();

  useEffect(() => {
    lessonRef.current = lessonId;
  }, [lessonId]);

  const focusEffect = useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []);

  if (routerFocusEffect) {
    routerFocusEffect(focusEffect);
  }

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      setAppActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getStudyProgress(userId)
      .then((value) => {
        if (active) setProgress(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId]);

  const flush = useCallback(async () => {
    if (!userId || flushBusyRef.current) return;
    const pending = pendingRef.current;
    if (pending < 1) return;
    flushBusyRef.current = true;
    const batch = Math.min(MAX_BATCH_MINUTES, pending);
    const operationId = `study:${userId}:${sessionToken}:${sequenceRef.current}`;
    try {
      const result = await recordStudyMinutes(batch, operationId, lessonRef.current);
      if (result) {
        pendingRef.current -= batch;
        sequenceRef.current += 1;
        setProgress(result);
      }
    } catch {
      // Keep the pending minutes and the same operation id for the next retry.
    } finally {
      flushBusyRef.current = false;
    }
  }, [userId, sessionToken]);

  const active = Boolean(userId) && enabled && focused && appActive;

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      secondsRef.current += 1;
      if (secondsRef.current < 60) return;
      secondsRef.current -= 60;
      pendingRef.current += 1;
      if (pendingRef.current >= FLUSH_THRESHOLD_MINUTES) void flush();
    }, 1000);
    return () => {
      clearInterval(timer);
      void flush();
    };
  }, [active, flush]);

  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flush();
    });
    return () => subscription.remove();
  }, [flush, userId]);

  return { progress, active };
}
