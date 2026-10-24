import { dayChange } from './alerts';
import type { Alert, DayRow, SiteData, TopPage } from './types';

export type SiteSummary = {
  latestClicks: number;
  latestImpressions: number;
  changePct: number | null;
  spark: number[]; // clicks, last 28 days
  hasAlert: boolean;
};

export function summarize(siteUrl: string, data: SiteData | undefined, alerts: Alert[]): SiteSummary | null {
  if (!data || !data.dataThrough || !data.days.length) return null;
  const last = data.days[data.days.length - 1]!;
  const change = dayChange(data.days, data.dataThrough);
  return {
    latestClicks: last.clicks,
    latestImpressions: last.impressions,
    changePct: change?.changePct ?? null,
    spark: data.days.slice(-28).map((d) => d.clicks),
    hasAlert: alerts.some((a) => a.siteUrl === siteUrl && !a.seen),
  };
}

/** Compact number: 1234 -> "1,234", 45210 -> "45.2k". */
export function compact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return Math.round(n).toLocaleString('en-US');
}

/** Change label with sign and arrow: "▲ +12%", "▼ −8%", "0%". */
export function pctLabel(pct: number | null, digits = 0): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const r = Number(pct.toFixed(digits));
  if (r === 0) return '0%';
  return r > 0 ? `▲ +${r.toFixed(digits)}%` : `▼ −${Math.abs(r).toFixed(digits)}%`;
}

export function relativeTime(ts: number | undefined, now = Date.now()): string {
  if (!ts) return 'never';
  const m = Math.round((now - ts) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** First date of the trailing run of days at or below the alert threshold, if the latest day is one. */
export function dropWindowStart(days: DayRow[], baseline: number, thresholdPct: number): string | undefined {
  const limit = baseline * (1 - thresholdPct / 100);
  let start: string | undefined;
  for (let i = days.length - 1; i >= 0 && days[i]!.clicks <= limit; i--) start = days[i]!.date;
  return start;
}

/** Top 3 losing and top 2 gaining pages (last 7 days vs the 7 before). */
export function splitMovers(pages: TopPage[]) {
  const withDelta = pages.map((p) => ({ ...p, delta: p.clicks - p.prevClicks }));
  return {
    losers: withDelta.filter((p) => p.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3),
    gainers: withDelta.filter((p) => p.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 2),
  };
}
