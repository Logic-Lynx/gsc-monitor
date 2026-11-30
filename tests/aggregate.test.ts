import { describe, expect, it } from 'vitest';
import { combinedDaily, countryName, deviceName, mergeBreakdowns, pctChange, rangeTotals, sumTotals, topAcross, totals } from '../src/lib/aggregate';
import { addDays } from '../src/lib/dates';
import { mergeSites } from '../src/lib/refresh';
import type { DayRow, SiteData } from '../src/lib/types';

const END = '2026-11-20';
const days = (clicks: number[], impr = 100, pos = 5): DayRow[] =>
  clicks.map((c, i) => ({ date: addDays(END, i - (clicks.length - 1)), clicks: c, impressions: impr, ctr: c / impr, position: pos }));

describe('totals', () => {
  it('sums clicks/impressions, CTR from sums, position weighted by impressions', () => {
    const t = totals([
      { date: 'a', clicks: 10, impressions: 100, ctr: 0.1, position: 2 },
      { date: 'b', clicks: 30, impressions: 300, ctr: 0.1, position: 6 },
    ]);
    expect(t).toEqual({ clicks: 40, impressions: 400, ctr: 0.1, position: 5 });
  });
  it('is all zeros for no impressions', () => {
    expect(totals([])).toEqual({ clicks: 0, impressions: 0, ctr: 0, position: 0 });
  });
});

describe('rangeTotals', () => {
  it('compares the last n days with the n before', () => {
    const r = rangeTotals(days([1, 1, 1, 2, 2, 2]), 3);
    expect(r.cur.clicks).toBe(6);
    expect(r.prev!.clicks).toBe(3);
    expect(pctChange(r.cur.clicks, r.prev!.clicks)).toBe(100);
  });
  it('has no previous period without enough history', () => {
    expect(rangeTotals(days([1, 1, 1, 2]), 3).prev).toBeNull();
    expect(pctChange(5, null)).toBeNull();
    expect(pctChange(5, 0)).toBeNull();
  });
});

describe('sumTotals', () => {
  it('weights position by impressions across sites', () => {
    const s = sumTotals([
      { clicks: 1, impressions: 100, ctr: 0.01, position: 1 },
      { clicks: 9, impressions: 300, ctr: 0.03, position: 9 },
    ]);
    expect(s.clicks).toBe(10);
    expect(s.position).toBe(7);
    expect(s.ctr).toBeCloseTo(0.025);
  });
});

describe('combinedDaily', () => {
  it('adds sites day by day, ending at the newest dataThrough', () => {
    const a: SiteData = { days: days([1, 2, 3]), dataThrough: END, fetchedAt: 0, topPages: [] };
    const bDays = days([10, 20]).map((d) => ({ ...d, date: addDays(d.date, -1) })); // lags one day
    const b: SiteData = { days: bDays, dataThrough: addDays(END, -1), fetchedAt: 0, topPages: [] };
    const out = combinedDaily([a, b], 3);
    expect(out.map((d) => d.date)).toEqual([addDays(END, -2), addDays(END, -1), END]);
    expect(out.map((d) => d.clicks)).toEqual([11, 22, 3]);
  });
  it('is empty without data', () => {
    expect(combinedDaily([], 7)).toEqual([]);
  });
});

describe('breakdowns', () => {
  it('merges by key and sorts by clicks', () => {
    const m = mergeBreakdowns([
      [
        { key: 'usa', clicks: 10, impressions: 100, ctr: 0.1, position: 2 },
        { key: 'pak', clicks: 5, impressions: 50, ctr: 0.1, position: 4 },
      ],
      undefined,
      [{ key: 'pak', clicks: 20, impressions: 150, ctr: 0.13, position: 8 }],
    ]);
    expect(m.map((r) => [r.key, r.clicks])).toEqual([
      ['pak', 25],
      ['usa', 10],
    ]);
    expect(m[0]!.position).toBe(7);
  });
  it('tags rows with their site and keeps the biggest', () => {
    const top = topAcross(
      [
        { siteUrl: 'a', label: 'A', rows: [{ key: 'x', clicks: 5 }] },
        { siteUrl: 'b', label: 'B', rows: [{ key: 'y', clicks: 9 }, { key: 'z', clicks: 1 }] },
      ],
      2,
    );
    expect(top.map((r) => `${r.label}:${r.key}`)).toEqual(['B:y', 'A:x']);
  });
  it('names countries and devices', () => {
    expect(countryName('pak')).toBe('Pakistan');
    expect(countryName('usa')).toBe('United States');
    expect(countryName('zzz')).toBe('ZZZ');
    expect(deviceName('MOBILE')).toBe('Mobile');
  });
});

describe('mergeSites (auto-track)', () => {
  const remote = [
    { siteUrl: 'sc-domain:b.com', label: 'b.com', permission: 'siteOwner' },
    { siteUrl: 'sc-domain:a.com', label: 'a.com', permission: 'siteFullUser' },
  ];
  it('tracks every property on first sign-in', () => {
    expect(mergeSites([], remote, true).map((s) => [s.label, s.tracked])).toEqual([
      ['a.com', true],
      ['b.com', true],
    ]);
  });
  it('keeps sites the user hid, tracks new ones', () => {
    const prev = [{ siteUrl: 'sc-domain:a.com', label: 'a.com', permission: 'siteOwner', tracked: false }];
    const out = mergeSites(prev, remote, true);
    expect(out.find((s) => s.label === 'a.com')!).toMatchObject({ tracked: false, permission: 'siteFullUser' });
    expect(out.find((s) => s.label === 'b.com')!.tracked).toBe(true);
  });
  it('leaves new properties untracked when auto-track is off', () => {
    expect(mergeSites([], remote, false).every((s) => !s.tracked)).toBe(true);
  });
  it('keeps a tracked property that vanished so its lost-access row stays visible', () => {
    const gone = { siteUrl: 'https://old.com/', label: 'old.com', permission: 'siteOwner', tracked: true };
    expect(mergeSites([gone], remote, true).some((s) => s.siteUrl === gone.siteUrl)).toBe(true);
    expect(mergeSites([{ ...gone, tracked: false }], remote, true).some((s) => s.siteUrl === gone.siteUrl)).toBe(false);
  });
});
