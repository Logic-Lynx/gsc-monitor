import type { DayRow } from './types';

// Search Console reports dates in Pacific Time, so "today" is PT, not local.
const PT = 'America/Los_Angeles';

/** YYYY-MM-DD for `now` in Pacific Time. */
export function todayPT(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function parse(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date: ${date}`);
  return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
}

function fmt(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return fmt(parse(date) + n * 86_400_000);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: string, b: string): number {
  return Math.round((parse(b) - parse(a)) / 86_400_000);
}

/** Inclusive list of dates from start to end. */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Days of history kept per site: enough for "last 28 days vs the 28 before". */
export const HISTORY_DAYS = 63;

/**
 * Range to request for the by-date query. Finalized data usually lags 2–3
 * days, so ask for a little more than HISTORY_DAYS and let the API return
 * what it has; the newest returned date becomes `dataThrough`.
 */
export function byDateRange(now: Date = new Date()): { startDate: string; endDate: string } {
  const endDate = todayPT(now);
  return { startDate: addDays(endDate, -(HISTORY_DAYS + 5)), endDate };
}

/** The two 7-day windows compared for top pages: current ends at dataThrough. */
export function pageWindows(dataThrough: string) {
  return {
    current: { startDate: addDays(dataThrough, -6), endDate: dataThrough },
    previous: { startDate: addDays(dataThrough, -13), endDate: addDays(dataThrough, -7) },
  };
}

/** 28-day window ending at dataThrough (index watch page selection). */
export function last28(dataThrough: string) {
  return { startDate: addDays(dataThrough, -27), endDate: dataThrough };
}

/** Latest date present in the rows, or null if there are none. */
export function latestDate(rows: { date: string }[]): string | null {
  let max: string | null = null;
  for (const r of rows) if (!max || r.date > max) max = r.date;
  return max;
}

/**
 * Returns exactly `count` consecutive days ending at dataThrough, oldest first.
 * Search Console omits days without impressions; those become zero rows.
 */
export function fillDays(rows: DayRow[], dataThrough: string, count = HISTORY_DAYS): DayRow[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  return dateRange(addDays(dataThrough, -(count - 1)), dataThrough).map(
    (date) => byDate.get(date) ?? { date, clicks: 0, impressions: 0, ctr: 0, position: 0 },
  );
}

/** "Oct 22" style label. */
export function shortDate(date: string): string {
  return new Date(parse(date)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "Wed, Oct 22, 2026" style label. */
export function longDate(date: string): string {
  return new Date(parse(date)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
