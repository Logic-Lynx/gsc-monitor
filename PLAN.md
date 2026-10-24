# GSC Monitor Chrome Extension — Development Plan

Oct 24, 2026 · @Qasim Ishfaq

Working name in code: **Pulsebar** (rename later in `wxt.config.ts` and the UI strings).

## Product scope

The MVP is a Chrome extension that shows every Search Console property's latest clicks in a popup and alerts on traffic drops and de-indexed pages. Everything runs in the browser; there is no backend server.

### MVP features (in)

| # | Feature | Where |
|---|---------|-------|
| 1 | Sign in with Google (read-only Search Console scope) | Onboarding page |
| 2 | List all GSC properties; user picks which to track | Options page |
| 3 | Popup: per site latest-day clicks, change vs 7-day average, sparkline | Popup |
| 4 | Totals row: clicks, impressions, alert count | Popup |
| 5 | Drop alert: clicks below 7-day average by X% (default 30%) | Background + notification |
| 6 | Site detail: 28-day chart, CTR, position, top 3 losing and 2 gaining pages | Detail page (new tab) |
| 7 | Index watch: daily URL Inspection of top N pages per site, alert when one becomes not indexed | Background |
| 8 | Badge on the toolbar icon with the open alert count | Toolbar |
| 9 | Settings: threshold, min clicks, refresh interval, notification toggles | Options page |

### Not in MVP (later)

- Weekly PDF report, multiple Google accounts, client tags
- Payments and license keys (Phase 7 only after validation)
- Firefox / Edge support (Edge needs a different OAuth flow)
- Any server, database or user accounts of our own

## Tech stack

| Layer | Choice | Why |
|-------|--------|-----|
| Extension format | Manifest V3 | Required by Chrome Web Store |
| Build tool | WXT (Vite based) | Handles MV3 entry points, hot reload, zip for store |
| Language | TypeScript (strict) | Fewer runtime bugs in API parsing |
| UI | Preact + plain CSS with tokens | Small bundle, React-like |
| Storage | chrome.storage.local | Survives restarts; ~10 MB is enough |
| Auth | chrome.identity.getAuthToken | Chrome's built-in Google OAuth |
| Scheduling | chrome.alarms | Service workers cannot use long timers |
| Alerts | chrome.notifications + chrome.action.setBadgeText | Native alerts and badge |
| Tests | Vitest for pure logic (alert math, date ranges) | Logic is where bugs hide |

Design tokens: teal accent `oklch(0.48 0.1 200)`, gain blue `oklch(0.48 0.13 240)`, drop orange `oklch(0.55 0.16 45)`. Every gain/drop also shows ▲/▼ and +/−, never color alone. Text contrast must meet WCAG 2.2 AA; honour `prefers-reduced-motion` and `prefers-color-scheme: dark`.

## Google Search Console API facts and limits

Scope: `https://www.googleapis.com/auth/webmasters.readonly`.

| Purpose | Endpoint | Key limits |
|---------|----------|------------|
| List properties | `GET https://www.googleapis.com/webmasters/v3/sites` | — |
| Clicks, impressions, CTR, position | `POST https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query` | 1,200 queries/min per site and per user; rowLimit max 25,000 |
| Index status of one URL | `POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect` | 2,000 queries/day and 600/min per site |

Rules:

- `siteUrl` must be URL-encoded. Domain properties look like `sc-domain:example.com`; URL-prefix properties look like `https://example.com/`.
- `dataState` defaults to `final`. Use `final` for drop alerts so incomplete recent days never fire false alerts. `all` is only for display, labelled as partial.
- Never call the latest day "yesterday". Store and show the actual latest date returned, as "Data through <date>".
- There is no API for the Page indexing (coverage) report. Index watch works only through URL Inspection, one URL per call, inside the 2,000/day per-site limit.
- Handle 401 (refresh token, retry once), 403 (user lost access to that property: mark the site, don't crash) and 429 (exponential backoff).

## Data model and alert logic

```ts
type Settings = {
  dropThresholdPct: number;      // default 30
  minDailyClicks: number;        // default 50; sites below are not alerted
  refreshHours: 6 | 12 | 24;     // default 12
  notify: { drops: boolean; deindex: boolean; gains: boolean; weekly: boolean };
  indexWatchPages: 20 | 50;      // default 50
};
type Site = { siteUrl: string; label: string; tracked: boolean; permission: string };
type DayRow = { date: string; clicks: number; impressions: number; ctr: number; position: number };
type SiteData = {
  days: DayRow[];                // last 35 days, finalized
  dataThrough: string;           // latest date returned
  fetchedAt: number;             // epoch ms
  topPages: { page: string; clicks: number; prevClicks: number }[];
};
type Alert = { id: string; siteUrl: string; kind: 'drop' | 'deindex' | 'gain';
               date: string; message: string; seen: boolean };
type IndexState = { [pageUrl: string]: { verdict: string; checkedAt: number } };
```

### Drop alert (pure function in alerts.ts, unit-tested)

1. latest = clicks on dataThrough.
2. baseline = average clicks of the 7 days before dataThrough.
3. Skip if baseline < minDailyClicks.
4. changePct = (latest − baseline) / baseline × 100.
5. Fire if changePct ≤ −dropThresholdPct AND no drop alert exists for this site + date.
6. Message: "<site> clicks down <n>% — <latest> vs <baseline> 7-day avg".

### Index watch

1. Once a day per site, take the top N pages by clicks (last 28 days).
2. Inspect them in batches of 10 with a 1-second pause.
3. Alert when a page that was previously PASS is now anything else. Store Google's coverageState text in the alert message.

### Refresh cycle (background.ts)

- `chrome.alarms.create('refresh', { periodInMinutes: refreshHours × 60 })`, plus one run on `chrome.runtime.onStartup`.
- Per tracked site: one searchAnalytics call by date (35 days) and one by page (two 7-day windows). Sites in sequence.
- After the run: badge text = count of unseen alerts; notifications for new alerts only.

## Build plan

Phase 0 is manual Google Cloud setup (see README). Phases 1–7 (scaffold + popup, sign-in + site list, real data, background refresh + alerts + badge, detail page, index watch, settings/polish/store package) are implemented in this repository.

## Testing checklist (before any public release)

- [ ] Fresh Chrome profile: install → onboarding → sign in → pick sites → popup shows data
- [ ] Popup clicks match the GSC Performance report for 3 sites on the same date
- [ ] A site with < 50 clicks/day never fires a drop alert
- [ ] Close Chrome for a day, reopen → refresh runs on startup and alerts arrive
- [ ] Revoke access in Google account settings → extension asks to sign in again, no crash
- [ ] Offline → popup shows cached data and an "offline" note
- [ ] 35 sites full refresh completes with no 429 errors
- [ ] Keyboard only: every button and link reachable with Tab, visible focus ring
- [ ] Dark mode and 200% zoom readable
- [ ] npm test passes

## Launch

1. Private beta: up to 100 test users on the OAuth consent screen ("unverified app" warning is fine).
2. Website + privacy policy on your domain (text in `src/entrypoints/privacy/index.html`).
3. OAuth verification for the sensitive scope: privacy policy, homepage, domain verification, demo video. Allow several weeks — start as soon as sign-in works.
4. Chrome Web Store: $5 developer account, upload `npm run zip:store` output, screenshots, privacy-practices form, single-purpose description.
5. Payments only after the beta proves demand (Lemon Squeezy / Paddle license keys; confirm payout to Pakistan).

## Risks and open decisions

| Risk | Impact | Mitigation |
|------|--------|------------|
| Existing GSC extensions already do this | No market | Check the Chrome Web Store and read their 1–3 star reviews for gaps |
| Alerts only work while Chrome is open | Missed alerts | Run on startup |
| OAuth verification delayed or rejected | No public launch | Start early; keep scope read-only; clear privacy policy |
| Google changes API or quotas | Features break | All API code in gsc.ts; errors handled per site |
| Low willingness to pay | Low revenue | Target agencies with many sites; price per site count |

Open decisions: final product name and domain · free tier limit · monthly vs one-time price · payment provider that pays out to Pakistan.
