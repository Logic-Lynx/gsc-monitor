# Pulsebar — Search Console monitor (Chrome extension)

Install, sign in with Google, done: every Search Console property in your account is loaded automatically into one **all-sites dashboard** (totals, combined chart, sortable sites table, top queries, top pages, countries, devices, sitemaps, alerts). Plus a toolbar popup, traffic-drop alerts, de-index alerts (URL Inspection) and a per-site detail page. Manifest V3 · WXT · Preact · TypeScript. No server: data stays in `chrome.storage.local`.

See [PLAN.md](PLAN.md) for the product spec.

## 1. Google Cloud setup (once, ~30 min)

1. [Google Cloud Console](https://console.cloud.google.com/) → new project **Pulsebar** → *APIs & Services → Library* → enable **Google Search Console API**.
2. *OAuth consent screen*: External, app name, support email, add scope `https://www.googleapis.com/auth/webmasters.readonly`, add your Gmail (and beta users, max 100) as **test users**.
3. *Credentials → Create credentials → OAuth client ID* → type **Chrome Extension** → Item ID:

   ```
   pgipabjlancjpfehglifajoaahbccico
   ```

   This ID is fixed by the public key in `keys/extension-key.json` (do not regenerate it unless you also update the OAuth client).
4. Copy `.env.example` to `.env` and paste the client ID:

   ```
   WXT_GOOGLE_CLIENT_ID=1234567890-xxxx.apps.googleusercontent.com
   ```

## 2. Build and load

```bash
npm install
npm run build          # -> .output/chrome-mv3
```

Chrome → `chrome://extensions` → enable *Developer mode* → **Load unpacked** → select `.output/chrome-mv3`. The onboarding tab opens: **Sign in with Google** → all properties are tracked and the tab turns into the dashboard (it fills in site by site). Pin Pulsebar in the toolbar. To hide a property, untick it in Settings; new properties are added automatically (toggle in Settings).

`npm run dev` does the same with hot reload (opens a separate Chrome profile).

If sign-in says the client ID is not set up, `.env` is missing or you forgot to rebuild after editing it.

## 3. Scripts

| Command | What it does |
|---|---|
| `npm run build` | Production build (with the fixed key → stable ID) |
| `npm test` | Vitest unit tests (dates, alert math, top pages, index-watch selection) |
| `npm run compile` | TypeScript type check |
| `npm run contrast` | WCAG AA contrast check of all color tokens, light + dark |
| `npm run test:e2e` | Loads the built extension in Chromium with faked Google APIs and runs the full flow (needs Playwright: `npx playwright install chromium`) |
| `npm run screenshots` | Demo-data screenshots of every page → `.output/screenshots` |
| `npm run zip` | Zip **with** key — for testers loading unpacked (same ID, same OAuth client) |
| `npm run zip:store` | Zip **without** key — the Chrome Web Store rejects manifests with `key` |
| `npm run icons` | Regenerate toolbar icons |

Demo data (no Google account needed): open `chrome-extension://pgipabjlancjpfehglifajoaahbccico/dashboard.html?demo`, `popup.html?demo` or `detail.html?demo`.

## 4. How it works

- **Refresh** (`src/lib/refresh.ts`): every 6/12/24 h (`chrome.alarms`) and on browser startup. First the property list is synced (new properties auto-tracked). Then per tracked site, in sequence: 1 by-date query (63 days kept, `dataState: final`) + 2 by-page queries (last 7 days vs the 7 before) + query, country and device breakdowns (last 28 days) + the sitemaps list. A failing breakdown/sitemaps call does not fail the site. `dataThrough` = the newest date Google returned, shown as "Data through …"; days Google omits are filled with 0.
- **Drop alert** (`src/lib/alerts.ts`): latest day vs the average of the 7 days before; skipped if that average < min daily clicks; fires at ≤ −threshold %; one per site per date. Gain alerts mirror it when enabled.
- **Index watch**: once a day per site, top N pages by clicks (last 28 days) plus up to 10 previously indexed pages that fell out of the top N, inspected 10 at a time with a 1 s pause, capped at 1,900 calls/site/day. Progress is saved after each batch and resumed by a 30-min alarm if Chrome stops the service worker. Alerts only on PASS → not PASS, with Google's coverage state in the message.
- **Errors**: 401 → drop cached token, retry once, then "Sign in again" (badge `!`); 403 → that site shows "Lost access", others continue; 429/5xx → exponential backoff (honours `Retry-After`); offline → cached data + offline note.
- **Badge** = unseen alerts. Opening the popup (or a site's detail page / its notification) marks them seen.

```
src/
  entrypoints/  background.ts · dashboard/ · popup/ · options/ · detail/ · onboarding/ · privacy/
  lib/          auth.ts · gsc.ts · dates.ts · alerts.ts · aggregate.ts · refresh.ts · storage.ts · notify.ts · summary.ts · mock.ts
  ui/           tokens.css · base.css · page.css · Sparkline · SiteRow · StatCard · LineChart · BarCard · SitePicker · Delta
tests/          *.test.ts (Vitest) · e2e/ (Playwright)
```

## 5. Publishing

1. The Web Store assigns the listed item its **own ID**. After the first upload, create a second *Chrome Extension* OAuth client for that store ID and build the store zip with it: `WXT_GOOGLE_CLIENT_ID=<store client id> npm run zip:store`.
2. Privacy policy: the page `privacy.html` ships in the extension; host the same text on your domain for the store listing and OAuth verification.
3. Start OAuth verification early (sensitive scope; needs homepage, privacy policy, domain verification, demo video).

## Known limits

- Google's API has **no** endpoint for the Page indexing (coverage) report, Core Web Vitals, enhancements, links, manual actions or security issues, so no extension can show them without scraping. "Indexed" on the dashboard is the daily URL Inspection of each site's top pages.
- Search Console hides anonymized queries, so query totals are lower than site totals.
- Alerts run only while Chrome is open (caught up on next start).
- Only finalized data is used (`dataState: final`), so the newest 2–3 days are not shown; partial "fresh" data is not displayed yet.
- One Google account at a time.
