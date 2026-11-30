import type { Breakdown } from '@/lib/types';
import { compact } from '@/lib/summary';

/** Horizontal bars of clicks per key (country, device) with share of total. */
export function BarCard({ title, note, rows, name, empty }: { title: string; note: string; rows: Breakdown[]; name: (k: string) => string; empty: string }) {
  const total = rows.reduce((a, r) => a + r.clicks, 0);
  const max = Math.max(1, ...rows.map((r) => r.clicks));
  return (
    <section class="card">
      <div class="card-head">
        <h2>{title}</h2>
        <span class="muted">{note}</span>
      </div>
      {rows.length ? (
        <ul class="bars">
          {rows.map((r) => (
            <li key={r.key}>
              <span class="bar-label">{name(r.key)}</span>
              <span class="bar-track" aria-hidden="true">
                <span class="bar-fill" style={{ width: `${(r.clicks / max) * 100}%` }} />
              </span>
              <span class="bar-value num">
                {compact(r.clicks)} <span class="muted">({total ? Math.round((r.clicks / total) * 100) : 0}%)</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p class="muted">{empty}</p>
      )}
    </section>
  );
}
