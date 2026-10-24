import { detailUrl, siteFromId, updateBadge } from '@/lib/notify';
import { evaluateCached, markSeen, refreshAll, runIndexWatch } from '@/lib/refresh';
import * as storage from '@/lib/storage';
import type { Settings } from '@/lib/types';

export type Message =
  | { type: 'refresh' }
  | { type: 'markSeen'; ids?: string[]; siteUrl?: string }
  | { type: 'indexWatch' };

const REFRESH = 'refresh';
const INDEX_WATCH = 'indexwatch';

async function ensureAlarms(settings?: Settings) {
  const s = settings ?? (await storage.get('settings'));
  const period = s.refreshHours * 60;
  const existing = await chrome.alarms.get(REFRESH);
  if (!existing || existing.periodInMinutes !== period) {
    await chrome.alarms.create(REFRESH, { periodInMinutes: period, delayInMinutes: existing ? period : 1 });
  }
  // Index watch runs at most once per site per day; this alarm just resumes
  // an unfinished run (service workers can be stopped mid-run).
  if (!(await chrome.alarms.get(INDEX_WATCH))) {
    await chrome.alarms.create(INDEX_WATCH, { periodInMinutes: 30, delayInMinutes: 5 });
  }
}

async function isSignedIn() {
  return (await storage.get('authStatus')) === 'signed_in';
}

let inflight: Promise<void> | null = null;

/**
 * One refresh followed by the index watch; no-op when signed out. Single-flight:
 * a call while a cycle is running joins it instead of starting a second one.
 */
function cycle(): Promise<void> {
  inflight ??= (async () => {
    if (!(await isSignedIn())) return updateBadge();
    const res = await refreshAll();
    if (!res.error) await runIndexWatch();
  })().finally(() => (inflight = null));
  return inflight;
}

let newSitesTimer: ReturnType<typeof setTimeout> | undefined;

/** After the user ticks new sites, fetch them a few seconds later (debounced). */
function scheduleRefreshForNewSites() {
  clearTimeout(newSitesTimer);
  newSitesTimer = setTimeout(async () => {
    if (inflight) await inflight;
    const [sites, siteData] = await Promise.all([storage.get('sites'), storage.get('siteData')]);
    if (sites.some((s) => s.tracked && !siteData[s.siteUrl])) await cycle();
  }, 4000);
}

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    await ensureAlarms();
    await updateBadge();
    if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('/onboarding.html') });
    }
  });

  // Catch up after the browser was closed.
  chrome.runtime.onStartup.addListener(async () => {
    await ensureAlarms();
    await cycle();
  });

  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === REFRESH) await cycle();
    else if (alarm.name === INDEX_WATCH && (await isSignedIn())) await runIndexWatch();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) {
      const next = changes.settings.newValue as Settings | undefined;
      const prev = changes.settings.oldValue as Settings | undefined;
      if (next && next.refreshHours !== prev?.refreshHours) void ensureAlarms(next);
      if (
        next &&
        prev &&
        (next.dropThresholdPct !== prev.dropThresholdPct || next.minDailyClicks !== prev.minDailyClicks || next.notify.gains !== prev.notify.gains)
      ) {
        void isSignedIn().then((ok) => (ok ? evaluateCached() : undefined));
      }
    }
    if (changes.alerts || changes.authStatus) void updateBadge();
    if (changes.sites) scheduleRefreshForNewSites();
  });

  chrome.notifications.onClicked.addListener(async (id) => {
    const siteUrl = siteFromId(id);
    if (!id.startsWith('summary|') && !id.startsWith('weekly|')) await markSeen({ ids: [id] });
    await chrome.tabs.create({ url: detailUrl(siteUrl && siteUrl !== 'all' ? siteUrl : undefined) });
    chrome.notifications.clear(id);
  });

  chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
    if (msg.type === 'refresh') {
      cycle().finally(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg.type === 'markSeen') {
      markSeen({ ids: msg.ids, siteUrl: msg.siteUrl }).finally(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg.type === 'indexWatch') {
      runIndexWatch().finally(() => sendResponse({ ok: true }));
      return true;
    }
    return false;
  });
});
