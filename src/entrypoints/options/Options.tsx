import { useState } from 'preact/hooks';
import { signIn, signOut } from '@/lib/auth';
import * as storage from '@/lib/storage';
import { relativeTime } from '@/lib/summary';
import type { Settings } from '@/lib/types';
import { SitePicker } from '@/ui/SitePicker';
import { send, useStorage } from '@/ui/useStorage';

export function Options() {
  const data = useStorage(['settings', 'authStatus', 'refreshStatus']);
  const [status, setStatus] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return <main class="page" aria-busy="true" />;
  const { settings, authStatus, refreshStatus } = data;
  const signedIn = authStatus === 'signed_in';

  const save = async (patch: Partial<Settings>) => {
    await storage.update('settings', (s) => ({ ...s, ...patch, notify: { ...s.notify, ...patch.notify } }));
    setStatus('Saved.');
    setTimeout(() => setStatus(''), 1500);
  };
  const num = (e: Event, min: number, max: number, fallback: number) => {
    const v = Math.round(Number((e.target as HTMLInputElement).value));
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  };

  const doSignIn = async () => {
    setBusy(true);
    setAuthError('');
    try {
      await signIn();
    } catch (e) {
      setAuthError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const doSignOut = async () => {
    if (!confirm('Sign out and delete all cached Search Console data from this browser?')) return;
    setBusy(true);
    await signOut();
    setBusy(false);
  };

  return (
    <main class="page">
      <header class="page-header">
        <img src="/icon/48.png" width="36" height="36" alt="" />
        <div>
          <h1>Pulsebar settings</h1>
          <p class="muted">Search Console monitor · v{chrome.runtime.getManifest().version}</p>
        </div>
      </header>

      <section class="card" aria-labelledby="acct">
        <h2 id="acct">Google account</h2>
        <p class="muted">
          {signedIn
            ? 'Connected with read-only Search Console access.'
            : authStatus === 'needs_signin'
              ? 'Google access expired or was revoked. Sign in again to resume monitoring.'
              : 'Not connected.'}
        </p>
        <div class="row-actions">
          {signedIn ? (
            <>
              <button type="button" class="btn" onClick={() => send({ type: 'refresh' })} disabled={refreshStatus.running}>
                {refreshStatus.running ? <span class="spinner" /> : null}
                {refreshStatus.running ? 'Refreshing…' : 'Refresh data now'}
              </button>
              <span class="muted">Last refresh {relativeTime(refreshStatus.finishedAt)}</span>
              <button type="button" class="btn btn-ghost" onClick={doSignOut} disabled={busy} style={{ marginLeft: 'auto' }}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" class="btn btn-primary" onClick={doSignIn} disabled={busy}>
              {busy ? <span class="spinner" /> : null} Sign in with Google
            </button>
          )}
        </div>
        {authError && (
          <div class="banner banner-warn" style={{ marginTop: '12px' }}>
            {authError}
          </div>
        )}
      </section>

      <section class="card" aria-labelledby="sites">
        <h2 id="sites">Sites to track</h2>
        <p class="muted">Changes save automatically. New sites get data on the next refresh.</p>
        <div class="field">
          <label class="field-label" for="autotrack">
            Track new properties automatically
          </label>
          <span class="field-help">Every property in your Search Console account is shown, including ones added later. Untick a site below to hide it.</span>
          <span class="field-control">
            <input id="autotrack" type="checkbox" checked={settings.autoTrackNew} onChange={(e) => save({ autoTrackNew: (e.target as HTMLInputElement).checked })} />
          </span>
        </div>
        {signedIn ? <SitePicker key={authStatus} /> : <p class="muted">Sign in to load your properties.</p>}
      </section>

      <section class="card" aria-labelledby="alerts">
        <h2 id="alerts">Alerts</h2>
        <div class="field">
          <label class="field-label" for="threshold">
            Drop threshold
          </label>
          <span class="field-help">Alert when the latest day's clicks are this far below the previous 7-day average.</span>
          <span class="field-control">
            <input id="threshold" type="number" min={1} max={90} value={settings.dropThresholdPct} onChange={(e) => save({ dropThresholdPct: num(e, 1, 90, 30) })} />%
          </span>
        </div>
        <div class="field">
          <label class="field-label" for="minclicks">
            Minimum daily clicks
          </label>
          <span class="field-help">Sites whose 7-day average is below this never alert (avoids noise on small sites).</span>
          <span class="field-control">
            <input id="minclicks" type="number" min={0} max={1000000} value={settings.minDailyClicks} onChange={(e) => save({ minDailyClicks: num(e, 0, 1_000_000, 50) })} />
          </span>
        </div>
        <div class="field">
          <label class="field-label" for="refresh">
            Refresh every
          </label>
          <span class="field-help">Data is also refreshed when Chrome starts. Search Console finalizes data with a 2–3 day delay.</span>
          <span class="field-control">
            <select id="refresh" value={settings.refreshHours} onChange={(e) => save({ refreshHours: Number((e.target as HTMLSelectElement).value) as Settings['refreshHours'] })}>
              <option value={6}>6 hours</option>
              <option value={12}>12 hours</option>
              <option value={24}>24 hours</option>
            </select>
          </span>
        </div>
        <div class="field">
          <label class="field-label" for="indexpages">
            Index watch
          </label>
          <span class="field-help">Daily URL Inspection of each site's top pages by clicks (last 28 days).</span>
          <span class="field-control">
            <select id="indexpages" value={settings.indexWatchPages} onChange={(e) => save({ indexWatchPages: Number((e.target as HTMLSelectElement).value) as Settings['indexWatchPages'] })}>
              <option value={20}>Top 20 pages</option>
              <option value={50}>Top 50 pages</option>
            </select>
          </span>
        </div>
      </section>

      <section class="card" aria-labelledby="notif">
        <h2 id="notif">Notifications</h2>
        <p class="muted">Alerts always appear in the popup and on the toolbar badge; these control desktop notifications.</p>
        {(
          [
            ['drops', 'Traffic drops', 'Clicks fell below the threshold.'],
            ['deindex', 'De-indexed pages', 'A top page was indexed and now is not.'],
            ['gains', 'Traffic gains', 'Clicks rose above the threshold (also adds gain alerts).'],
            ['weekly', 'Weekly summary', 'Total clicks of the last 7 days vs the week before.'],
          ] as const
        ).map(([key, label, help]) => (
          <div class="field" key={key}>
            <label class="field-label" for={`n-${key}`}>
              {label}
            </label>
            <span class="field-help">{help}</span>
            <span class="field-control">
              <input id={`n-${key}`} type="checkbox" checked={settings.notify[key]} onChange={(e) => save({ notify: { ...settings.notify, [key]: (e.target as HTMLInputElement).checked } })} />
            </span>
          </div>
        ))}
      </section>

      <p class="status-line" role="status">
        {status}
      </p>
      <p class="muted" style={{ fontSize: '12px' }}>
        Pulsebar reads Search Console data read-only and stores it only in this browser. <a href="/privacy.html">Privacy policy</a>
      </p>
    </main>
  );
}
