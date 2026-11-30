import * as storage from './storage';
import type { Alert } from './types';

const ICON = () => chrome.runtime.getURL('/icon/128.png');

function show(id: string, options: chrome.notifications.NotificationCreateOptions) {
  chrome.notifications.create(id, options, () => {
    if (chrome.runtime.lastError) console.warn('[pulsebar] notification failed:', chrome.runtime.lastError.message);
  });
}

/** Detail page for one site; without a site, the all-sites dashboard. */
export function detailUrl(siteUrl?: string): string {
  return chrome.runtime.getURL(siteUrl ? `/detail.html?site=${encodeURIComponent(siteUrl)}` : '/dashboard.html');
}

/** Site URL encoded in an alert / notification id ("kind|siteUrl|..."). */
export function siteFromId(id: string): string | undefined {
  const parts = id.split('|');
  return parts.length >= 3 ? parts[1] : undefined;
}

const TITLES: Record<Alert['kind'], string> = {
  drop: '▼ Traffic drop',
  gain: '▲ Traffic gain',
  deindex: 'Page no longer indexed',
};

/** Shows native notifications for new alerts, honouring the notify toggles. */
export async function notifyAlerts(alerts: Alert[]): Promise<void> {
  const { notify } = await storage.get('settings');
  const allowed = alerts.filter((a) => (a.kind === 'drop' ? notify.drops : a.kind === 'gain' ? notify.gains : notify.deindex));
  if (!allowed.length) return;
  if (allowed.length > 3) {
    const first = allowed[0]!;
    show(`summary|${first.siteUrl}|${Date.now()}`, {
      type: 'basic',
      iconUrl: ICON(),
      title: `${allowed.length} new Search Console alerts`,
      message: allowed
        .slice(0, 3)
        .map((a) => a.message)
        .join('\n'),
      priority: 1,
    });
    return;
  }
  for (const a of allowed) {
    show(a.id, { type: 'basic', iconUrl: ICON(), title: TITLES[a.kind], message: a.message, priority: 1 });
  }
}

export function notifyPlain(id: string, title: string, message: string) {
  show(id, { type: 'basic', iconUrl: ICON(), title, message });
}

/** Badge = number of unseen alerts; "!" when Google access must be renewed. */
export async function updateBadge(): Promise<void> {
  const [alerts, auth] = await Promise.all([storage.get('alerts'), storage.get('authStatus')]);
  const unseen = alerts.filter((a) => !a.seen).length;
  if (auth === 'needs_signin') {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#b45309' });
    return;
  }
  await chrome.action.setBadgeText({ text: unseen ? (unseen > 99 ? '99+' : String(unseen)) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#b4430f' });
  if ('setBadgeTextColor' in chrome.action) await chrome.action.setBadgeTextColor({ color: '#ffffff' });
}
