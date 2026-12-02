import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { SaveStudyPlanInput, StudyPlanEvent } from '@/contracts/models';

const MIN_DURATION_MINUTES = 5;
const MAX_DURATION_MINUTES = 480;

/** Validates study plan creation/update fields (UTC instant, IANA timezone, duration 5..480). */
export function validateStudyPlanInput(input: SaveStudyPlanInput): Result<SaveStudyPlanInput> {
  if (!input.title.trim()) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'calendar.titleRequired',
        safeMessage: 'Çalışma planı başlığı zorunludur.',
        causeCode: 'CALENDAR_TITLE_EMPTY',
      }),
    );
  }

  if (!input.operationId.trim()) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'calendar.operationIdRequired',
        safeMessage: 'İşlem kimliği gereklidir.',
        causeCode: 'CALENDAR_OP_ID_EMPTY',
      }),
    );
  }

  const startsAtMs = Date.parse(input.startsAtUtc);
  if (Number.isNaN(startsAtMs)) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'calendar.invalidStartTime',
        safeMessage: 'Geçersiz başlangıç tarihi.',
        causeCode: 'CALENDAR_INVALID_START',
      }),
    );
  }

  if (
    !Number.isFinite(input.durationMinutes) ||
    input.durationMinutes < MIN_DURATION_MINUTES ||
    input.durationMinutes > MAX_DURATION_MINUTES
  ) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'calendar.invalidDuration',
        safeMessage: 'Çalışma süresi 5 ile 480 dakika arasında olmalıdır.',
        causeCode: 'CALENDAR_DURATION_BOUNDS',
      }),
    );
  }

  try {
    Intl.DateTimeFormat(undefined, { timeZone: input.timezone });
  } catch {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'calendar.invalidTimezone',
        safeMessage: 'Geçersiz saat dilimi.',
        causeCode: 'CALENDAR_INVALID_TIMEZONE',
      }),
    );
  }

  return ok({
    ...input,
    title: input.title.trim(),
  });
}

/**
 * Merges a partial server date-range response (`[fromUtc, toUtc]`) into local study plans.
 * Never deletes local plans that fall outside the queried range or have higher local revisions.
 */
export function mergePartialStudyPlans(
  localPlans: readonly StudyPlanEvent[],
  remotePlans: readonly StudyPlanEvent[],
  fromUtc: string,
  toUtc: string,
): StudyPlanEvent[] {
  const fromMs = Date.parse(fromUtc);
  const toMs = Date.parse(toUtc);
  const remoteById = new Map(remotePlans.map((p) => [p.id, p]));
  const result = new Map<string, StudyPlanEvent>();

  for (const local of localPlans) {
    const startMs = Date.parse(local.startsAtUtc);
    const inRange = !Number.isNaN(fromMs) && !Number.isNaN(toMs) && startMs >= fromMs && startMs <= toMs;
    const remote = remoteById.get(local.id);

    if (remote) {
      result.set(local.id, local.revision > remote.revision ? local : remote);
    } else if (!inRange) {
      // Preserve out-of-range local records
      result.set(local.id, local);
    } else {
      // Preserve unseen local records within range if not tombstoned by server
      result.set(local.id, local);
    }
  }

  for (const remote of remotePlans) {
    if (!result.has(remote.id) && remote.deletedAt === null) {
      result.set(remote.id, remote);
    }
  }

  return Array.from(result.values())
    .filter((p) => p.deletedAt === null)
    .sort((a, b) => a.startsAtUtc.localeCompare(b.startsAtUtc));
}
