import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';
import { loadEnv } from 'vite';
import { readFileSync } from 'node:fs';

// The fixed key keeps the extension ID stable for unpacked/dev installs, which
// the "Chrome Extension" OAuth client is tied to. The Chrome Web Store rejects
// manifests with a "key", so `npm run zip:store` (PULSEBAR_STORE=1) omits it.
const extensionKey: { id: string; key: string } = JSON.parse(
  readFileSync(new URL('./keys/extension-key.json', import.meta.url), 'utf8'),
);

export default defineConfig({
  srcDir: 'src',
  outDir: '.output',
  vite: () => ({ plugins: [preact()] }),
  zip: {
    artifactTemplate: process.env.PULSEBAR_STORE === '1' ? '{{name}}-{{version}}-store.zip' : '{{name}}-{{version}}-{{browser}}.zip',
  },
  manifest: ({ mode }) => {
    const env = loadEnv(mode, process.cwd(), 'WXT_');
    const store = process.env.PULSEBAR_STORE === '1';
    return {
      name: 'Pulsebar — Search Console Monitor',
      short_name: 'Pulsebar',
      description: 'Latest Search Console clicks for all your sites, with traffic-drop and de-index alerts. Read-only; data stays in your browser.',
      ...(store ? {} : { key: extensionKey.key }),
      permissions: ['identity', 'storage', 'alarms', 'notifications'],
      host_permissions: [
        'https://www.googleapis.com/*',
        'https://searchconsole.googleapis.com/*',
        'https://oauth2.googleapis.com/*',
      ],
      oauth2: {
        client_id: env.WXT_GOOGLE_CLIENT_ID || 'MISSING_CLIENT_ID.apps.googleusercontent.com',
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
      },
      action: { default_title: 'Pulsebar' },
    };
  },
});
