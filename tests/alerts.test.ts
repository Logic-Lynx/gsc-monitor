import { describe, expect, it } from 'vitest';
import { dayChange, dropAlertId, evaluateDeindex, evaluateDrop, evaluateGain, pruneAlerts } from '../src/lib/alerts';
import { addDays } from '../src/lib/dates';
import type { Alert, DayRow } from '../src/lib/types';

const END = '2026-10-21';
/** 7 baseline days of `base` clicks followed by the latest day. */
function days(base: number | number[], latest: number): DayRow[] {
  const prev = Array.isArray(base) ? base : Array(7).fill(base);
  return [...prev, latest].map((clicks, i, arr) => ({
    date: addDays(END, i - (arr.length - 1)),
    clicks,
    impressions: clicks * 20,
    ctr: 0.05,
    position: 7,
  }));
}
const settings = { dropThresholdPct: 30, minDailyClicks: 50 };
const input = (d: DayRow[], existing: Alert[] = []) => ({
  siteUrl: 'sc-domain:example.com',
  label: 'example.com',
  days: d,
  dataThrough: END,
  settings,
  existing,
  now: 1_000,
});

describe('dayChange', () => {
  it('compares the latest day with the average of the 7 days before', () => {
    const c = dayChange(days([100, 100, 100, 100, 100, 100, 160], 80), END)!;
    expect(c.baseline).toBeCloseTo(108.571, 2);
    expect(c.latest).toBe(80);
    expect(c.changePct).toBeCloseTo(-26.3, 1);
  });
  it('returns null without 7 full days of history', () => {
    expect(dayChange(days([100, 100, 100], 50), END)).toBeNull();
  });
  it('returns null changePct for a zero baseline', () => {
    expect(dayChange(days(0, 10), END)!.changePct).toBeNull();
  });
});

describe('evaluateDrop', () => {
  it('fires on a normal drop', () => {
    const a = evaluateDrop(input(days(200, 100)))!;
    expect(a).not.toBeNull();
    expect(a.kind).toBe('drop');
    expect(a.id).toBe(dropAlertId('sc-domain:example.com', END));
    expect(a.date).toBe(END);
    expect(a.seen).toBe(false);
    expect(a.message).toBe('example.com clicks down 50% — 100 vs 200 7-day avg');
  });
  it('fires exactly at the threshold (≤ −30%)', () => {
    expect(evaluateDrop(input(days(100, 70)))).not.toBeNull();
  });
  it('does not fire just above the threshold', () => {
    expect(evaluateDrop(input(days(100, 71)))).toBeNull();
  });
  it('does not fire on increases', () => {
    expect(evaluateDrop(input(days(100, 300)))).toBeNull();
  });
  it('skips sites below min daily clicks', () => {
    expect(evaluateDrop(input(days(40, 1)))).toBeNull();
  });
  it('fires when the baseline equals min daily clicks', () => {
    expect(evaluateDrop(input(days(50, 10)))).not.toBeNull();
  });
  it('does not repeat for the same site and date', () => {
    const first = evaluateDrop(input(days(200, 100)))!;
    expect(evaluateDrop(input(days(200, 100), [first]))).toBeNull();
    expect(evaluateDrop(input(days(200, 100), [{ ...first, seen: true }]))).toBeNull();
  });
  it('fires again for a new date', () => {
    const old: Alert = { ...evaluateDrop(input(days(200, 100)))!, id: dropAlertId('sc-domain:example.com', '2026-10-20'), date: '2026-10-20' };
    expect(evaluateDrop(input(days(200, 100), [old]))).not.toBeNull();
  });
  it('handles a zero baseline without dividing by zero', () => {
    expect(evaluateDrop({ ...input(days(0, 0)), settings: { dropThresholdPct: 30, minDailyClicks: 0 } })).toBeNull();
  });
  it('respects a custom threshold', () => {
    expect(evaluateDrop({ ...input(days(100, 99)), settings: { dropThresholdPct: 1, minDailyClicks: 50 } })).not.toBeNull();
  });
  it('needs the latest day to exist in the data', () => {
    expect(evaluateDrop({ ...input(days(200, 100)), dataThrough: '2026-10-22' })).toBeNull();
  });
});

describe('evaluateGain', () => {
  it('fires on a large gain and not on a drop', () => {
    expect(evaluateGain(input(days(100, 150)))!.message).toBe('example.com clicks up 50% — 150 vs 100 7-day avg');
    expect(evaluateGain(input(days(100, 50)))).toBeNull();
  });
});

describe('evaluateDeindex', () => {
  const base = { siteUrl: 'sc-domain:example.com', label: 'example.com', date: END, existing: [] as Alert[], now: 1 };
  it('alerts only when PASS becomes something else', () => {
    const out = evaluateDeindex({
      ...base,
      previous: {
        'https://example.com/a': { verdict: 'PASS', checkedAt: 0 },
        'https://example.com/b': { verdict: 'PASS', checkedAt: 0 },
        'https://example.com/c': { verdict: 'NEUTRAL', checkedAt: 0 },
      },
      results: [
        { page: 'https://example.com/a', verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed' },
        { page: 'https://example.com/b', verdict: 'PASS', coverageState: 'Submitted and indexed' },
        { page: 'https://example.com/c', verdict: 'FAIL', coverageState: 'Not found (404)' },
        { page: 'https://example.com/new', verdict: 'FAIL', coverageState: 'Not found (404)' },
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0]!.kind).toBe('deindex');
    expect(out[0]!.message).toBe('example.com: /a is no longer indexed — Crawled - currently not indexed');
  });
  it('does not duplicate an existing alert', () => {
    const args = {
      ...base,
      previous: { 'https://example.com/a': { verdict: 'PASS', checkedAt: 0 } },
      results: [{ page: 'https://example.com/a', verdict: 'FAIL' }],
    };
    const first = evaluateDeindex(args);
    expect(evaluateDeindex({ ...args, existing: first })).toHaveLength(0);
  });
});

describe('pruneAlerts', () => {
  it('drops alerts older than 60 days and sorts newest first', () => {
    const day = 86_400_000;
    const now = 100 * day;
    const mk = (id: string, createdAt: number): Alert => ({ id, siteUrl: 's', kind: 'drop', date: END, message: '', seen: false, createdAt });
    const out = pruneAlerts([mk('old', now - 61 * day), mk('a', now - day), mk('b', now)], now);
    expect(out.map((a) => a.id)).toEqual(['b', 'a']);
  });
});
