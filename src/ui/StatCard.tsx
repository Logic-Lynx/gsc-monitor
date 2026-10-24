import type { ComponentChildren } from 'preact';

export function StatCard({ label, value, sub, children }: { label: string; value: string; sub?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="stat-card">
      <div class="stat-label">{label}</div>
      <div class="stat-value num">{value}</div>
      {sub && <div class="stat-sub">{sub}</div>}
      {children}
    </div>
  );
}
