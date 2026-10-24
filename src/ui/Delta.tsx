import { pctLabel } from '@/lib/summary';

/**
 * Change badge. `invert` is for metrics where lower is better (position):
 * the arrow follows the number, the color follows good/bad.
 */
export function Delta({ pct, invert = false, digits = 0 }: { pct: number | null; invert?: boolean; digits?: number }) {
  const label = pctLabel(pct, digits);
  const r = pct === null ? 0 : Number(pct.toFixed(digits));
  const good = invert ? r < 0 : r > 0;
  const cls = r === 0 || pct === null ? 'delta-flat' : good ? 'delta-up' : 'delta-down';
  return <span class={`delta ${cls}`}>{label}</span>;
}
