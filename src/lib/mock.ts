// Sample data for design work and store screenshots: open popup.html?demo
// or detail.html?demo. Never used for real accounts.
import { addDays, fillDays, HISTORY_DAYS, todayPT } from './dates';
import { evaluateDrop } from './alerts';
import { DEFAULT_SETTINGS, type Schema } from './storage';
import type { DayRow, Site, SiteData } from './types';

const SITES: [string, number, number][] = [
  // siteUrl, typical daily clicks, last-day factor
  ['sc-domain:outdoorgearlab.example', 4200, 1.04],
  ['https://kitchenpicks.example/', 1830, 0.58],
  ['sc-domain:petsupplyhub.example', 960, 1.22],
  ['https://blog.travelnotes.example/', 410, 0.97],
  ['sc-domain:homegymreviews.example', 265, 0.91],
  ['https://localplumber.example/', 38, 1.1],
];

function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export function mockSchema(): Pick<Schema, 'sites' | 'siteData' | 'siteErrors' | 'alerts' | 'settings' | 'refreshStatus' | 'authStatus' | 'indexState' | 'indexRuns'> {
  const dataThrough = addDays(todayPT(), -3);
  const sites: Site[] = [];
  const siteData: Record<string, SiteData> = {};
  SITES.forEach(([siteUrl, base, factor], i) => {
    const r = rand(i + 7);
    const label = siteUrl.replace('sc-domain:', '').replace(/^https:\/\//, '').replace(/\/$/, '');
    sites.push({ siteUrl, label, tracked: true, permission: 'siteOwner' });
    const rows: DayRow[] = [];
    for (let d = HISTORY_DAYS - 1; d >= 0; d--) {
      const date = addDays(dataThrough, -d);
      const weekday = new Date(date).getUTCDay();
      const season = weekday === 0 || weekday === 6 ? 0.82 : 1;
      const trend = 1 + (i % 2 ? 0.004 : -0.002) * (HISTORY_DAYS - d); // some sites grow, some slide
      const clicks = Math.round(base * season * trend * (0.9 + r() * 0.2) * (d === 0 ? factor : 1));
      const impressions = Math.round(clicks * (18 + r() * 6));
      rows.push({ date, clicks, impressions, ctr: clicks / impressions, position: 8 + r() * 4 });
    }
    siteData[siteUrl] = {
      days: fillDays(rows, dataThrough),
      dataThrough,
      fetchedAt: Date.now() - 25 * 60_000,
      topPages: [
        { page: `https://${label}/best-picks-2026/`, clicks: Math.round(base * 1.9), prevClicks: Math.round(base * 2.6) },
        { page: `https://${label}/buying-guide/`, clicks: Math.round(base * 1.1), prevClicks: Math.round(base * 1.4) },
        { page: `https://${label}/reviews/top-10/`, clicks: Math.round(base * 0.7), prevClicks: Math.round(base * 0.8) },
        { page: `https://${label}/deals/`, clicks: Math.round(base * 0.9), prevClicks: Math.round(base * 0.5) },
        { page: `https://${label}/how-to-choose/`, clicks: Math.round(base * 0.6), prevClicks: Math.round(base * 0.45) },
      ],
      queries: ['best', 'review', 'vs', 'cheap', 'how to choose', 'near me', '2026', 'deals'].map((q, k) => {
        const clicks = Math.round(base * 3.2 * 0.62 ** k);
        const impressions = clicks * (14 + k * 6);
        return { key: `${label.split('.')[0]} ${q}`, clicks, impressions, ctr: clicks / impressions, position: 2.4 + k * 1.7 };
      }),
      countries: (
        [
          ['usa', 0.46],
          ['gbr', 0.14],
          ['pak', 0.11],
          ['can', 0.08],
          ['ind', 0.07],
          ['aus', 0.05],
          ['deu', 0.03],
        ] as const
      ).map(([key, share]) => {
        const clicks = Math.round(base * 28 * share);
        return { key, clicks, impressions: clicks * 20, ctr: 0.05, position: 9 };
      }),
      devices: (
        [
          ['MOBILE', 0.64],
          ['DESKTOP', 0.33],
          ['TABLET', 0.03],
        ] as const
      ).map(([key, share]) => {
        const clicks = Math.round(base * 28 * share);
        return { key, clicks, impressions: clicks * 20, ctr: 0.05, position: 9 };
      }),
      sitemaps: [
        {
          path: `https://${label}/sitemap_index.xml`,
          lastSubmitted: `${addDays(dataThrough, -40)}T10:00:00Z`,
          lastDownloaded: `${addDays(dataThrough, 1)}T06:12:00Z`,
          isPending: false,
          isIndex: true,
          errors: i === 1 ? 2 : 0,
          warnings: i === 2 ? 5 : 0,
          submitted: Math.round(base / 4) + 40,
        },
      ],
    };
  });
  const kitchen = 'https://kitchenpicks.example/';
  return {
    sites: [...sites, { siteUrl: 'https://oldclient.example/', label: 'oldclient.example', tracked: true, permission: 'siteFullUser' }],
    siteData,
    siteErrors: { 'https://oldclient.example/': { status: 403, message: 'No access to this property any more', at: Date.now() } },
    alerts: sites.flatMap((s) => {
      const a = evaluateDrop({ siteUrl: s.siteUrl, label: s.label, days: siteData[s.siteUrl]!.days, dataThrough, settings: DEFAULT_SETTINGS, existing: [] });
      return a ? [a] : [];
    }),
    settings: DEFAULT_SETTINGS,
    refreshStatus: { running: false, finishedAt: Date.now() - 25 * 60_000 },
    authStatus: 'signed_in',
    indexState: {
      [kitchen]: Object.fromEntries(
        Array.from({ length: 50 }, (_, i) => [
          `https://kitchenpicks.example/page-${i}/`,
          { verdict: i === 3 ? 'NEUTRAL' : 'PASS', coverageState: i === 3 ? 'Excluded by ‘noindex’ tag' : 'Submitted and indexed', checkedAt: Date.now() },
        ]),
      ),
    },
    indexRuns: {
      [kitchen]: {
        date: todayPT(),
        pages: Array.from({ length: 50 }, (_, i) => `https://kitchenpicks.example/page-${i}/`),
        queue: [],
        total: 50,
        done: true,
        callsToday: 50,
      },
    },
  };
}

export const isDemo = () => new URLSearchParams(location.search).has('demo');
