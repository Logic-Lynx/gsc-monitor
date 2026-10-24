import { describe, expect, it } from 'vitest';
import { mergeTopPages, siteLabel } from '../src/lib/gsc';
import { selectPages } from '../src/lib/refresh';
import { compact, dropWindowStart, pctLabel, splitMovers } from '../src/lib/summary';

describe('labels', () => {
  it('formats site labels for both property types', () => {
    expect(siteLabel('sc-domain:example.com')).toBe('example.com');
    expect(siteLabel('https://www.example.com/')).toBe('www.example.com');
    expect(siteLabel('https://example.com/blog/')).toBe('example.com/blog');
  });
  it('never relies on color alone: change labels carry arrow and sign', () => {
    expect(pctLabel(12.4)).toBe('▲ +12%');
    expect(pctLabel(-8.6)).toBe('▼ −9%');
    expect(pctLabel(0.2)).toBe('0%');
    expect(pctLabel(null)).toBe('—');
  });
  it('compacts big numbers', () => {
    expect(compact(1234)).toBe('1,234');
    expect(compact(45210)).toBe('45.2k');
    expect(compact(2_000_000)).toBe('2M');
  });
});

describe('top pages', () => {
  it('merges current and previous windows', () => {
    const merged = mergeTopPages(
      [
        { page: '/a', clicks: 10 },
        { page: '/b', clicks: 50 },
      ],
      [
        { page: '/a', clicks: 30 },
        { page: '/c', clicks: 5 },
      ],
    );
    expect(merged).toEqual([
      { page: '/b', clicks: 50, prevClicks: 0 },
      { page: '/a', clicks: 10, prevClicks: 30 },
      { page: '/c', clicks: 0, prevClicks: 5 },
    ]);
  });
  it('picks 3 losers and 2 gainers', () => {
    const m = splitMovers([
      { page: '/a', clicks: 10, prevClicks: 30 },
      { page: '/b', clicks: 50, prevClicks: 0 },
      { page: '/c', clicks: 0, prevClicks: 5 },
      { page: '/d', clicks: 1, prevClicks: 100 },
      { page: '/e', clicks: 9, prevClicks: 10 },
      { page: '/f', clicks: 12, prevClicks: 10 },
      { page: '/g', clicks: 13, prevClicks: 10 },
    ]);
    expect(m.losers.map((p) => p.page)).toEqual(['/d', '/a', '/c']);
    expect(m.gainers.map((p) => p.page)).toEqual(['/b', '/g']);
  });
});

describe('dropWindowStart', () => {
  const d = (clicks: number[]) => clicks.map((c, i) => ({ date: `2026-10-${String(10 + i).padStart(2, '0')}`, clicks: c, impressions: 0, ctr: 0, position: 0 }));
  it('covers the trailing days below the threshold', () => {
    expect(dropWindowStart(d([100, 100, 60, 50, 40]), 100, 30)).toBe('2026-10-12');
  });
  it('is undefined when the latest day is fine', () => {
    expect(dropWindowStart(d([100, 50, 100]), 100, 30)).toBeUndefined();
  });
});

describe('selectPages (index watch)', () => {
  it('takes top N plus previously indexed pages that fell out', () => {
    const prev = {
      '/old-indexed': { verdict: 'PASS', checkedAt: 2 },
      '/old-excluded': { verdict: 'NEUTRAL', checkedAt: 2 },
      '/a': { verdict: 'PASS', checkedAt: 1 },
    };
    expect(selectPages(['/a', '/b', '/c'], prev, 2)).toEqual(['/a', '/b', '/old-indexed']);
  });
});
