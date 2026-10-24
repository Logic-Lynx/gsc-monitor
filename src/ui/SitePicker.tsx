import { useEffect, useState } from 'preact/hooks';
import { AuthError } from '@/lib/auth';
import { GscError, listSites } from '@/lib/gsc';
import * as storage from '@/lib/storage';
import type { Site } from '@/lib/types';
import { useStorage } from './useStorage';

const PERMISSION: Record<string, string> = {
  siteOwner: 'Owner',
  siteFullUser: 'Full',
  siteRestrictedUser: 'Restricted',
};

/** Loads the user's properties from Search Console and lets them tick which to track. */
export function SitePicker({ autoLoad = true }: { autoLoad?: boolean }) {
  const stored = useStorage(['sites']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const remote = await listSites();
      await storage.update('sites', (prev) => {
        const tracked = new Map(prev.map((s) => [s.siteUrl, s.tracked]));
        // First load: nothing chosen yet -> leave everything unticked.
        return remote.map((s) => ({ ...s, tracked: tracked.get(s.siteUrl) ?? false }));
      });
    } catch (e) {
      setError(
        e instanceof AuthError
          ? 'Not signed in to Google.'
          : e instanceof GscError
            ? `Search Console error (${e.status}): ${e.message}`
            : navigator.onLine
              ? `Could not load properties: ${(e as Error).message}`
              : 'You are offline.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoLoad) void load();
  }, []);

  const sites = stored?.sites ?? [];
  const q = query.trim().toLowerCase();
  const visible = q ? sites.filter((s) => s.siteUrl.toLowerCase().includes(q)) : sites;
  const trackedCount = sites.filter((s) => s.tracked).length;

  const setTracked = (urls: Set<string>, tracked: boolean) =>
    storage.update('sites', (prev) => prev.map((s): Site => (urls.has(s.siteUrl) ? { ...s, tracked } : s)));

  return (
    <div class="picker">
      <div class="picker-bar">
        <input
          type="search"
          placeholder="Filter properties"
          aria-label="Filter properties"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
        <button type="button" class="btn" onClick={() => setTracked(new Set(visible.map((s) => s.siteUrl)), true)} disabled={!visible.length}>
          Select all
        </button>
        <button type="button" class="btn" onClick={() => setTracked(new Set(visible.map((s) => s.siteUrl)), false)} disabled={!visible.length}>
          Clear
        </button>
        <button type="button" class="btn btn-ghost" onClick={load} disabled={loading}>
          {loading ? <span class="spinner" /> : null} Reload list
        </button>
      </div>
      <p class="muted picker-count" aria-live="polite">
        {loading && !sites.length ? 'Loading your Search Console properties…' : `${trackedCount} of ${sites.length} properties tracked`}
      </p>
      {error && <div class="banner banner-warn">{error}</div>}
      <ul class="picker-list">
        {visible.map((s) => (
          <li key={s.siteUrl}>
            <label class="picker-item">
              <input type="checkbox" checked={s.tracked} onChange={(e) => setTracked(new Set([s.siteUrl]), (e.target as HTMLInputElement).checked)} />
              <span class="picker-label">{s.label}</span>
              <span class="picker-meta muted">
                {s.siteUrl.startsWith('sc-domain:') ? 'Domain' : 'URL prefix'} · {PERMISSION[s.permission] ?? s.permission}
              </span>
            </label>
          </li>
        ))}
        {!loading && !sites.length && !error && <li class="muted picker-empty">No properties found in this Google account.</li>}
      </ul>
    </div>
  );
}
