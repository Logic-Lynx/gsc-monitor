import { useEffect, useRef, useState } from 'preact/hooks';
import { shortDate } from '@/lib/dates';
import { compact } from '@/lib/summary';
import type { DayRow } from '@/lib/types';

type Props = {
  days: DayRow[];
  baseline?: number; // dashed reference line (7-day average)
  shadeFrom?: string; // first date of the shaded drop window (through the last day)
  label: string;
};

/** Hand-drawn responsive SVG line chart of daily clicks. Arrow keys move the readout. */
export function LineChart({ days, baseline, shadeFrom, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (days.length < 2) return <div ref={wrap} class="chart-empty muted">Not enough data for a chart yet.</div>;

  const height = width < 520 ? 200 : 260;
  const m = { top: 14, right: 12, bottom: 26, left: 44 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const values = days.map((d) => d.clicks);
  const rawMax = Math.max(...values, baseline ?? 0, 1);
  const step = niceStep(rawMax / 4);
  const max = Math.ceil(rawMax / step) * step;
  const x = (i: number) => m.left + (i / (days.length - 1)) * iw;
  const y = (v: number) => m.top + (1 - v / max) * ih;
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = `${line}L${x(days.length - 1)},${m.top + ih}L${x(0)},${m.top + ih}Z`;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const shadeIdx = shadeFrom ? days.findIndex((d) => d.date >= shadeFrom) : -1;
  const xLabelEvery = width < 520 ? 7 : 4;
  const active = hover ?? null;

  const onMove = (e: PointerEvent) => {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left - m.left) / iw) * (days.length - 1));
    setHover(Math.max(0, Math.min(days.length - 1, i)));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const cur = hover ?? days.length - 1;
    setHover(Math.max(0, Math.min(days.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1))));
  };
  const d = active !== null ? days[active] : undefined;

  return (
    <div ref={wrap} class="chart">
      <div class="chart-readout num" aria-live="polite">
        {d ? (
          <>
            <strong>{d.clicks.toLocaleString('en-US')}</strong> clicks · {shortDate(d.date)}
          </>
        ) : (
          <span class="muted">Hover or use ← → for daily values</span>
        )}
      </div>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        {shadeIdx >= 0 && (
          <g>
            <rect
              x={shadeIdx === 0 ? m.left : (x(shadeIdx - 1) + x(shadeIdx)) / 2}
              y={m.top}
              width={m.left + iw - (shadeIdx === 0 ? m.left : (x(shadeIdx - 1) + x(shadeIdx)) / 2)}
              height={ih}
              fill="var(--drop)"
              opacity="0.12"
            />
            <text x={m.left + iw - 4} y={m.top + 12} text-anchor="end" class="chart-shade-label">
              ▼ drop
            </text>
          </g>
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={m.left + iw} y1={y(t)} y2={y(t)} stroke="var(--border)" stroke-width="1" />
            <text x={m.left - 6} y={y(t) + 4} text-anchor="end" class="chart-axis">
              {compact(t)}
            </text>
          </g>
        ))}
        {days.map((day, i) =>
          (days.length - 1 - i) % xLabelEvery === 0 ? (
            <text key={day.date} x={x(i)} y={height - 6} text-anchor={i === days.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} class="chart-axis">
              {shortDate(day.date)}
            </text>
          ) : null,
        )}
        {baseline !== undefined && (
          <g>
            <line x1={m.left} x2={m.left + iw} y1={y(baseline)} y2={y(baseline)} stroke="var(--text-muted)" stroke-dasharray="4 4" stroke-width="1.2" />
            <text x={m.left + 4} y={y(baseline) - 5} class="chart-axis">
              7-day avg {compact(baseline)}
            </text>
          </g>
        )}
        <path d={area} fill="var(--accent)" opacity="0.1" />
        <path d={line} fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        {active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={m.top} y2={m.top + ih} stroke="var(--text-muted)" stroke-width="1" />
            <circle cx={x(active)} cy={y(values[active]!)} r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2" />
          </g>
        )}
        <circle cx={x(days.length - 1)} cy={y(values[values.length - 1]!)} r="3.5" fill="var(--accent)" />
      </svg>
      <table class="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Clicks</th>
          </tr>
        </thead>
        <tbody>
          {days.map((r) => (
            <tr key={r.date}>
              <td>{r.date}</td>
              <td>{r.clicks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function niceStep(raw: number): number {
  if (raw <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}
