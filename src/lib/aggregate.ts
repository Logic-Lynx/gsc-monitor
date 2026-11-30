// Pure helpers that combine several sites' cached data for the dashboard.
import { addDays, dateRange } from './dates';
import type { Breakdown, DayRow, SiteData } from './types';

export type Totals = { clicks: number; impressions: number; ctr: number; position: number };

/** Sums days; CTR = clicks / impressions, position weighted by impressions. */
export function totals(days: DayRow[]): Totals {
  let clicks = 0;
  let impressions = 0;
  let posWeight = 0;
  for (const d of days) {
    clicks += d.clicks;
    impressions += d.impressions;
    posWeight += d.position * d.impressions;
  }
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? posWeight / impressions : 0 };
}

/** Last `n` days vs the `n` days before them (null when there is not enough history). */
export function rangeTotals(days: DayRow[], n: number): { cur: Totals; prev: Totals | null } {
  const cur = totals(days.slice(-n));
  const prevDays = days.slice(-2 * n, -n);
  return { cur, prev: prevDays.length === n ? totals(prevDays) : null };
}

export function pctChange(cur: number, prev: number | null | undefined): number | null {
  if (prev === null || prev === undefined || prev === 0) return null;
  return ((cur - prev) / prev) * 100;
}

/** Adds totals of several sites together (position weighted by impressions). */
export function sumTotals(list: Totals[]): Totals {
  let clicks = 0;
  let impressions = 0;
  let posWeight = 0;
  for (const t of list) {
    clicks += t.clicks;
    impressions += t.impressions;
    posWeight += t.position * t.impressions;
  }
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? posWeight / impressions : 0 };
}

/** Day-by-day sum across sites for the `n` days ending at the newest dataThrough. */
export function combinedDaily(datas: SiteData[], n: number): DayRow[] {
  const end = datas.reduce((max, d) => (d.dataThrough > max ? d.dataThrough : max), '');
  if (!end) return [];
  const byDate = new Map<string, DayRow[]>();
  for (const d of datas) for (const row of d.days) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  return dateRange(addDays(end, -(n - 1)), end).map((date) => {
    const t = totals(byDate.get(date) ?? []);
    return { date, clicks: t.clicks, impressions: t.impressions, ctr: t.ctr, position: t.position };
  });
}

/** Merges breakdowns of several sites by key (countries, devices). */
export function mergeBreakdowns(lists: (Breakdown[] | undefined)[]): Breakdown[] {
  const map = new Map<string, { clicks: number; impressions: number; posWeight: number }>();
  for (const list of lists) {
    for (const r of list ?? []) {
      const e = map.get(r.key) ?? { clicks: 0, impressions: 0, posWeight: 0 };
      e.clicks += r.clicks;
      e.impressions += r.impressions;
      e.posWeight += r.position * r.impressions;
      map.set(r.key, e);
    }
  }
  return [...map.entries()]
    .map(([key, e]) => ({
      key,
      clicks: e.clicks,
      impressions: e.impressions,
      ctr: e.impressions ? e.clicks / e.impressions : 0,
      position: e.impressions ? e.posWeight / e.impressions : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

/** Rows from many sites, tagged with their site, biggest first. */
export function topAcross<T extends { clicks: number }>(
  entries: { siteUrl: string; label: string; rows: T[] | undefined }[],
  limit: number,
): (T & { siteUrl: string; label: string })[] {
  return entries
    .flatMap((e) => (e.rows ?? []).map((r) => ({ ...r, siteUrl: e.siteUrl, label: e.label })))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, limit);
}

// Search Console reports countries as ISO 3166-1 alpha-3 codes (lowercase).
const ALPHA3_TO_2: Record<string, string> = {
  afg: 'AF', alb: 'AL', dza: 'DZ', arg: 'AR', arm: 'AM', aus: 'AU', aut: 'AT', aze: 'AZ', bhr: 'BH', bgd: 'BD', blr: 'BY', bel: 'BE',
  bol: 'BO', bih: 'BA', bra: 'BR', bgr: 'BG', khm: 'KH', cmr: 'CM', can: 'CA', chl: 'CL', chn: 'CN', col: 'CO', cri: 'CR', hrv: 'HR',
  cyp: 'CY', cze: 'CZ', dnk: 'DK', dom: 'DO', ecu: 'EC', egy: 'EG', slv: 'SV', est: 'EE', eth: 'ET', fin: 'FI', fra: 'FR', geo: 'GE',
  deu: 'DE', gha: 'GH', grc: 'GR', gtm: 'GT', hnd: 'HN', hkg: 'HK', hun: 'HU', isl: 'IS', ind: 'IN', idn: 'ID', irn: 'IR', irq: 'IQ',
  irl: 'IE', isr: 'IL', ita: 'IT', jam: 'JM', jpn: 'JP', jor: 'JO', kaz: 'KZ', ken: 'KE', kor: 'KR', kwt: 'KW', kgz: 'KG', lva: 'LV',
  lbn: 'LB', ltu: 'LT', lux: 'LU', mys: 'MY', mlt: 'MT', mex: 'MX', mda: 'MD', mng: 'MN', mar: 'MA', mmr: 'MM', npl: 'NP', nld: 'NL',
  nzl: 'NZ', nic: 'NI', nga: 'NG', mkd: 'MK', nor: 'NO', omn: 'OM', pak: 'PK', pan: 'PA', pry: 'PY', per: 'PE', phl: 'PH', pol: 'PL',
  prt: 'PT', pri: 'PR', qat: 'QA', rou: 'RO', rus: 'RU', sau: 'SA', sen: 'SN', srb: 'RS', sgp: 'SG', svk: 'SK', svn: 'SI', zaf: 'ZA',
  esp: 'ES', lka: 'LK', swe: 'SE', che: 'CH', twn: 'TW', tza: 'TZ', tha: 'TH', tun: 'TN', tur: 'TR', uga: 'UG', ukr: 'UA', are: 'AE',
  gbr: 'GB', usa: 'US', ury: 'UY', uzb: 'UZ', ven: 'VE', vnm: 'VN', yem: 'YE', zmb: 'ZM', zwe: 'ZW',
};

let regionNames: Intl.DisplayNames | undefined;
export function countryName(code: string): string {
  const a2 = ALPHA3_TO_2[code.toLowerCase()];
  if (!a2) return code.toUpperCase();
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(a2) ?? a2;
  } catch {
    return a2;
  }
}

export function deviceName(code: string): string {
  return code.charAt(0).toUpperCase() + code.slice(1).toLowerCase();
}
