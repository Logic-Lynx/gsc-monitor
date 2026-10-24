// Sample data for design work and store screenshots: open popup.html?demo
// or detail.html?demo. Never used for real accounts.
import { addDays, fillDays, todayPT } from './dates';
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
    for (let d = 34; d >= 0; d--) {
      const date = addDays(dataThrough, -d);
      const weekday = new Date(date).getUTCDay();
      const season = weekday === 0 || weekday === 6 ? 0.82 : 1;
      const clicks = Math.round(base * season * (0.9 + r() * 0.2) * (d === 0 ? factor : 1));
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
