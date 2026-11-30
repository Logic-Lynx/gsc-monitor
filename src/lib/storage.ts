import type {
  Alert,
  AuthStatus,
  IndexRun,
  IndexState,
  RefreshStatus,
  Settings,
  Site,
  SiteData,
  SiteError,
} from './types';

export const DEFAULT_SETTINGS: Settings = {
  dropThresholdPct: 30,
  minDailyClicks: 50,
  refreshHours: 12,
  notify: { drops: true, deindex: true, gains: false, weekly: false },
  indexWatchPages: 50,
  autoTrackNew: true,
};

/** Everything Pulsebar keeps in chrome.storage.local, by key. */
export type Schema = {
  settings: Settings;
  sites: Site[];
  siteData: Record<string, SiteData>;
  siteErrors: Record<string, SiteError>;
  alerts: Alert[];
  indexState: Record<string, IndexState>;
  indexRuns: Record<string, IndexRun>;
  refreshStatus: RefreshStatus;
  authStatus: AuthStatus;
  lastWeeklyAt: number;
};

const DEFAULTS: Schema = {
  settings: DEFAULT_SETTINGS,
  sites: [],
  siteData: {},
  siteErrors: {},
  alerts: [],
  indexState: {},
  indexRuns: {},
  refreshStatus: { running: false },
  authStatus: 'signed_out',
  lastWeeklyAt: 0,
};

export type Key = keyof Schema;

export async function get<K extends Key>(key: K): Promise<Schema[K]> {
  const res = await chrome.storage.local.get(key);
  const value = res[key] as Schema[K] | undefined;
  if (value === undefined) return structuredClone(DEFAULTS[key]);
  if (key === 'settings') {
    const s = value as Settings;
    return { ...DEFAULT_SETTINGS, ...s, notify: { ...DEFAULT_SETTINGS.notify, ...s.notify } } as Schema[K];
  }
  return value;
}

export async function getMany<K extends Key>(keys: K[]): Promise<Pick<Schema, K>> {
  const out = {} as Pick<Schema, K>;
  await Promise.all(keys.map(async (k) => (out[k] = await get(k))));
  return out;
}

export async function set<K extends Key>(key: K, value: Schema[K]): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export async function update<K extends Key>(key: K, fn: (v: Schema[K]) => Schema[K]): Promise<Schema[K]> {
  const next = fn(await get(key));
  await set(key, next);
  return next;
}

/** Calls `cb` whenever one of `keys` changes; returns an unsubscribe function. */
export function watch(keys: Key[], cb: () => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && keys.some((k) => k in changes)) cb();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Drops all Search Console data (used on sign-out). Settings are kept. */
export async function clearAccountData(): Promise<void> {
  await chrome.storage.local.remove([
    'sites',
    'siteData',
    'siteErrors',
    'alerts',
    'indexState',
    'indexRuns',
    'refreshStatus',
    'lastWeeklyAt',
  ]);
}
