import { useState } from 'preact/hooks';
import { signIn } from '@/lib/auth';
import * as storage from '@/lib/storage';
import { SitePicker } from '@/ui/SitePicker';
import { send, useStorage } from '@/ui/useStorage';

type Step = 'connect' | 'sites' | 'done';

export function Onboarding() {
  const data = useStorage(['authStatus', 'sites']);
  const [step, setStep] = useState<Step>('connect');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!data) return <main class="page" aria-busy="true" />;
  const tracked = data.sites.filter((s) => s.tracked).length;
  const current: Step = step === 'connect' && data.authStatus === 'signed_in' && tracked === 0 ? 'sites' : step;

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      await signIn();
      // Re-auth after expiry: sites are already chosen, go straight to the end.
      const sites = await storage.get('sites');
      if (sites.some((s) => s.tracked)) {
        void send({ type: 'refresh' });
        setStep('done');
      } else setStep('sites');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    void send({ type: 'refresh' });
    setStep('done');
  };

  const steps: [Step, string][] = [
    ['connect', 'Connect'],
    ['sites', 'Pick sites'],
    ['done', 'Done'],
  ];
  const idx = steps.findIndex(([s]) => s === current);

  return (
    <main class="page onboarding">
      <header class="page-header">
        <img src="/icon/128.png" width="44" height="44" alt="" />
        <div>
          <h1>Welcome to Pulsebar</h1>
          <p class="muted">Search Console clicks, drop alerts and index watch — right in your toolbar.</p>
        </div>
      </header>

      <ol class="steps" aria-label="Setup steps">
        {steps.map(([s, label], i) => (
          <li key={s} class={i === idx ? 'step-on' : i < idx ? 'step-done' : ''} aria-current={i === idx ? 'step' : undefined}>
            <span class="step-num">{i < idx ? '✓' : i + 1}</span> {label}
          </li>
        ))}
      </ol>

      {current === 'connect' && (
        <section class="card">
          <h2>Connect Google Search Console</h2>
          <p class="muted">Pulsebar asks for one permission: read-only access to your Search Console data.</p>
          <ul class="facts">
            <li>✓ Read-only — Pulsebar cannot change anything in Search Console.</li>
            <li>✓ Your data stays in this browser. There is no Pulsebar server.</li>
            <li>✓ Sign out any time; that revokes access and deletes cached data.</li>
          </ul>
          <button type="button" class="btn btn-primary btn-lg" onClick={connect} disabled={busy}>
            {busy ? <span class="spinner" /> : null} Sign in with Google
          </button>
          {error && (
            <div class="banner banner-warn" role="alert" style={{ marginTop: '12px' }}>
              {error}
            </div>
          )}
        </section>
      )}

      {current === 'sites' && (
        <section class="card">
          <h2>Which properties should Pulsebar watch?</h2>
          <p class="muted">Tick the sites you care about. You can change this later in Settings.</p>
          <SitePicker />
          <div class="row-actions" style={{ marginTop: '16px' }}>
            <button type="button" class="btn btn-primary" onClick={finish} disabled={!tracked}>
              Track {tracked || ''} {tracked === 1 ? 'site' : 'sites'}
            </button>
          </div>
        </section>
      )}

      {current === 'done' && (
        <section class="card">
          <h2>You're all set</h2>
          <p class="muted">Pulsebar is fetching your data now. It refreshes automatically and whenever Chrome starts.</p>
          <ol class="facts">
            <li>
              Click the puzzle icon in Chrome's toolbar and <strong>pin Pulsebar</strong> so the badge is always visible.
            </li>
            <li>Open the popup to see each site's latest clicks vs its 7-day average.</li>
            <li>Tune the drop threshold and notifications in Settings.</li>
          </ol>
          <div class="row-actions">
            <button type="button" class="btn btn-primary" onClick={() => chrome.runtime.openOptionsPage()}>
              Open settings
            </button>
            <button type="button" class="btn" onClick={() => window.close()}>
              Close this tab
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

