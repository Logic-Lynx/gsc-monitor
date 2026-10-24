import { addDays } from './dates';
import type { Alert, DayRow, IndexState, Settings } from './types';

export type DayChange = {
  latest: number;
  baseline: number; // average of the 7 days before dataThrough
  changePct: number | null; // null when the baseline is 0
};

/** Clicks on dataThrough vs the average of the 7 days before it. */
export function dayChange(days: DayRow[], dataThrough: string, metric: 'clicks' | 'impressions' | 'ctr' | 'position' = 'clicks'): DayChange | null {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const latestRow = byDate.get(dataThrough);
  if (!latestRow) return null;
  const prev: number[] = [];
  for (let i = 1; i <= 7; i++) {
    const row = byDate.get(addDays(dataThrough, -i));
    if (!row) return null; // not enough history for a fair baseline
    prev.push(row[metric]);
  }
  const baseline = prev.reduce((a, b) => a + b, 0) / 7;
  const latest = latestRow[metric];
  return { latest, baseline, changePct: baseline === 0 ? null : ((latest - baseline) / baseline) * 100 };
}

export function dropAlertId(siteUrl: string, date: string) {
  return `drop|${siteUrl}|${date}`;
}
export function gainAlertId(siteUrl: string, date: string) {
  return `gain|${siteUrl}|${date}`;
}
export function deindexAlertId(siteUrl: string, page: string, date: string) {
  return `deindex|${siteUrl}|${page}|${date}`;
}

type EvalInput = {
  siteUrl: string;
  label: string;
  days: DayRow[];
  dataThrough: string;
  settings: Pick<Settings, 'dropThresholdPct' | 'minDailyClicks'>;
  existing: Alert[];
  now?: number;
};

/**
 * Drop alert, as specified in PLAN.md:
 * fire when latest-day clicks are at least dropThresholdPct below the 7-day
 * average, the baseline is at least minDailyClicks, and no drop alert exists
 * yet for this site + date.
 */
export function evaluateDrop(input: EvalInput): Alert | null {
  const { siteUrl, label, days, dataThrough, settings, existing } = input;
  const c = dayChange(days, dataThrough);
  if (!c || c.changePct === null) return null; // zero baseline: nothing to compare against
  if (c.baseline < settings.minDailyClicks) return null;
  if (c.changePct > -settings.dropThresholdPct) return null;
  const id = dropAlertId(siteUrl, dataThrough);
  if (existing.some((a) => a.id === id)) return null;
  return {
    id,
    siteUrl,
    kind: 'drop',
    date: dataThrough,
    message: `${label} clicks down ${Math.round(-c.changePct)}% — ${fmtNum(c.latest)} vs ${fmtNum(c.baseline)} 7-day avg`,
    seen: false,
    createdAt: input.now ?? Date.now(),
  };
}

/** Mirror of evaluateDrop for unusual gains (same threshold and minimum). */
export function evaluateGain(input: EvalInput): Alert | null {
  const { siteUrl, label, days, dataThrough, settings, existing } = input;
  const c = dayChange(days, dataThrough);
  if (!c || c.changePct === null) return null;
  if (c.baseline < settings.minDailyClicks) return null;
  if (c.changePct < settings.dropThresholdPct) return null;
  const id = gainAlertId(siteUrl, dataThrough);
  if (existing.some((a) => a.id === id)) return null;
  return {
    id,
    siteUrl,
    kind: 'gain',
    date: dataThrough,
    message: `${label} clicks up ${Math.round(c.changePct)}% — ${fmtNum(c.latest)} vs ${fmtNum(c.baseline)} 7-day avg`,
    seen: false,
    createdAt: input.now ?? Date.now(),
  };
}

export type InspectionResult = { page: string; verdict: string; coverageState?: string };

/**
 * De-index alerts: a page that was PASS (indexed) at its previous check and is
 * now anything else. Pages seen for the first time never alert.
 */
export function evaluateDeindex(args: {
  siteUrl: string;
  label: string;
  previous: IndexState;
  results: InspectionResult[];
  date: string;
  existing: Alert[];
  now?: number;
}): Alert[] {
  const out: Alert[] = [];
  for (const r of args.results) {
    const prev = args.previous[r.page];
    if (!prev || prev.verdict !== 'PASS' || r.verdict === 'PASS') continue;
    const id = deindexAlertId(args.siteUrl, r.page, args.date);
    if (args.existing.some((a) => a.id === id) || out.some((a) => a.id === id)) continue;
    out.push({
      id,
      siteUrl: args.siteUrl,
      kind: 'deindex',
      date: args.date,
      message: `${args.label}: ${shortPath(r.page)} is no longer indexed — ${r.coverageState || r.verdict}`,
      seen: false,
      createdAt: args.now ?? Date.now(),
    });
  }
  return out;
}

/** Keeps alerts from the last `days` days (by createdAt), newest first, max 500. */
export function pruneAlerts(alerts: Alert[], now = Date.now(), days = 60): Alert[] {
  const cutoff = now - days * 86_400_000;
  return alerts
    .filter((a) => (a.createdAt ?? now) >= cutoff)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, 500);
}

export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function shortPath(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || '/';
  } catch {
    return url;
  }
}
