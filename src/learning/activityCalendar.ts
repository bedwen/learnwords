import { ActivityDay } from '../types';
import { normalizeTimestamp } from '../storage/smartMerge';

export const DEFAULT_TIME_ZONE = 'UTC';
const MAX_TIME_ZONE_LENGTH = 100;
const FULL_WEEKS_IN_CALENDAR = 13;
const TRAILING_WINDOW_DAYS = 90;

export interface ActivityCalendarInput {
  reviewTimestamps: readonly (string | number | null | undefined)[];
  wordCreatedTimestamps: readonly (string | number | null | undefined)[];
  now?: Date | string | number;
  timeZone?: string | null;
}

export interface ActivityCalendarResult {
  timeZone: string;
  activityDays: ActivityDay[];
  activeDaysLast90: number;
  totalContributionsLast90: number;
  currentStreak: number;
}

/**
 * Validates an IANA timezone string using native Intl.DateTimeFormat,
 * falling back strictly to 'UTC' for missing, non-string, or unrecognized values.
 */
export function normalizeTimeZone(timeZone?: unknown): string {
  if (typeof timeZone !== 'string') {
    return DEFAULT_TIME_ZONE;
  }

  const trimmed = timeZone.trim();
  if (!trimmed || trimmed.length > MAX_TIME_ZONE_LENGTH) {
    return DEFAULT_TIME_ZONE;
  }

  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: trimmed });
    return trimmed;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/**
 * Resolves the browser or WebView IANA timezone, falling back safely to 'UTC'.
 */
export function getClientTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimeZone(resolved);
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function createDateKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function resolveNowMs(now?: Date | string | number): number {
  if (now instanceof Date) {
    const ms = now.getTime();
    return Number.isFinite(ms) ? ms : Date.now();
  }
  if (now !== undefined) {
    const ms = normalizeTimestamp(now);
    if (Number.isFinite(ms) && ms > 0) {
      return ms;
    }
  }
  return Date.now();
}

/**
 * Builds the 13-week + current-week local activity calendar and streak metrics
 * for an IANA timezone using a single reused Intl.DateTimeFormat instance.
 */
export function buildActivityCalendar(input: ActivityCalendarInput): ActivityCalendarResult {
  const timeZone = normalizeTimeZone(input.timeZone);
  const dateFormatter = createDateKeyFormatter(timeZone);

  const reviewsMap = new Map<string, number>();
  for (const rawTimestamp of input.reviewTimestamps) {
    const ms = normalizeTimestamp(rawTimestamp);
    if (ms > 0) {
      const dateKey = dateFormatter.format(new Date(ms));
      reviewsMap.set(dateKey, (reviewsMap.get(dateKey) || 0) + 1);
    }
  }

  const wordsMap = new Map<string, number>();
  for (const rawTimestamp of input.wordCreatedTimestamps) {
    const ms = normalizeTimestamp(rawTimestamp);
    if (ms > 0) {
      const dateKey = dateFormatter.format(new Date(ms));
      wordsMap.set(dateKey, (wordsMap.get(dateKey) || 0) + 1);
    }
  }

  const nowMs = resolveNowMs(input.now);
  const todayDateStr = dateFormatter.format(new Date(nowMs));
  const [year, month, day] = todayDateStr.split('-').map(Number);

  // Pure Gregorian calendar weekday and date stepping avoids 23h/25h DST drift.
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const totalDays = FULL_WEEKS_IN_CALENDAR * 7 + dayOfWeek + 1;

  const activityDays: ActivityDay[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const calendarDate = new Date(Date.UTC(year, month - 1, day - i));
    const dateStr = calendarDate.toISOString().slice(0, 10);
    const reviews = reviewsMap.get(dateStr) || 0;
    const wordsAdded = wordsMap.get(dateStr) || 0;
    const count = reviews + wordsAdded;
    activityDays.push({
      date: dateStr,
      count,
      reviews,
      wordsAdded,
    });
  }

  const last90Days = activityDays.slice(-TRAILING_WINDOW_DAYS);
  const activeDaysLast90 = last90Days.filter((d) => d.count > 0).length;
  const totalContributionsLast90 = last90Days.reduce((acc, d) => acc + d.count, 0);

  let currentStreak = 0;
  const todayIndex = activityDays.length - 1;
  if (todayIndex >= 0) {
    let startIndex = -1;
    if (activityDays[todayIndex].count > 0) {
      startIndex = todayIndex;
    } else if (todayIndex > 0 && activityDays[todayIndex - 1].count > 0) {
      startIndex = todayIndex - 1;
    }

    if (startIndex >= 0) {
      for (let i = startIndex; i >= 0; i--) {
        if (activityDays[i].count > 0) {
          currentStreak++;
        } else {
          break;
        }
      }
    }
  }

  return {
    timeZone,
    activityDays,
    activeDaysLast90,
    totalContributionsLast90,
    currentStreak,
  };
}
