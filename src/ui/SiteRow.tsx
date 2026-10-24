import type { Site, SiteError } from '@/lib/types';
import { compact, type SiteSummary } from '@/lib/summary';
import { Delta } from './Delta';
import { Sparkline } from './Sparkline';

type Props = {
  site: Site;
  summary: SiteSummary | null;
  error?: SiteError;
  loading?: boolean;
  onOpen: () => void;
};

export function SiteRow({ site, summary, error, loading, onOpen }: Props) {
  const pct = summary?.changePct ?? null;
  const tone = pct === null || Math.round(pct) === 0 ? 'flat' : pct > 0 ? 'up' : 'down';
  return (
    <li>
      <button type="button" class={`site-row${error ? ' site-row-error' : ''}`} onClick={onOpen}>
        <span class="site-name">
          {summary?.hasAlert && <span class="alert-dot" aria-label="Has new alert" />}
          <span class="site-label" title={site.siteUrl}>
            {site.label}
          </span>
          {error ? (
            <span class="site-sub site-sub-error">⚠ {error.status === 403 ? 'Lost access' : error.message}</span>
          ) : summary ? (
            <span class="site-sub">{compact(summary.latestImpressions)} impr.</span>
          ) : loading ? (
            <span class="skeleton" style={{ width: '60px', height: '10px', display: 'inline-block' }} />
          ) : (
            <span class="site-sub">No data yet</span>
          )}
        </span>
        {summary && !error ? (
          <>
            <Sparkline values={summary.spark} tone={tone} />
            <span class="site-clicks">
              <span class="num">{compact(summary.latestClicks)}</span>
              <Delta pct={pct} />
            </span>
          </>
        ) : (
          <span />
        )}
      </button>
    </li>
  );
}
