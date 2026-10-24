type Props = { values: number[]; width?: number; height?: number; tone?: 'up' | 'down' | 'flat'; label?: string };

/** Tiny hand-drawn SVG trend line; the last point is marked. */
export function Sparkline({ values, width = 84, height = 26, tone = 'flat', label }: Props) {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pad = 3;
  const pts = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    pad + (1 - (v - min) / span) * (height - pad * 2),
  ]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x!.toFixed(1)},${y!.toFixed(1)}`).join('');
  const area = `${d}L${pts[pts.length - 1]![0]!.toFixed(1)},${height}L${pts[0]![0]!.toFixed(1)},${height}Z`;
  const color = tone === 'up' ? 'var(--gain)' : tone === 'down' ? 'var(--drop)' : 'var(--accent)';
  const last = pts[pts.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
      <path d={area} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill={color} />
    </svg>
  );
}
