import { useEffect, useMemo } from 'preact/hooks';
import { dayChange, shortPath } from '@/lib/alerts';
import { longDate, shortDate } from '@/lib/dates';
import { searchConsoleUrl } from '@/lib/gsc';
import { isDemo, mockSchema } from '@/lib/mock';
import { countryName, deviceName } from '@/lib/aggregate';
import { compact, dropWindowStart, relativeTime, splitMovers } from '@/lib/summary';
import type { IndexRun, IndexState, Settings, TopPage } from '@/lib/types';
import { BarCard } from '@/ui/BarCard';
import { Delta } from '@/ui/Delta';
import { LineChart } from '@/ui/LineChart';
import { StatCard } from '@/ui/StatCard';
import { send, useStorage } from '@/ui/useStorage';

const KEYS = ['sites', 'siteData', 'siteErrors', 'alerts', 'settings', 'indexState', 'indexRuns', 'refreshStatus'] as const;

function siteParam(): string {
  return new URLSearchParams(location.search).get('site') ?? '';
}

function go(siteUrl: string) {
  const u = new URL(location.href);
  u.searchParams.set('site', siteUrl);
  location.href = u.toString();
}

export function Detail() {
  const demo = isDemo();
  const live = useStorage([...KEYS]);
  const data = demo ? { ...mockSchema(), refreshStatus: { running: false } } : live;
  const tracked = data?.sites.filter((s) => s.tracked) ?? [];
  const siteUrl = siteParam() || (demo ? 'https://kitchenpicks.example/' : tracked[0]?.siteUrl) || '';
  const site = data?.sites.find((s) => s.siteUrl === siteUrl);

  useEffect(() => {
    if (siteUrl && !demo) void send({ type: 'markSeen', siteUrl });
  }, [siteUrl]);
  useEffect(() => {
    document.title = `${site?.label ?? 'Site'} — Pulsebar`;
  }, [site?.label]);

  const sd = data?.siteData[siteUrl];
  const movers = useMemo(() => splitMovers(sd?.topPages ?? []), [sd]);

  if (!data) return <main class="page" aria-busy="true" />;
  if (!site) {
    return (
      <main class="page">
        <h1>Site not found</h1>
        <p class="muted">This property is not in your tracked list. Choose sites in Settings.</p>
        <p>
          <button type="button" class="btn btn-primary" onClick={() => chrome.runtime.openOptionsPage()}>
            Open settings
          </button>
        </p>
      </main>
    );
  }

  const error = data.siteErrors[siteUrl];
  const siteAlerts = data.alerts.filter((a) => a.siteUrl === siteUrl).slice(0, 5);
  const recentAlerts = siteAlerts.filter((a) => sd && a.date >= shortWindow(sd.dataThrough));
  const days = sd?.days.slice(-28) ?? [];
  const clicks = sd ? dayChange(sd.days, sd.dataThrough, 'clicks') : null;
  const impr = sd ? dayChange(sd.days, sd.dataThrough, 'impressions') : null;
  const ctr = sd ? dayChange(sd.days, sd.dataThrough, 'ctr') : null;
  const pos = sd ? dayChange(sd.days, sd.dataThrough, 'position') : null;
  const shadeFrom = clicks && clicks.changePct !== null && clicks.changePct <= -data.settings.dropThresholdPct
    ? dropWindowStart(days, clicks.baseline, data.settings.dropThresholdPct)
    : undefined;

  return (
    <main class="page detail">
      <header class="detail-header">
        <div class="detail-title">
          <h1>{site.label}</h1>
          <p class="muted">
            {site.siteUrl.startsWith('sc-domain:') ? 'Domain property' : 'URL-prefix property'}
            {sd?.dataThrough && <> · Data through {longDate(sd.dataThrough)}</>}
            {sd && <> · fetched {relativeTime(sd.fetchedAt)}</>}
          </p>
        </div>
        <div class="row-actions">
          <a class="btn btn-ghost" href={chrome.runtime.getURL('/dashboard.html')}>
            ← All sites
          </a>
          {tracked.length > 1 && (
            <select aria-label="Switch site" value={siteUrl} onChange={(e) => go((e.target as HTMLSelectElement).value)}>
              {tracked.map((s) => (
                <option key={s.siteUrl} value={s.siteUrl}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
          <a class="btn" href={searchConsoleUrl(siteUrl)} target="_blank" rel="noopener noreferrer">
            Open in GSC <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>

      {error && (
        <div class="banner banner-warn" role="alert">
          ⚠ {error.status === 403 ? 'Your Google account no longer has access to this property.' : `Search Console error: ${error.message}`}{' '}
          (last tried {relativeTime(error.at)})
        </div>
      )}
      {recentAlerts.map((a) => (
        <div key={a.id} class={`banner ${a.kind === 'gain' ? 'banner-info' : 'banner-drop'}`} role="status">
          <strong aria-hidden="true">{a.kind === 'gain' ? '▲' : a.kind === 'drop' ? '▼' : '⊘'}</strong>
          <span>
            {a.message} <span class="muted">({shortDate(a.date)})</span>
          </span>
        </div>
      ))}

      {!sd || !sd.dataThrough ? (
        <section class="card">
          <h2>{data.refreshStatus.running ? 'Fetching data…' : 'No data yet'}</h2>
          <p class="muted">
            {data.refreshStatus.running
              ? 'This page updates automatically when the refresh finishes.'
              : 'Search Console has no finalized data for this property yet, or it has not been refreshed.'}
          </p>
        </section>
      ) : (
        <>
          <section class="stats" aria-label={`Latest day (${longDate(sd.dataThrough)}) vs 7-day average`}>
            <StatCard label="Clicks" value={compact(clicks?.latest ?? 0)} sub={<Change pct={clicks?.changePct ?? null} base={compact(clicks?.baseline ?? 0)} />} />
            <StatCard label="Impressions" value={compact(impr?.latest ?? 0)} sub={<Change pct={impr?.changePct ?? null} base={compact(impr?.baseline ?? 0)} />} />
            <StatCard label="CTR" value={`${((ctr?.latest ?? 0) * 100).toFixed(1)}%`} sub={<Change pct={ctr?.changePct ?? null} base={`${((ctr?.baseline ?? 0) * 100).toFixed(1)}%`} />} />
            <StatCard
              label="Avg. position"
              value={(pos?.latest ?? 0).toFixed(1)}
              sub={<Change pct={pos?.changePct ?? null} base={(pos?.baseline ?? 0).toFixed(1)} invert />}
            />
          </section>

          <section class="card">
            <div class="card-head">
              <h2>Clicks, last 28 days</h2>
              <span class="muted legend">
                <span class="legend-line" /> clicks <span class="legend-dash" /> 7-day avg
                {shadeFrom && (
                  <>
                    <span class="legend-shade" /> drop window
                  </>
                )}
              </span>
            </div>
            <LineChart days={days} baseline={clicks?.baseline} shadeFrom={shadeFrom} label={`Daily clicks for ${site.label}, last 28 days`} />
          </section>

          <div class="movers">
            <MoversTable title="Biggest losers" rows={movers.losers} empty="No pages lost clicks." />
            <MoversTable title="Biggest gainers" rows={movers.gainers} empty="No pages gained clicks." />
          </div>
          <p class="muted footnote">Pages: last 7 days vs the 7 days before, through {shortDate(sd.dataThrough)}.</p>

          <section class="card">
            <div class="card-head">
              <h2>Top queries</h2>
              <span class="muted">last 28 days</span>
            </div>
            {sd.queries?.length ? (
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Query</th>
                      <th scope="col" class="r">
                        Clicks
                      </th>
                      <th scope="col" class="r">
                        Impr.
                      </th>
                      <th scope="col" class="r">
                        CTR
                      </th>
                      <th scope="col" class="r">
                        Pos.
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sd.queries.slice(0, 25).map((q) => (
                      <tr key={q.key}>
                        <td class="wrap-cell">{q.key}</td>
                        <td class="r num">{compact(q.clicks)}</td>
                        <td class="r num">{compact(q.impressions)}</td>
                        <td class="r num">{(q.ctr * 100).toFixed(1)}%</td>
                        <td class="r num">{q.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="muted">No query data yet (refresh to load it).</p>
            )}
          </section>

          <div class="movers">
            <BarCard title="Countries" note="clicks, last 28 days" rows={(sd.countries ?? []).slice(0, 10)} name={countryName} empty="No country data yet." />
            <BarCard title="Devices" note="clicks, last 28 days" rows={sd.devices ?? []} name={deviceName} empty="No device data yet." />
          </div>

          <section class="card">
            <div class="card-head">
              <h2>Sitemaps</h2>
              <span class="muted">{sd.sitemaps ? `${sd.sitemaps.length} submitted` : ''}</span>
            </div>
            {sd.sitemaps?.length ? (
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Sitemap</th>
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
                    {sd.sitemaps.map((m) => (
                      <tr key={m.path}>
                        <td class="wrap-cell">
                          <a href={m.path} target="_blank" rel="noopener noreferrer">
                            {m.path}
                          </a>
                          {m.isIndex && <span class="muted"> (index)</span>}
                        </td>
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
              <p class="muted">{sd.sitemaps ? 'No sitemaps submitted for this property.' : 'Sitemaps could not be read (refresh to retry).'}</p>
            )}
          </section>
        </>
      )}

      <IndexCard state={data.indexState[siteUrl]} run={data.indexRuns[siteUrl]} settings={data.settings} />

      {siteAlerts.length > 0 && (
        <section class="card">
          <h2>Recent alerts</h2>
          <ul class="alert-history">
            {siteAlerts.map((a) => (
              <li key={a.id}>
                <span class="muted num">{shortDate(a.date)}</span> {a.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function shortWindow(dataThrough: string): string {
  const d = new Date(dataThrough + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 3);
  return d.toISOString().slice(0, 10);
}

function Change({ pct, base, invert }: { pct: number | null; base: string; invert?: boolean }) {
  return (
    <>
      <Delta pct={pct} invert={invert} digits={Math.abs(pct ?? 0) < 10 ? 1 : 0} /> <span class="muted">vs {base} avg</span>
    </>
  );
}

function MoversTable({ title, rows, empty }: { title: string; rows: (TopPage & { delta: number })[]; empty: string }) {
  return (
    <section class="card movers-card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p class="muted">{empty}</p>
      ) : (
        <table class="movers-table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col" class="r">
                Prev 7d
              </th>
              <th scope="col" class="r">
                Last 7d
              </th>
              <th scope="col" class="r">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.page}>
                <td class="page-cell">
                  <a href={r.page} target="_blank" rel="noopener noreferrer" title={r.page}>
                    {shortPath(r.page)}
                  </a>
                </td>
                <td class="r num">{compact(r.prevClicks)}</td>
                <td class="r num">{compact(r.clicks)}</td>
                <td class="r">
                  <span class={`delta ${r.delta < 0 ? 'delta-down' : 'delta-up'}`}>{r.delta < 0 ? `▼ −${compact(-r.delta)}` : `▲ +${compact(r.delta)}`}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function IndexCard({ state, run, settings }: { state?: IndexState; run?: IndexRun; settings: Settings }) {
  const pages = run?.pages ?? [];
  const checked = pages.filter((p) => state?.[p]);
  const indexed = checked.filter((p) => state?.[p]?.verdict === 'PASS');
  const notIndexed = checked.filter((p) => state?.[p]?.verdict !== 'PASS');
  const pending = run?.queue.length ?? 0;
  return (
    <section class="card">
      <div class="card-head">
        <h2>
          Index check:{' '}
          {checked.length ? (
            <span class="num">
              {indexed.length}/{checked.length} indexed
            </span>
          ) : (
            <span class="muted">not run yet</span>
          )}
        </h2>
        {run && (
          <span class="muted">
            {pending ? `Checking… ${pending} left` : `Checked ${shortDate(run.date)}`} · top {settings.indexWatchPages} pages by clicks
          </span>
        )}
      </div>
      {!run && <p class="muted">Pulsebar inspects each site's top pages once a day with the URL Inspection API and alerts when an indexed page drops out.</p>}
      {notIndexed.length > 0 ? (
        <ul class="index-list">
          {notIndexed.map((p) => (
            <li key={p}>
              <span class="delta delta-down" aria-hidden="true">
                ⊘
              </span>{' '}
              <a href={p} target="_blank" rel="noopener noreferrer">
                {shortPath(p)}
              </a>{' '}
              <span class="muted">— {state?.[p]?.coverageState || state?.[p]?.verdict}</span>
            </li>
          ))}
        </ul>
      ) : (
        checked.length > 0 && <p class="muted">✓ All checked pages are indexed.</p>
      )}
    </section>
  );
}
