export type Settings = {
  dropThresholdPct: number; // default 30
  minDailyClicks: number; // default 50; sites below are not alerted
  refreshHours: 6 | 12 | 24; // default 12
  notify: { drops: boolean; deindex: boolean; gains: boolean; weekly: boolean };
  indexWatchPages: 20 | 50; // default 50
  autoTrackNew: boolean; // default true: every property in the account is tracked, including new ones
};

export type Site = { siteUrl: string; label: string; tracked: boolean; permission: string };

export type DayRow = { date: string; clicks: number; impressions: number; ctr: number; position: number };

export type TopPage = { page: string; clicks: number; prevClicks: number };

/** One row of a by-query / by-country / by-device breakdown. */
export type Breakdown = { key: string; clicks: number; impressions: number; ctr: number; position: number };

export type SitemapInfo = {
  path: string;
  lastSubmitted?: string;
  lastDownloaded?: string;
  isPending: boolean;
  isIndex: boolean;
  errors: number;
  warnings: number;
  submitted: number; // URLs submitted (sum over content types)
};

export type SiteData = {
  days: DayRow[]; // last HISTORY_DAYS days, finalized, oldest first
  dataThrough: string; // latest date returned
  fetchedAt: number; // epoch ms
  topPages: TopPage[];
  // Last 28 days through dataThrough. Optional: older cached data lacks them,
  // and a failed breakdown call does not fail the site.
  queries?: Breakdown[];
  countries?: Breakdown[];
  devices?: Breakdown[];
  sitemaps?: SitemapInfo[];
};

export type AlertKind = 'drop' | 'deindex' | 'gain';

export type Alert = {
  id: string;
  siteUrl: string;
  kind: AlertKind;
  date: string;
  message: string;
  seen: boolean;
  createdAt?: number;
};

export type IndexEntry = { verdict: string; coverageState?: string; checkedAt: number };
export type IndexState = { [pageUrl: string]: IndexEntry };

/** Progress of the daily index watch for one site. */
export type IndexRun = {
  date: string; // PT date the run belongs to
  pages: string[]; // pages selected for this run
  queue: string[]; // pages still to inspect
  total: number; // pages.length
  done: boolean;
  callsToday: number; // URL Inspection calls spent on this date
};

export type SiteError = { status: number; message: string; at: number };

export type RefreshStatus = {
  running: boolean;
  startedAt?: number;
  finishedAt?: number;
  error?: 'offline' | 'auth' | 'unknown';
  progress?: { done: number; total: number };
  errorMessage?: string;
};

export type AuthStatus = 'signed_out' | 'signed_in' | 'needs_signin';
