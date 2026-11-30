import { describe, expect, it } from 'vitest';
import { HISTORY_DAYS, addDays, byDateRange, dateRange, diffDays, fillDays, last28, latestDate, pageWindows, todayPT } from '../src/lib/dates';

describe('todayPT', () => {
  it('uses Pacific Time, not UTC', () => {
    // 2026-10-24 05:00 UTC is still Oct 23 in Los Angeles (UTC-7 in October).
    expect(todayPT(new Date('2026-10-24T05:00:00Z'))).toBe('2026-10-23');
    expect(todayPT(new Date('2026-10-24T08:00:00Z'))).toBe('2026-10-24');
  });
  it('handles winter time (UTC-8)', () => {
    expect(todayPT(new Date('2026-01-15T07:30:00Z'))).toBe('2026-01-14');
    expect(todayPT(new Date('2026-01-15T08:30:00Z'))).toBe('2026-01-15');
  });
});

describe('addDays / diffDays / dateRange', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
  });
  it('is unaffected by DST changes', () => {
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
  });
  it('computes differences', () => {
    expect(diffDays('2026-10-01', '2026-10-24')).toBe(23);
    expect(diffDays('2026-10-24', '2026-10-01')).toBe(-23);
  });
  it('lists an inclusive range', () => {
    expect(dateRange('2026-10-29', '2026-11-02')).toEqual(['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(dateRange('2026-10-02', '2026-10-01')).toEqual([]);
  });
  it('rejects malformed dates', () => {
    expect(() => addDays('2026/10/01', 1)).toThrow();
  });
});

describe('ranges', () => {
  it('requests a little more than HISTORY_DAYS ending today PT', () => {
    const r = byDateRange(new Date('2026-10-24T18:00:00Z'));
    expect(r.endDate).toBe('2026-10-24');
    expect(HISTORY_DAYS).toBeGreaterThanOrEqual(56); // 28 days vs the 28 before
    expect(diffDays(r.startDate, r.endDate)).toBe(HISTORY_DAYS + 5);
  });
  it('builds two adjacent 7-day page windows ending at dataThrough', () => {
    expect(pageWindows('2026-10-21')).toEqual({
      current: { startDate: '2026-10-15', endDate: '2026-10-21' },
      previous: { startDate: '2026-10-08', endDate: '2026-10-14' },
    });
  });
  it('builds a 28-day window', () => {
    const w = last28('2026-10-21');
    expect(dateRange(w.startDate, w.endDate)).toHaveLength(28);
    expect(w.endDate).toBe('2026-10-21');
  });
});

describe('latestDate / fillDays', () => {
  const row = (date: string, clicks: number) => ({ date, clicks, impressions: clicks * 10, ctr: 0.1, position: 5 });

  it('finds the latest returned date (never assumes yesterday)', () => {
    expect(latestDate([row('2026-10-20', 1), row('2026-10-21', 2), row('2026-10-19', 3)])).toBe('2026-10-21');
    expect(latestDate([])).toBeNull();
  });
  it('fills omitted days with zeros and keeps exactly N days', () => {
    const filled = fillDays([row('2026-10-18', 5), row('2026-10-21', 7)], '2026-10-21', 5);
    expect(filled.map((d) => d.date)).toEqual(['2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21']);
    expect(filled.map((d) => d.clicks)).toEqual([0, 5, 0, 0, 7]);
  });
  it('drops rows older than the window', () => {
    const filled = fillDays([row('2026-09-01', 99), row('2026-10-21', 7)], '2026-10-21', 35);
    expect(filled).toHaveLength(35);
    expect(filled[0]!.date).toBe('2026-09-17');
    expect(filled.some((d) => d.clicks === 99)).toBe(false);
  });
});
