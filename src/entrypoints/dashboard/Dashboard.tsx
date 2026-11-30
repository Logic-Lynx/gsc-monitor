import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { combinedDaily, countryName, deviceName, mergeBreakdowns, pctChange, rangeTotals, sumTotals, topAcross, type Totals } from '@/lib/aggregate';
import { shortPath } from '@/lib/alerts';
import { longDate, shortDate } from '@/lib/dates';
import { searchConsoleUrl } from '@/lib/gsc';
import { isDemo, mockSchema } from '@/lib/mock';
import { detailUrl } from '@/lib/notify';
import { compact, relativeTime } from '@/lib/summary';
import type { Alert, Breakdown, IndexRun, IndexState, Site, SiteData, SiteError } from '@/lib/types';
import { BarCard } from '@/ui/BarCard';
import { Delta } from '@/ui/Delta';
import { LineChart } from '@/ui/LineChart';
import { Sparkline } from '@/ui/Sparkline';
import { StatCard } from '@/ui/StatCard';
import { send, useOnline, useStorage } from '@/ui/useStorage';

const KEYS = ['sites', 'siteData', 'siteErrors', 'alerts', 'refreshStatus', 'authStatus', 'indexState', 'indexRuns'] as const;
type Range = 7 | 28;
type SortKey = 'label' | 'clicks' | 'change' | 'impressions' | 'ctr' | 'position';

function savedRange(): Range {
  try {
    return localStorage.getItem('pulsebar.range') === '7' ? 7 : 28;
  } catch {
    return 28;
  }
}

type Row = {
  site: Site;
  data?: SiteData;
  error?: SiteError;
  cur?: Totals;
  change: number | null;
  spark: number[];
  index?: { indexed: number; checked: number };
  sitemapIssues: number;
  newAlerts: number;
};

function indexCount(state?: IndexState, run?: IndexRun) {
  const checked = (run?.pages ?? []).filter((p) => state?.[p]);
  if (!checked.length) return undefined;
  return { indexed: checked.filter((p) => state?.[p]?.verdict === 'PASS').length, checked: checked.length };
}

export function Dashboard() {
  const demo = isDemo();
  const live = useStorage([...KEYS]);
  const data = demo ? mockSchema() : live;
  const online = useOnline();
  const [range, setRange] = useState<Range>(savedRange);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'clicks', dir: -1 });

  // Same as the popup: alerts new at open stay highlighted, storage marks them seen.
  const newIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data || newIds.current || demo) return;
    newIds.current = new Set(data.alerts.filter((a) => !a.seen).map((a) => a.id));
    if (newIds.current.size) void send({ type: 'markSeen' });
  }, [data]);

  const pickRange = (r: Range) => {
    setRange(r);
    try {
      localStorage.setItem('pulsebar.range', String(r));
    } catch {
      // storage unavailable: keep in memory only
    }
  };

  const view = useMemo(() => {
    if (!data) return null;
    const tracked = data.sites.filter((s) => s.tracked);
    const isNew = (a: Alert) => (demo ? !a.seen : !!newIds.current?.has(a.id));
    const rows: Row[] = tracked.map((site) => {
      const sd = data.siteData[site.siteUrl];
      const error = data.siteErrors[site.siteUrl];
      const has = sd && sd.dataThrough && !error;
      const t = has ? rangeTotals(sd.days, range) : undefined;
      return {
        site,
        data: sd,
        error,
        cur: t?.cur,
        change: t ? pctChange(t.cur.clicks, t.prev?.clicks) : null,
        spark: has ? sd.days.slice(-range).map((d) => d.clicks) : [],
        index: indexCount(data.indexState[site.siteUrl], data.indexRuns[site.siteUrl]),
        sitemapIssues: (sd?.sitemaps ?? []).filter((m) => m.errors > 0 || m.warnings > 0).length,
        newAlerts: data.alerts.filter((a) => a.siteUrl === site.siteUrl && isNew(a)).length,
      };
    });
    const withData = rows.filter((r) => r.cur && r.data);
    const datas = withData.map((r) => r.data!);
    const cur = sumTotals(withData.map((r) => r.cur!));
    const prevList = withData.map((r) => rangeTotals(r.data!.days, range).prev);
    const prev = prevList.every(Boolean) && prevList.length ? sumTotals(prevList as Totals[]) : null;
    const dataThrough = datas.reduce((m, d) => (d.dataThrough > m ? d.dataThrough : m), '');
    const entries = (pick: (d: SiteData) => Breakdown[] | undefined) =>
      withData.map((r) => ({ siteUrl: r.site.siteUrl, label: r.site.label, rows: pick(r.data!) }));
    return {
      tracked,
      rows,
      cur,
      prev,
      dataThrough,
      daily: combinedDaily(datas, range),
      queries: topAcross(entries((d) => d.queries), 15),
      pages: topAcross(
        withData.map((r) => ({ siteUrl: r.site.siteUrl, label: r.site.label, rows: r.data!.topPages })),
        15,
      ),
      countries: mergeBreakdowns(datas.map((d) => d.countries)).slice(0, 10),
      devices: mergeBreakdowns(datas.map((d) => d.devices)),
      sitemaps: withData.flatMap((r) => (r.data!.sitemaps ?? []).map((m) => ({ ...m, siteUrl: r.site.siteUrl, label: r.site.label }))),
      alerts: data.alerts.slice(0, 8).map((a) => ({ ...a, isNew: isNew(a) })),
      labels: new Map(tracked.map((s) => [s.siteUrl, s.label])),
    };
  }, [data, range]);

  if (!data || !view) return <main class="page" aria-busy="true" />;

  if (data.authStatus === 'signed_out') {
    return (
      <main class="page">
        <section class="card">
          <h1>Connect Search Console</h1>
          <p class="muted">Sign in with Google (read-only) to see all your properties here.</p>
          <p style={{ marginTop: '12px' }}>
            <a class="btn btn-primary" href={chrome.runtime.getURL('/onboarding.html')}>
              Sign in with Google
            </a>
          </p>
        </section>
      </main>
    );
  }

  const { refreshStatus } = data;
  const running = refreshStatus.running;
  const p = refreshStatus.progress;
  const sorted = sortRows(view.rows, sort.key, sort.dir);
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'label' || key === 'position' ? 1 : -1 }));
  const rangeLabel = `last ${range} days`;
  const prevLabel = `vs previous ${range} days`;

  return (
    <main class="page dash">
      <header class="detail-header">
        <div class="detail-title">
          <h1>All sites</h1>
          <p class="muted">
            {view.tracked.length} {view.tracked.length === 1 ? 'property' : 'properties'}
            {view.dataThrough && <> · Data through {longDate(view.dataThrough)}</>} · updated {relativeTime(refreshStatus.finishedAt)}
          </p>
        </div>
        <div class="row-actions">
          <div class="seg" role="group" aria-label="Date range">
            {([7, 28] as Range[]).map((r) => (
              <button key={r} type="button" class={`seg-btn${range === r ? ' seg-on' : ''}`} aria-pressed={range === r} onClick={() => pickRange(r)}>
                {r} days
              </button>
            ))}
          </div>
          <button type="button" class="btn" onClick={() => !demo && send({ type: 'refresh' })} disabled={running || !online || data.authStatus !== 'signed_in'}>
            {running ? <span class="spinner" /> : null} {running ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => chrome.runtime.openOptionsPage()}>
            Settings
          </button>
        </div>
      </header>

      <div class="pop-banners" aria-live="polite">
        {running && (
          <div class="banner banner-info progress-banner">
            <span class="spinner" />
            <span>
              Fetching Search Console data{p && p.total ? ` — ${p.done} of ${p.total} sites` : '…'} This page fills in as each site finishes.
            </span>
            {p && p.total > 0 && (
              <span class="progress" aria-hidden="true">
                <span style={{ width: `${Math.round((p.done / p.total) * 100)}%` }} />
              </span>
            )}
          </div>
        )}
        {!online && <div class="banner banner-warn">⚠ You're offline — showing cached data.</div>}
        {data.authStatus === 'needs_signin' && (
          <div class="banner banner-warn">
            Google access expired or was revoked.{' '}
            <a href={chrome.runtime.getURL('/onboarding.html')}>Sign in again</a>
          </div>
        )}
        {refreshStatus.error === 'unknown' && <div class="banner banner-warn">Last refresh failed: {refreshStatus.errorMessage}</div>}
      </div>

      {view.tracked.length === 0 && !running ? (
        <section class="card">
          <h2>No properties found</h2>
          <p class="muted">This Google account has no verified Search Console properties, or all of them are hidden in Settings.</p>
        </section>
      ) : (
        <>
          <section class="stats" aria-label={`Totals, ${rangeLabel}, ${prevLabel}`}>
            <StatCard label={`Clicks · ${range}d`} value={compact(view.cur.clicks)} sub={<Vs pct={pctChange(view.cur.clicks, view.prev?.clicks)} label={prevLabel} />} />
            <StatCard label={`Impressions · ${range}d`} value={compact(view.cur.impressions)} sub={<Vs pct={pctChange(view.cur.impressions, view.prev?.impressions)} label={prevLabel} />} />
            <StatCard label="CTR" value={`${(view.cur.ctr * 100).toFixed(2)}%`} sub={<Vs pct={pctChange(view.cur.ctr, view.prev?.ctr)} label={prevLabel} />} />
            <StatCard label="Avg. position" value={view.cur.position ? view.cur.position.toFixed(1) : '—'} sub={<Vs pct={pctChange(view.cur.position, view.prev?.position)} label={prevLabel} invert />} />
          </section>

          <section class="card">
            <div class="card-head">
              <h2>Total clicks, all sites, {rangeLabel}</h2>
            </div>
            <LineChart days={view.daily} label={`Total daily clicks across all sites, ${rangeLabel}`} />
          </section>

          <section class="card">
            <div class="card-head">
              <h2>Sites</h2>
              <span class="muted">{rangeLabel}, change {prevLabel}. Click a site for details.</span>
            </div>
            <div class="table-wrap">
              <table class="data-table sites-table">
                <thead>
                  <tr>
                    <SortTh label="Site" k="label" sort={sort} onSort={sortBy} />
                    <SortTh label="Clicks" k="clicks" sort={sort} onSort={sortBy} right />
                    <SortTh label="Change" k="change" sort={sort} onSort={sortBy} right />
                    <SortTh label="Impr." k="impressions" sort={sort} onSort={sortBy} right />
                    <SortTh label="CTR" k="ctr" sort={sort} onSort={sortBy} right />
                    <SortTh label="Pos." k="position" sort={sort} onSort={sortBy} right />
                    <th scope="col">Trend</th>
                    <th scope="col" class="r">
                      Indexed
                    </th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr key={r.site.siteUrl}>
                      <th scope="row" class="site-cell">
                        <a href={detailUrl(r.site.siteUrl)}>{r.site.label}</a>
                        <span class="muted cell-sub">{r.site.siteUrl.startsWith('sc-domain:') ? 'Domain' : 'URL prefix'}</span>
                      </th>
                      {r.cur ? (
                        <>
                          <td class="r num">{compact(r.cur.clicks)}</td>
                          <td class="r">
                            <Delta pct={r.change} />
                          </td>
                          <td class="r num">{compact(r.cur.impressions)}</td>
                          <td class="r num">{(r.cur.ctr * 100).toFixed(1)}%</td>
                          <td class="r num">{r.cur.position ? r.cur.position.toFixed(1) : '—'}</td>
                          <td>
                            <Sparkline values={r.spark} width={96} height={24} tone={r.change === null || Math.round(r.change) === 0 ? 'flat' : r.change > 0 ? 'up' : 'down'} />
                          </td>
                        </>
                      ) : (
                        <td colSpan={6} class="muted">
                          {r.error ? '' : running ? <span class="skeleton" style={{ display: 'inline-block', width: '160px', height: '12px' }} /> : 'No data yet'}
                        </td>
                      )}
                      <td class="r num">{r.index ? `${r.index.indexed}/${r.index.checked}` : <span class="muted">—</span>}</td>
                      <td class="status-cell">
                        {r.error ? (
                          <span class="tag tag-drop">⚠ {r.error.status === 403 ? 'Lost access' : 'Error'}</span>
                        ) : (
                          <>
                            {r.newAlerts > 0 && <span class="tag tag-drop">{r.newAlerts} new alert{r.newAlerts > 1 ? 's' : ''}</span>}
                            {r.index && r.index.indexed < r.index.checked && <span class="tag tag-drop">⊘ {r.index.checked - r.index.indexed} not indexed</span>}
                            {r.sitemapIssues > 0 && <span class="tag tag-warn">Sitemap issues</span>}
                            {!r.newAlerts && !r.sitemapIssues && !(r.index && r.index.indexed < r.index.checked) && r.cur && <span class="muted">✓ OK</span>}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div class="movers">
            <section class="card">
              <div class="card-head">
                <h2>Top queries</h2>
                <span class="muted">all sites, last 28 days</span>
              </div>
              {view.queries.length ? (
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Query</th>
                        <th scope="col">Site</th>
                        <th scope="col" class="r">
                          Clicks
                        </th>
                        <th scope="col" class="r">
                          Pos.
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.queries.map((q) => (
                        <tr key={q.siteUrl + q.key}>
                          <td class="wrap-cell">{q.key}</td>
                          <td class="muted ellipsis">{q.label}</td>
                          <td class="r num">{compact(q.clicks)}</td>
                          <td class="r num">{q.position.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p class="muted">{running ? 'Loading…' : 'No query data yet.'}</p>
              )}
            </section>

            <section class="card">
              <div class="card-head">
                <h2>Top pages</h2>
                <span class="muted">all sites, last 7 days vs the 7 before</span>
              </div>
              {view.pages.length ? (
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Page</th>
                        <th scope="col">Site</th>
                        <th scope="col" class="r">
                          Clicks
                        </th>
                        <th scope="col" class="r">
                          Change
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.pages.map((pg) => {
                        const d = pg.clicks - pg.prevClicks;
                        return (
                          <tr key={pg.page}>
                            <td class="ellipsis">
                              <a href={pg.page} target="_blank" rel="noopener noreferrer" title={pg.page}>
                                {shortPath(pg.page)}
                              </a>
                            </td>
                            <td class="muted ellipsis">{pg.label}</td>
                            <td class="r num">{compact(pg.clicks)}</td>
                            <td class="r">
                              <span class={`delta ${d < 0 ? 'delta-down' : d > 0 ? 'delta-up' : 'delta-flat'}`}>
                                {d < 0 ? `▼ −${compact(-d)}` : d > 0 ? `▲ +${compact(d)}` : '0'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p class="muted">{running ? 'Loading…' : 'No page data yet.'}</p>
              )}
            </section>
          </div>

          <div class="movers">
            <BarCard title="Countries" note="clicks, last 28 days" rows={view.countries} name={countryName} empty={running ? 'Loading…' : 'No country data yet.'} />
            <BarCard title="Devices" note="clicks, last 28 days" rows={view.devices} name={deviceName} empty={running ? 'Loading…' : 'No device data yet.'} />
          </div>

          <section class="card">
            <div class="card-head">
              <h2>Sitemaps</h2>
              <span class="muted">
                {view.sitemaps.length} submitted · {view.sitemaps.filter((m) => m.errors > 0).length} with errors · {view.sitemaps.filter((m) => m.warnings > 0).length} with warnings
              </span>
            </div>
            {view.sitemaps.length ? (
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Sitemap</th>
                      <th scope="col">Site</th>
                      <th scope="col" class="r">
                        URLs
                      </th>
                      <th scope="col" class="r">
                        Errors
                      </th>
                      <th scope="col" class="r">
                        Warnings
                      </th>
                      <th scope="col">Last read</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...view.sitemaps]
                      .sort((a, b) => b.errors - a.errors || b.warnings - a.warnings || a.label.localeCompare(b.label))
                      .slice(0, 30)
                      .map((m) => (
                        <tr key={m.siteUrl + m.path}>
                          <td class="ellipsis">
                            <a href={m.path} target="_blank" rel="noopener noreferrer" title={m.path}>
                              {shortPath(m.path)}
                            </a>
                            {m.isIndex && <span class="muted"> (index)</span>}
                          </td>
                          <td class="muted ellipsis">{m.label}</td>
                          <td class="r num">{m.submitted ? compact(m.submitted) : '—'}</td>
                          <td class={`r num${m.errors ? ' delta-down' : ''}`}>{m.errors}</td>
                          <td class={`r num${m.warnings ? ' warn-text' : ''}`}>{m.warnings}</td>
                          <td class="muted">{m.isPending ? 'Pending' : m.lastDownloaded ? shortDate(m.lastDownloaded.slice(0, 10)) : '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="muted">{running ? 'Loading…' : 'No sitemaps submitted, or none could be read.'}</p>
            )}
          </section>

          {view.alerts.length > 0 && (
            <section class="card">
              <h2>Recent alerts</h2>
              <ul class="alert-history">
                {view.alerts.map((a) => (
                  <li key={a.id}>
                    <span class="muted num">{shortDate(a.date)}</span> {a.isNew && <span class="tag tag-drop">new</span>}{' '}
                    <a href={detailUrl(a.siteUrl)}>{a.message}</a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p class="muted footnote">
            Search Console hides anonymized queries, so query totals are lower than site totals. Google's API has no data for the Page indexing
            report, Core Web Vitals, links or manual actions — open a site in{' '}
            {view.tracked[0] ? (
              <a href={searchConsoleUrl(view.tracked[0].siteUrl)} target="_blank" rel="noopener noreferrer">
                Search Console
              </a>
            ) : (
              'Search Console'
            )}{' '}
            for those. "Indexed" is the daily URL Inspection of each site's top pages.
          </p>
        </>
      )}
    </main>
  );
}

function sortRows(rows: Row[], key: SortKey, dir: 1 | -1): Row[] {
  const val = (r: Row): number | string | null => {
    if (key === 'label') return r.site.label;
    if (key === 'change') return r.change;
    return r.cur ? r.cur[key] || null : null;
  };
  return [...rows].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va === null && vb === null) return a.site.label.localeCompare(b.site.label);
    if (va === null) return 1; // rows without data always last
    if (vb === null) return -1;
    if (typeof va === 'string') return va.localeCompare(vb as string) * dir;
    return ((va as number) - (vb as number)) * dir;
  });
}

function SortTh({ label, k, sort, onSort, right }: { label: string; k: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort: (k: SortKey) => void; right?: boolean }) {
  const active = sort.key === k;
  return (
    <th scope="col" class={right ? 'r' : undefined} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" class="sort-btn" onClick={() => onSort(k)}>
        {label}
        <span aria-hidden="true" class="sort-ind">
          {active ? (sort.dir === 1 ? '↑' : '↓') : ''}
        </span>
      </button>
    </th>
  );
}

function Vs({ pct, label, invert }: { pct: number | null; label: string; invert?: boolean }) {
  return (
    <>
      <Delta pct={pct} invert={invert} digits={Math.abs(pct ?? 0) < 10 ? 1 : 0} /> <span class="muted">{label}</span>
    </>
  );
}
