import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dayChange } from '@/lib/alerts';
import { longDate, shortDate } from '@/lib/dates';
import { isDemo, mockSchema } from '@/lib/mock';
import { detailUrl } from '@/lib/notify';
import { compact, relativeTime, summarize } from '@/lib/summary';
import type { Alert } from '@/lib/types';
import { Delta } from '@/ui/Delta';
import { SiteRow } from '@/ui/SiteRow';
import { send, useOnline, useStorage } from '@/ui/useStorage';

type Filter = 'all' | 'down' | 'up' | 'alerts' | 'errors';
const KEYS = ['sites', 'siteData', 'siteErrors', 'alerts', 'refreshStatus', 'authStatus'] as const;

function open(url: string) {
  chrome.tabs.create({ url });
  window.close();
}

export function Popup() {
  const demo = isDemo();
  const live = useStorage([...KEYS]);
  const data = demo ? mockSchema() : live;
  const online = useOnline();
  const [filter, setFilter] = useState<Filter>('all');

  // Alerts that were unseen when the popup opened stay highlighted for this
  // view; storage marks them seen right away so the badge clears.
  const newIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data || newIds.current || demo) return;
    newIds.current = new Set(data.alerts.filter((a) => !a.seen).map((a) => a.id));
    if (newIds.current.size) void send({ type: 'markSeen' });
  }, [data]);

  const alerts: Alert[] = useMemo(() => {
    if (!data) return [];
    if (demo) return data.alerts;
    return data.alerts.map((a) => ({ ...a, seen: !newIds.current?.has(a.id) }));
  }, [data]);

  if (!data) return <div class="popup popup-loading" aria-busy="true" />;

  const { sites, siteData, siteErrors, refreshStatus, authStatus } = data;
  const tracked = sites.filter((s) => s.tracked);
  const rows = tracked
    .map((site) => ({ site, summary: summarize(site.siteUrl, siteData[site.siteUrl], alerts), error: siteErrors[site.siteUrl] }))
    .sort((a, b) => (b.summary?.latestClicks ?? -1) - (a.summary?.latestClicks ?? -1));

  const counts = {
    all: rows.length,
    down: rows.filter((r) => (r.summary?.changePct ?? 0) <= -0.5).length,
    up: rows.filter((r) => (r.summary?.changePct ?? 0) >= 0.5).length,
    alerts: rows.filter((r) => r.summary?.hasAlert || alerts.some((a) => a.siteUrl === r.site.siteUrl && !a.seen)).length,
    errors: rows.filter((r) => r.error).length,
  };
  const visible = rows.filter((r) => {
    if (filter === 'down') return (r.summary?.changePct ?? 0) <= -0.5;
    if (filter === 'up') return (r.summary?.changePct ?? 0) >= 0.5;
    if (filter === 'alerts') return alerts.some((a) => a.siteUrl === r.site.siteUrl && !a.seen);
    if (filter === 'errors') return !!r.error;
    return true;
  });

  let totalClicks = 0;
  let totalImpr = 0;
  let totalBaseline = 0;
  let dataThrough = '';
  for (const r of rows) {
    const d = siteData[r.site.siteUrl];
    if (!r.summary || !d || r.error) continue;
    totalClicks += r.summary.latestClicks;
    totalImpr += r.summary.latestImpressions;
    totalBaseline += dayChange(d.days, d.dataThrough)?.baseline ?? r.summary.latestClicks;
    if (d.dataThrough > dataThrough) dataThrough = d.dataThrough;
  }
  const totalPct = totalBaseline ? ((totalClicks - totalBaseline) / totalBaseline) * 100 : null;
  const unseen = alerts.filter((a) => !a.seen);
  const running = refreshStatus.running;
  const refresh = () => !demo && send({ type: 'refresh' });

  const chips: [Filter, string][] = [
    ['all', 'All'],
    ['down', '▼ Dropping'],
    ['up', '▲ Growing'],
    ['alerts', 'Alerts'],
  ];
  if (counts.errors) chips.push(['errors', '⚠ Errors']);

  return (
    <div class="popup">
      <header class="pop-header">
        <img src="/icon/32.png" width="20" height="20" alt="" />
        <div class="pop-title">
          <h1>Pulsebar</h1>
          <p class="muted">{dataThrough ? <>Data through {longDate(dataThrough)}</> : 'Search Console monitor'}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-icon" onClick={refresh} disabled={running || !online || authStatus !== 'signed_in'} aria-label={running ? 'Refreshing' : 'Refresh now'} title="Refresh now">
          {running ? <span class="spinner" /> : <RefreshIcon />}
        </button>
        <button type="button" class="btn btn-ghost btn-icon" onClick={() => open(detailUrl())} aria-label="Open all-sites dashboard" title="All-sites dashboard">
          <GridIcon />
        </button>
        <button type="button" class="btn btn-ghost btn-icon" onClick={() => chrome.runtime.openOptionsPage()} aria-label="Settings" title="Settings">
          <GearIcon />
        </button>
      </header>

      <div class="pop-banners" aria-live="polite">
        {!online && <div class="banner banner-warn">⚠ You're offline — showing cached data.</div>}
        {authStatus === 'needs_signin' && (
          <div class="banner banner-warn">
            <span>Google access expired or was revoked.</span>
            <button type="button" class="link-btn" onClick={() => open(chrome.runtime.getURL('/onboarding.html'))}>
              Sign in again
            </button>
          </div>
        )}
        {online && refreshStatus.error === 'offline' && <div class="banner banner-warn">Last refresh failed: network unavailable.</div>}
        {refreshStatus.error === 'unknown' && <div class="banner banner-warn">Last refresh failed: {refreshStatus.errorMessage}</div>}
      </div>

      {authStatus === 'signed_out' ? (
        <Empty
          title="Connect Search Console"
          text="Sign in with Google (read-only) to see clicks for all your properties."
          action="Connect Google account"
          onAction={() => open(chrome.runtime.getURL('/onboarding.html'))}
        />
      ) : tracked.length === 0 ? (
        <Empty title="No sites tracked yet" text="Pick which Search Console properties to watch." action="Choose sites" onAction={() => chrome.runtime.openOptionsPage()} />
      ) : (
        <>
          <section class="totals" aria-label="Totals for the latest day">
            <div class="total">
              <span class="total-label">Clicks</span>
              <span class="total-value num">{compact(totalClicks)}</span>
              <Delta pct={totalPct} />
            </div>
            <div class="total">
              <span class="total-label">Impressions</span>
              <span class="total-value num">{compact(totalImpr)}</span>
              <span class="muted total-note">{dataThrough ? shortDate(dataThrough) : '—'}</span>
            </div>
            <button type="button" class={`total total-btn${unseen.length ? ' total-alert' : ''}`} onClick={() => setFilter('alerts')}>
              <span class="total-label">Alerts</span>
              <span class="total-value num">{unseen.length}</span>
              <span class="muted total-note">{unseen.length ? 'new' : 'all clear'}</span>
            </button>
          </section>

          <div class="chips" role="group" aria-label="Filter sites">
            {chips.map(([id, label]) => (
              <button type="button" key={id} aria-pressed={filter === id} class={`chip${filter === id ? ' chip-on' : ''}`} onClick={() => setFilter(id)}>
                {label} <span class="chip-count num">{counts[id]}</span>
              </button>
            ))}
          </div>

          {filter === 'alerts' && unseen.length > 0 && (
            <ul class="alert-list">
              {unseen.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <button type="button" class={`alert-item alert-${a.kind}`} onClick={() => open(detailUrl(a.siteUrl))}>
                    <span aria-hidden="true">{a.kind === 'gain' ? '▲' : a.kind === 'drop' ? '▼' : '⊘'}</span>
                    <span>{a.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div class="list-head muted" aria-hidden="true">
            <span>Site</span>
            <span>28 days</span>
            <span>Day vs 7d avg</span>
          </div>
          <ul class="site-list">
            {visible.map((r) => (
              <SiteRow key={r.site.siteUrl} site={r.site} summary={r.summary} error={r.error} loading={running} onOpen={() => open(detailUrl(r.site.siteUrl))} />
            ))}
            {visible.length === 0 && <li class="list-empty muted">Nothing here — {filter === 'alerts' ? 'no new alerts.' : 'no sites match.'}</li>}
          </ul>
        </>
      )}

      <footer class="pop-footer muted">
        <span>
          {running ? 'Refreshing…' : `Updated ${relativeTime(refreshStatus.finishedAt)}`}
          {tracked.length > 0 && ` · ${tracked.length} sites`}
        </span>
        <button type="button" class="link-btn footer-link" onClick={() => open(detailUrl())}>
          Open dashboard →
        </button>
      </footer>
    </div>
  );
}

function Empty({ title, text, action, onAction }: { title: string; text: string; action: string; onAction: () => void }) {
  return (
    <div class="empty">
      <h2>{title}</h2>
      <p class="muted">{text}</p>
      <button type="button" class="btn btn-primary" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
      <path d="M13.5 2.5v3h-3" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v1.8M8 12.7v1.8M14.5 8h-1.8M3.3 8H1.5M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3M12.6 12.6l-1.3-1.3M4.7 4.7L3.4 3.4" stroke-linecap="round" />
    </svg>
  );
}
