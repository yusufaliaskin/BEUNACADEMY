import { requireOptionalNativeModule } from 'expo-modules-core';

export type WidgetKind = 'continue' | 'stats' | 'daily' | 'quick';

export interface WidgetSnapshot {
  readonly authed: boolean;
  readonly courseId: string | null;
  readonly courseTitle: string | null;
  readonly lessonId: string | null;
  readonly lessonTitle: string | null;
  readonly progressPercent: number;
  readonly activeCourses: number;
  readonly completedLessons: number;
  readonly dailyGoalMinutes: number;
  readonly todayMinutes: number;
}

interface NativeWidgetsModule {
  isSupported(): boolean;
  setSnapshot(json: string): boolean;
  clear(): boolean;
  requestPin(kind: string): boolean;
}

const nativeWidgets = requireOptionalNativeModule<NativeWidgetsModule>('BeunWidgets');

export function widgetsAvailable(): boolean {
  try {
    return nativeWidgets?.isSupported() === true;
  } catch {
    return false;
  }
}

export function publishWidgetSnapshot(snapshot: WidgetSnapshot): boolean {
  if (!widgetsAvailable()) return false;
  try {
    return nativeWidgets?.setSnapshot(JSON.stringify(snapshot)) === true;
  } catch {
    return false;
  }
}

export function clearWidgetSnapshot(): void {
  if (!widgetsAvailable()) return;
  try {
    nativeWidgets?.clear();
  } catch {
    // Widget refresh is best effort.
  }
}

export function requestWidgetPin(kind: WidgetKind): boolean {
  if (!widgetsAvailable()) return false;
  try {
    return nativeWidgets?.requestPin(kind) === true;
  } catch {
    return false;
  }
}
