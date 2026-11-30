import { authFetch } from './auth';
import type { Breakdown, DayRow, Site, SitemapInfo, TopPage } from './types';

const WEBMASTERS = 'https://www.googleapis.com/webmasters/v3';
const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

export class GscError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GscError';
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = res.statusText || `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // non-JSON error body
    }
    throw new GscError(res.status, message);
  }
  return (await res.json()) as T;
}

/** "sc-domain:example.com" -> "example.com"; "https://example.com/" -> "example.com". */
export function siteLabel(siteUrl: string): string {
  if (siteUrl.startsWith('sc-domain:')) return siteUrl.slice('sc-domain:'.length);
  try {
    const u = new URL(siteUrl);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return u.host + path;
  } catch {
    return siteUrl;
  }
}

export function searchConsoleUrl(siteUrl: string): string {
  return `https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(siteUrl)}`;
}

type SitesResponse = { siteEntry?: { siteUrl: string; permissionLevel: string }[] };

/** All properties the user can see, verified ones first, then alphabetical. */
export async function listSites(): Promise<Omit<Site, 'tracked'>[]> {
  const data = await json<SitesResponse>(await authFetch(`${WEBMASTERS}/sites`));
  return (data.siteEntry ?? [])
    .filter((s) => s.permissionLevel !== 'siteUnverifiedUser')
    .map((s) => ({ siteUrl: s.siteUrl, label: siteLabel(s.siteUrl), permission: s.permissionLevel }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

type AnalyticsRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
type AnalyticsResponse = { rows?: AnalyticsRow[] };

export type DataState = 'final' | 'all';

async function searchAnalytics(siteUrl: string, body: Record<string, unknown>): Promise<AnalyticsRow[]> {
  const url = `${WEBMASTERS}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const res = await authFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await json<AnalyticsResponse>(res)).rows ?? [];
}

/** Daily totals. Defaults to finalized data only (dataState "final"). */
export async function queryByDate(
  siteUrl: string,
  startDate: string,
  endDate: string,
  dataState: DataState = 'final',
): Promise<DayRow[]> {
  const rows = await searchAnalytics(siteUrl, { startDate, endDate, dimensions: ['date'], dataState, rowLimit: 500 });
  return rows
    .map((r) => ({ date: r.keys?.[0] ?? '', clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }))
    .filter((r) => r.date)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Clicks per page in a date range, highest first. */
export async function queryByPage(
  siteUrl: string,
  startDate: string,
  endDate: string,
  rowLimit = 250,
): Promise<{ page: string; clicks: number }[]> {
  const rows = await searchAnalytics(siteUrl, { startDate, endDate, dimensions: ['page'], dataState: 'final', rowLimit });
  return rows.map((r) => ({ page: r.keys?.[0] ?? '', clicks: r.clicks })).filter((r) => r.page);
}

/** Joins the current and previous window into one list, keeping the `limit` biggest pages. */
export function mergeTopPages(
  current: { page: string; clicks: number }[],
  previous: { page: string; clicks: number }[],
  limit = 200,
): TopPage[] {
  const map = new Map<string, TopPage>();
  for (const r of current) map.set(r.page, { page: r.page, clicks: r.clicks, prevClicks: 0 });
  for (const r of previous) {
    const e = map.get(r.page);
    if (e) e.prevClicks = r.clicks;
    else map.set(r.page, { page: r.page, clicks: 0, prevClicks: r.clicks });
  }
  return [...map.values()]
    .sort((a, b) => Math.max(b.clicks, b.prevClicks) - Math.max(a.clicks, a.prevClicks))
    .slice(0, limit);
}

/** Totals per query, country or device in a date range, highest clicks first. */
export async function queryBreakdown(
  siteUrl: string,
  dimension: 'query' | 'country' | 'device',
  startDate: string,
  endDate: string,
  rowLimit = 50,
): Promise<Breakdown[]> {
  const rows = await searchAnalytics(siteUrl, { startDate, endDate, dimensions: [dimension], dataState: 'final', rowLimit });
  return rows
    .map((r) => ({ key: r.keys?.[0] ?? '', clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }))
    .filter((r) => r.key);
}

type SitemapsResponse = {
  sitemap?: {
    path: string;
    lastSubmitted?: string;
    lastDownloaded?: string;
    isPending?: boolean;
    isSitemapsIndex?: boolean;
    errors?: string | number;
    warnings?: string | number;
    contents?: { submitted?: string | number }[];
  }[];
};

/** Sitemaps submitted for the property (errors/warnings come back as int64 strings). */
export async function listSitemaps(siteUrl: string): Promise<SitemapInfo[]> {
  const data = await json<SitemapsResponse>(await authFetch(`${WEBMASTERS}/sites/${encodeURIComponent(siteUrl)}/sitemaps`));
  return (data.sitemap ?? []).map((s) => ({
    path: s.path,
    lastSubmitted: s.lastSubmitted,
    lastDownloaded: s.lastDownloaded,
    isPending: !!s.isPending,
    isIndex: !!s.isSitemapsIndex,
    errors: Number(s.errors ?? 0),
    warnings: Number(s.warnings ?? 0),
    submitted: (s.contents ?? []).reduce((a, c) => a + Number(c.submitted ?? 0), 0),
  }));
}

type InspectResponse = {
  inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string } };
};

/** URL Inspection: index verdict (PASS / NEUTRAL / FAIL / PARTIAL ...) for one URL. */
export async function inspectUrl(siteUrl: string, inspectionUrl: string): Promise<{ verdict: string; coverageState?: string }> {
  const res = await authFetch(INSPECT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inspectionUrl, siteUrl, languageCode: 'en-US' }),
  });
  const data = await json<InspectResponse>(res);
  const r = data.inspectionResult?.indexStatusResult;
  return { verdict: r?.verdict ?? 'VERDICT_UNSPECIFIED', coverageState: r?.coverageState };
}
