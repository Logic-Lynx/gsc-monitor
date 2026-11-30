import { evaluateDeindex, evaluateDrop, evaluateGain, pruneAlerts, fmtNum, type InspectionResult } from './alerts';
import { AuthError } from './auth';
import { byDateRange, fillDays, last28, latestDate, pageWindows, todayPT } from './dates';
import { GscError, inspectUrl, listSitemaps, listSites, mergeTopPages, queryBreakdown, queryByDate, queryByPage } from './gsc';
import { createLock } from './lock';
import { notifyAlerts, notifyPlain, updateBadge } from './notify';
import * as storage from './storage';
import type { Alert, IndexRun, IndexState, RefreshStatus, Settings, Site, SiteData } from './types';

type RemoteSite = Omit<Site, 'tracked'>;

/** Guards every read-modify-write of the alerts list in the service worker. */
export const alertsLock = createLock();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch() rejects with a TypeError ("Failed to fetch") when the network is down. */
function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return e instanceof TypeError && /fetch|network/i.test(e.message);
}

/** Adds alerts that are not stored yet; returns the ones actually added. */
export function addAlerts(fresh: Alert[]): Promise<Alert[]> {
  if (!fresh.length) return Promise.resolve([]);
  return alertsLock(async () => {
    const existing = await storage.get('alerts');
    const ids = new Set(existing.map((a) => a.id));
    const added = fresh.filter((a) => !ids.has(a.id));
    await storage.set('alerts', pruneAlerts([...added, ...existing]));
    return added;
  });
}

/** Marks alerts seen (all, by id, or by site) and updates the badge. */
export async function markSeen(filter: { ids?: string[]; siteUrl?: string } = {}): Promise<void> {
  await alertsLock(async () => {
    const alerts = await storage.get('alerts');
    const next = alerts.map((a) => {
      const match = filter.ids ? filter.ids.includes(a.id) : filter.siteUrl ? a.siteUrl === filter.siteUrl : true;
      return match ? { ...a, seen: true } : a;
    });
    await storage.set('alerts', next);
  });
  await updateBadge();
}

function trafficAlerts(site: Site, data: SiteData, settings: Settings, existing: Alert[]): Alert[] {
  if (!data.dataThrough) return [];
  const input = { siteUrl: site.siteUrl, label: site.label, days: data.days, dataThrough: data.dataThrough, settings, existing };
  const out: Alert[] = [];
  const drop = evaluateDrop(input);
  if (drop) out.push(drop);
  const gain = settings.notify.gains ? evaluateGain(input) : null;
  if (gain) out.push(gain);
  return out;
}

/** Re-checks drop/gain alerts against cached data (after threshold changes); no API calls. */
export async function evaluateCached(): Promise<void> {
  const [sites, siteData, settings, existing] = await Promise.all([
    storage.get('sites'),
    storage.get('siteData'),
    storage.get('settings'),
    storage.get('alerts'),
  ]);
  const fresh = sites.filter((s) => s.tracked && siteData[s.siteUrl]).flatMap((s) => trafficAlerts(s, siteData[s.siteUrl]!, settings, existing));
  const added = await addAlerts(fresh);
  await notifyAlerts(added);
  await updateBadge();
}

/**
 * Merges the account's property list into the stored one: choices the user
 * made are kept, new properties are tracked when autoTrack is on, and tracked
 * properties that disappeared stay listed (they will show "Lost access").
 */
export function mergeSites(prev: Site[], remote: RemoteSite[], autoTrack: boolean): Site[] {
  const old = new Map(prev.map((s) => [s.siteUrl, s]));
  const remoteUrls = new Set(remote.map((r) => r.siteUrl));
  const merged = remote.map((r) => ({ ...r, tracked: old.get(r.siteUrl)?.tracked ?? autoTrack }));
  for (const s of prev) if (s.tracked && !remoteUrls.has(s.siteUrl)) merged.push(s);
  return merged.sort((a, b) => a.label.localeCompare(b.label));
}

/** Pulls the property list from Search Console and merges it (see mergeSites). */
export async function syncSites(): Promise<Site[]> {
  const [remote, settings] = await Promise.all([listSites(), storage.get('settings')]);
  return storage.update('sites', (prev) => mergeSites(prev, remote, settings.autoTrackNew));
}

/** Runs one optional breakdown call; a Search Console error leaves it empty instead of failing the site. */
async function optional<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GscError) return undefined;
    throw e;
  }
}

/** Fetches one site's daily data, top pages, 28-day breakdowns and sitemaps. */
async function fetchSite(siteUrl: string): Promise<SiteData> {
  const range = byDateRange();
  const rows = await queryByDate(siteUrl, range.startDate, range.endDate, 'final');
  const dataThrough = latestDate(rows);
  if (!dataThrough) {
    return { days: [], dataThrough: '', fetchedAt: Date.now(), topPages: [], sitemaps: await optional(() => listSitemaps(siteUrl)) };
  }
  const w = pageWindows(dataThrough);
  const current = await queryByPage(siteUrl, w.current.startDate, w.current.endDate);
  const previous = await queryByPage(siteUrl, w.previous.startDate, w.previous.endDate);
  const m = last28(dataThrough);
  return {
    days: fillDays(rows, dataThrough),
    dataThrough,
    fetchedAt: Date.now(),
    topPages: mergeTopPages(current, previous),
    queries: await optional(() => queryBreakdown(siteUrl, 'query', m.startDate, m.endDate, 50)),
    countries: await optional(() => queryBreakdown(siteUrl, 'country', m.startDate, m.endDate, 25)),
    devices: await optional(() => queryBreakdown(siteUrl, 'device', m.startDate, m.endDate, 5)),
    sitemaps: await optional(() => listSitemaps(siteUrl)),
  };
}

const STALE_LOCK_MS = 15 * 60_000;

/**
 * Syncs the property list, then fetches finalized daily data, top pages,
 * breakdowns and sitemaps for every tracked site (one at a time), evaluates
 * drop/gain alerts, notifies and updates the badge. A 403 on one site is
 * recorded and the run continues.
 */
export async function refreshAll(): Promise<RefreshStatus> {
  const status = await storage.get('refreshStatus');
  if (status.running && status.startedAt && Date.now() - status.startedAt < STALE_LOCK_MS) return status;
  await storage.set('refreshStatus', { ...status, running: true, startedAt: Date.now(), error: undefined, errorMessage: undefined });

  let error: RefreshStatus['error'];
  let errorMessage: string | undefined;
  const newAlerts: Alert[] = [];
  try {
    // A failed list call (other than auth/network) keeps the stored list.
    const sites = (await optional(syncSites)) ?? (await storage.get('sites'));
    const settings = await storage.get('settings');
    const tracked = sites.filter((s) => s.tracked);
    let done = 0;
    const progress = () => storage.update('refreshStatus', (s) => ({ ...s, progress: { done, total: tracked.length } }));
    await progress();
    for (const site of tracked) {
      if ((await storage.get('authStatus')) === 'signed_out') break; // signed out mid-run: don't resurrect data
      try {
        const data = await fetchSite(site.siteUrl);
        await storage.update('siteData', (m) => ({ ...m, [site.siteUrl]: data }));
        await storage.update('siteErrors', (m) => {
          const { [site.siteUrl]: _drop, ...rest } = m;
          return rest;
        });
        newAlerts.push(...trafficAlerts(site, data, settings, await storage.get('alerts')));
      } catch (e) {
        if (e instanceof GscError) {
          const message = e.status === 403 ? 'No access to this property any more' : e.message;
          await storage.update('siteErrors', (m) => ({ ...m, [site.siteUrl]: { status: e.status, message, at: Date.now() } }));
        } else throw e;
      } finally {
        done++;
      }
      await progress();
    }
    const added = await addAlerts(newAlerts);
    await notifyAlerts(added);
    await maybeWeeklySummary(tracked);
  } catch (e) {
    if (e instanceof AuthError) {
      error = 'auth';
      errorMessage = e.message;
    } else if (isNetworkError(e)) {
      error = 'offline';
      errorMessage = 'You appear to be offline. Showing cached data.';
    } else {
      error = 'unknown';
      errorMessage = (e as Error)?.message ?? String(e);
      console.error('[pulsebar] refresh failed', e);
    }
  }
  const final: RefreshStatus = { running: false, startedAt: status.startedAt, finishedAt: Date.now(), error, errorMessage };
  await storage.set('refreshStatus', final);
  await updateBadge();
  return final;
}

async function maybeWeeklySummary(tracked: Site[]) {
  const [settings, last, siteData] = await Promise.all([storage.get('settings'), storage.get('lastWeeklyAt'), storage.get('siteData')]);
  if (!settings.notify.weekly || Date.now() - last < 7 * 86_400_000) return;
  let cur = 0;
  let prev = 0;
  for (const s of tracked) {
    const days = siteData[s.siteUrl]?.days ?? [];
    cur += days.slice(-7).reduce((a, d) => a + d.clicks, 0);
    prev += days.slice(-14, -7).reduce((a, d) => a + d.clicks, 0);
  }
  if (!cur && !prev) return;
  const pct = prev ? ((cur - prev) / prev) * 100 : 0;
  const arrow = pct >= 0 ? '▲ +' : '▼ −';
  notifyPlain(
    `weekly|all|${Date.now()}`,
    'Weekly Search Console summary',
    `${fmtNum(cur)} clicks in the last 7 days (${arrow}${Math.abs(Math.round(pct))}% vs the week before) across ${tracked.length} sites.`,
  );
  await storage.set('lastWeeklyAt', Date.now());
}

/** Stay well under the 2,000/day per-site URL Inspection quota. */
export const INSPECT_DAILY_CAP = 1900;
const BATCH = 10;
const EXTRA_RECHECKS = 10;

/** Picks today's pages: top N by clicks, plus a few previously indexed pages that fell out. */
export function selectPages(top: string[], previous: IndexState, n: number): string[] {
  const pages = top.slice(0, n);
  const extra = Object.entries(previous)
    .filter(([p, s]) => s.verdict === 'PASS' && !pages.includes(p))
    .sort((a, b) => b[1].checkedAt - a[1].checkedAt)
    .slice(0, EXTRA_RECHECKS)
    .map(([p]) => p);
  return [...pages, ...extra];
}

let indexWatchRunning = false;

/**
 * Daily index watch. Resumable: progress is saved after every batch, so if
 * the service worker is stopped the next 'indexwatch' alarm carries on.
 */
export async function runIndexWatch(): Promise<void> {
  if (indexWatchRunning) return;
  indexWatchRunning = true;
  try {
    const [sites, settings] = await Promise.all([storage.get('sites'), storage.get('settings')]);
    const today = todayPT();
    for (const site of sites.filter((s) => s.tracked)) {
      if ((await storage.get('authStatus')) === 'signed_out') break;
      const [runs, siteData, siteErrors, indexStateAll] = await Promise.all([
        storage.get('indexRuns'),
        storage.get('siteData'),
        storage.get('siteErrors'),
        storage.get('indexState'),
      ]);
      if (siteErrors[site.siteUrl]) continue;
      let run: IndexRun | undefined = runs[site.siteUrl];
      let state: IndexState = indexStateAll[site.siteUrl] ?? {};
      if (!run || run.date !== today) {
        const dt = siteData[site.siteUrl]?.dataThrough;
        if (!dt) continue;
        const w = last28(dt);
        const top = (await queryByPage(site.siteUrl, w.startDate, w.endDate, settings.indexWatchPages)).map((r) => r.page);
        const pages = selectPages(top, state, settings.indexWatchPages);
        state = Object.fromEntries(Object.entries(state).filter(([p]) => pages.includes(p)));
        run = { date: today, queue: pages, pages, total: pages.length, done: pages.length === 0, callsToday: 0 };
        await storage.update('indexRuns', (m) => ({ ...m, [site.siteUrl]: run! }));
        await storage.update('indexState', (m) => ({ ...m, [site.siteUrl]: state }));
      }
      if (run.done) continue;

      while (run.queue.length && run.callsToday < INSPECT_DAILY_CAP) {
        if ((await storage.get('authStatus')) === 'signed_out') return;
        const batch = run.queue.slice(0, Math.min(BATCH, INSPECT_DAILY_CAP - run.callsToday));
        const settled = await Promise.allSettled(batch.map((page) => inspectUrl(site.siteUrl, page)));
        const results: InspectionResult[] = [];
        let lostAccess = false;
        settled.forEach((s, i) => {
          if (s.status === 'fulfilled') results.push({ page: batch[i]!, ...s.value });
          else if (s.reason instanceof AuthError) throw s.reason;
          else if (s.reason instanceof GscError && s.reason.status === 403) lostAccess = true;
          else if (!(s.reason instanceof GscError)) throw s.reason; // network: stop, resume later
          else console.warn('[pulsebar] inspect failed', batch[i], s.reason.message);
        });

        const previous = (await storage.get('indexState'))[site.siteUrl] ?? {};
        const existing = await storage.get('alerts');
        const fresh = evaluateDeindex({ siteUrl: site.siteUrl, label: site.label, previous, results, date: today, existing });
        const now = Date.now();
        const nextState = { ...previous };
        for (const r of results) nextState[r.page] = { verdict: r.verdict, coverageState: r.coverageState, checkedAt: now };
        run = { ...run, queue: run.queue.slice(batch.length), callsToday: run.callsToday + batch.length };
        run.done = run.queue.length === 0;
        await storage.update('indexState', (m) => ({ ...m, [site.siteUrl]: nextState }));
        await storage.update('indexRuns', (m) => ({ ...m, [site.siteUrl]: run! }));
        const added = await addAlerts(fresh);
        if (added.length) {
          await notifyAlerts(added);
          await updateBadge();
        }
        if (lostAccess) {
          await storage.update('siteErrors', (m) => ({
            ...m,
            [site.siteUrl]: { status: 403, message: 'No access to this property any more', at: Date.now() },
          }));
          break;
        }
        if (run.queue.length) await sleep(1000); // 10 per second at most: far below 600/min
      }
    }
  } catch (e) {
    if (!(e instanceof AuthError) && !isNetworkError(e)) console.error('[pulsebar] index watch failed', e);
    await updateBadge();
  } finally {
    indexWatchRunning = false;
  }
}
