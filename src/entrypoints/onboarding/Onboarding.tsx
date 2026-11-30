import { useState } from 'preact/hooks';
import { signIn } from '@/lib/auth';
import { syncSites } from '@/lib/refresh';
import { send, useStorage } from '@/ui/useStorage';

/**
 * One-step setup: sign in with Google, then every Search Console property is
 * tracked and this tab becomes the all-sites dashboard. Sites can be hidden
 * later in Settings.
 */
export function Onboarding() {
  const data = useStorage(['authStatus']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!data) return <main class="page" aria-busy="true" />;

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      await signIn();
      await syncSites();
      void send({ type: 'refresh' });
      location.replace(chrome.runtime.getURL('/dashboard.html'));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main class="page onboarding">
      <header class="page-header">
        <img src="/icon/128.png" width="44" height="44" alt="" />
        <div>
          <h1>Welcome to Pulsebar</h1>
          <p class="muted">All your Search Console properties in one place — clicks, queries, pages, countries, sitemaps and alerts.</p>
        </div>
      </header>

      <section class="card">
        <h2>{data.authStatus === 'needs_signin' ? 'Sign in again' : 'Sign in with Google to start'}</h2>
        <p class="muted">That's the only step. Every property in your Search Console account is loaded automatically.</p>
        <ul class="facts">
          <li>✓ Read-only — Pulsebar cannot change anything in Search Console.</li>
          <li>✓ Your data stays in this browser. There is no Pulsebar server.</li>
          <li>✓ Sign out any time; that revokes access and deletes cached data.</li>
        </ul>
        <button type="button" class="btn btn-primary btn-lg" onClick={connect} disabled={busy}>
          {busy ? <span class="spinner" /> : null} {busy ? 'Connecting…' : 'Sign in with Google'}
        </button>
        {error && (
          <div class="banner banner-warn" role="alert" style={{ marginTop: '12px' }}>
            {error}
          </div>
        )}
      </section>
    </main>
  );
}
