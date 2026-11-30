// End-to-end test: loads the built extension in Chromium, fakes Google's APIs
// (identity + fetch) and walks the whole flow: sign-in, site picker, refresh,
// 403 handling, drop alert, badge, dedupe, index watch, de-index alert, popup
// mark-seen, detail page, settings -> alarm, 401 -> re-sign-in, offline, sign-out.
// Run: npm run build && npm run test:e2e   (needs Playwright + Chromium)
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const ext = path.resolve(__dirname, '../../.output/chrome-mv3');
const installFake = () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
    const dataThrough = add(today, -3);
    self.__fake = { calls: [], mode: 'ok', deindex: false, inspectCount: 0 };
    const tok = (opts, cb) => cb(self.__fake.mode === 'noauth' ? undefined : 'fake-token');
    Object.defineProperty(chrome.identity, 'getAuthToken', { value: tok, configurable: true, writable: true });
    Object.defineProperty(chrome.identity, 'removeCachedAuthToken', { value: (o, cb) => cb && cb(), configurable: true, writable: true });
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const realFetch = self.__realFetch || (self.__realFetch = self.fetch.bind(self));
    self.fetch = async (url, init = {}) => {
      url = String(url);
      if (url.startsWith('chrome-extension://')) return realFetch(url, init);
      self.__fake.calls.push(url);
      if (self.__fake.mode === '401') return json(401, { error: { message: 'Invalid Credentials' } });
      if (url.endsWith('/webmasters/v3/sites')) {
        return json(200, { siteEntry: [
          { siteUrl: 'sc-domain:big.example', permissionLevel: 'siteOwner' },
          { siteUrl: 'https://lost.example/', permissionLevel: 'siteFullUser' },
          { siteUrl: 'https://small.example/', permissionLevel: 'siteOwner' },
        ] });
      }
      if (url.includes('/searchAnalytics/query')) {
        const site = decodeURIComponent(url.split('/sites/')[1].split('/searchAnalytics')[0]);
        if (site === 'https://lost.example/') return json(403, { error: { message: 'User does not have sufficient permission' } });
        const body = JSON.parse(init.body);
        if (body.dataState !== 'final') throw new Error('dataState must be final');
        const base = site.includes('big') ? 1000 : 20;
        if (body.dimensions[0] === 'date') {
          const rows = [];
          for (let i = 62; i >= 0; i--) {
            const date = add(dataThrough, -i);
            if (site.includes('small') && i === 10) continue; // omitted day
            const clicks = i === 0 && site.includes('big') ? 500 : base;
            rows.push({ keys: [date], clicks, impressions: clicks * 10, ctr: 0.1, position: 6.5 });
          }
          return json(200, { rows });
        }
        const dim = body.dimensions[0];
        if (dim === 'country') return json(200, { rows: [{ keys: ['usa'], clicks: base * 20, impressions: base * 200, ctr: 0.1, position: 5 }, { keys: ['pak'], clicks: base * 8, impressions: base * 90, ctr: 0.09, position: 7 }] });
        if (dim === 'device') return json(200, { rows: [{ keys: ['MOBILE'], clicks: base * 18, impressions: base * 200, ctr: 0.09, position: 6 }, { keys: ['DESKTOP'], clicks: base * 10, impressions: base * 90, ctr: 0.11, position: 5 }] });
        if (dim === 'query') return json(200, { rows: Array.from({ length: 5 }, (_, i) => ({ keys: [`${site.replace(/\W+/g, ' ').trim()} q${i}`], clicks: base - i, impressions: base * 10, ctr: 0.1, position: 3 + i })) });
        const n = Math.min(body.rowLimit, 60);
        return json(200, { rows: Array.from({ length: n }, (_, i) => ({ keys: [`https://${site.replace('sc-domain:', '').replace(/^https:\/\//, '').replace(/\/$/, '')}/p${i}`], clicks: 100 - i, impressions: 1000, ctr: 0.1, position: 5 })) });
      }
      if (url.endsWith('/sitemaps')) {
        if (url.includes('lost.example')) return json(403, { error: { message: 'no access' } });
        return json(200, { sitemap: [{ path: url.includes('big') ? 'https://big.example/sitemap.xml' : 'https://small.example/sitemap.xml', isPending: false, isSitemapsIndex: false, lastDownloaded: '2026-11-01T00:00:00Z', errors: url.includes('small') ? '3' : '0', warnings: '0', contents: [{ type: 'web', submitted: '120' }] }] });
      }
      if (url.includes('urlInspection')) {
        self.__fake.inspectCount++;
        const { inspectionUrl } = JSON.parse(init.body);
        const bad = self.__fake.deindex && inspectionUrl.endsWith('/p1');
        return json(200, { inspectionResult: { indexStatusResult: { verdict: bad ? 'NEUTRAL' : 'PASS', coverageState: bad ? 'Crawled - currently not indexed' : 'Submitted and indexed' } } });
      }
      if (url.includes('oauth2.googleapis.com/revoke')) return json(200, {});
      return json(404, { error: { message: 'unexpected ' + url } });
    };
  };
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok:', m); };

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), 'pulsebar-e2e-' + Date.now()), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const swLogs = [];
  sw.on('console', (m) => swLogs.push(m.type() + ': ' + m.text()));

  // Fake Google: identity + fetch inside the service worker.
  await sw.evaluate(installFake);
  await sw.evaluate(() => self.addEventListener('unhandledrejection', (e) => console.error('UNHANDLED', String(e.reason))));
  await ctx.addInitScript(installFake);
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${id}/options.html`);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const get = (k) => ev((k) => chrome.storage.local.get(k).then((r) => r[k]), k);

  // Settings can be changed before signing in. Speed up: index watch only 20
  // pages; start with a 60% threshold so the 50% drop does not alert yet.
  await page.getByLabel('Index watch').selectOption('20');
  await page.getByLabel('Drop threshold').fill('60');
  await page.getByLabel('Drop threshold').blur();
  await page.waitForTimeout(200);

  // One-step onboarding: sign in -> every property tracked -> dashboard.
  const dash = await ctx.newPage();
  await dash.setViewportSize({ width: 1280, height: 900 });
  await dash.goto(`chrome-extension://${id}/onboarding.html`);
  await dash.getByRole('button', { name: 'Sign in with Google' }).click();
  await dash.waitForURL(/dashboard\.html/, { timeout: 5000 });
  assert(true, 'onboarding goes straight to the dashboard after sign-in');
  assert((await get('authStatus')) === 'signed_in', 'sign-in sets signed_in');
  const sites = await get('sites');
  assert(sites.length === 3 && sites.every((s) => s.tracked), 'every property tracked automatically');

  // Join the refresh onboarding started (single-flight) and wait for it + index watch.
  await dash.evaluate(() => chrome.runtime.sendMessage({ type: 'refresh' }));
  await dash.waitForTimeout(600);
  const dashTxt = await dash.textContent('body');
  assert(dashTxt.includes('All sites') && dashTxt.includes('big.example') && dashTxt.includes('small.example'), 'dashboard lists all sites');
  assert(dashTxt.includes('big example q0'), 'dashboard shows top queries');
  assert(dashTxt.includes('Pakistan') && dashTxt.includes('Mobile'), 'dashboard shows countries and devices');
  assert(dashTxt.includes('sitemap.xml') && dashTxt.includes('1 with errors'), 'dashboard shows sitemaps with errors');
  assert(dashTxt.includes('Lost access'), 'dashboard marks the 403 site');
  await dash.screenshot({ path: path.join(os.tmpdir(), 'pulsebar-dashboard-live.png'), fullPage: true });

  const siteData = await get('siteData');
  const big = siteData['sc-domain:big.example'];
  assert(big && big.days.length === 63, 'big site has 63 days');
  assert(big.days.at(-1).clicks === 500, 'latest day is dataThrough, not yesterday');
  const small = siteData['https://small.example/'];
  assert(small.days.filter((d) => d.clicks === 0).length === 1, 'omitted day filled with zero');
  const errs = await get('siteErrors');
  assert(errs['https://lost.example/']?.status === 403, '403 site marked, others still loaded');
  let alerts = (await get('alerts')) || [];
  assert(alerts.length === 0, 'no alert while threshold (60%) is above the drop (50%)');
  // Lowering the threshold re-evaluates cached data immediately (no API calls).
  const callsBefore = await sw.evaluate(() => self.__fake.calls.length);
  await page.getByLabel('Drop threshold').fill('30');
  await page.getByLabel('Drop threshold').blur();
  for (let i = 0; i < 30 && !((await get('alerts')) || []).length; i++) await page.waitForTimeout(100);
  alerts = await get('alerts');
  assert((await sw.evaluate(() => self.__fake.calls.length)) === callsBefore, 'threshold change made no API calls');
  assert(alerts.length === 1 && alerts[0].kind === 'drop' && alerts[0].siteUrl === 'sc-domain:big.example', 'one drop alert for big site only (small site under min clicks)');
  console.log('   message:', alerts[0]?.message);
  assert((await sw.evaluate(() => chrome.action.getBadgeText({}))) === '1', 'badge shows 1');
  const notes = await sw.evaluate(() => new Promise((r) => chrome.notifications.getAll(r)));
  assert(Object.keys(notes).length === 1, 'one notification shown');

  const runs = await get('indexRuns');

  const idx = await get('indexState');
  assert(runs['sc-domain:big.example']?.done && runs['sc-domain:big.example'].pages.length === 20, 'index watch ran 20 pages for big site');
  assert(!runs['https://lost.example/'], 'index watch skipped 403 site');
  assert(Object.values(idx['sc-domain:big.example']).every((s) => s.verdict === 'PASS'), 'all pages PASS');

  // Second refresh: no duplicate drop alert, index watch does not re-run today.
  const before = await sw.evaluate(() => self.__fake.inspectCount);
  await ev(() => chrome.runtime.sendMessage({ type: 'refresh' }));
  alerts = await get('alerts');
  assert(alerts.length === 1, 'same drop alert not repeated on next refresh');
  assert((await sw.evaluate(() => self.__fake.inspectCount)) === before, 'index watch runs once per day');

  // Next day: a page gets de-indexed.
  await ev(() => chrome.storage.local.get('indexRuns').then(({ indexRuns }) => {
    for (const k in indexRuns) indexRuns[k].date = '2000-01-01';
    return chrome.storage.local.set({ indexRuns });
  }));
  await sw.evaluate(() => (self.__fake.deindex = true));
  await ev(() => chrome.runtime.sendMessage({ type: 'indexWatch' }));
  alerts = await get('alerts');
  const de = alerts.filter((a) => a.kind === 'deindex');
  assert(de.length === 2, 'de-index alert for /p1 on both sites');
  console.log('   message:', de[0]?.message);
  assert((await sw.evaluate(() => chrome.action.getBadgeText({}))) === '3', 'badge shows 3 unseen');

  // Popup marks alerts seen -> badge clears.
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForTimeout(800);
  await popup.screenshot({ path: path.join(os.tmpdir(), 'pulsebar-popup-live.png') });
  assert((await sw.evaluate(() => chrome.action.getBadgeText({}))) === '', 'badge clears after popup opened');
  assert((await get('alerts')).every((a) => a.seen), 'alerts marked seen');

  // Detail page for big site.
  const detail = await ctx.newPage();
  await detail.setViewportSize({ width: 1280, height: 900 });
  await detail.goto(`chrome-extension://${id}/detail.html?site=${encodeURIComponent('sc-domain:big.example')}`);
  await detail.waitForTimeout(800);
  await detail.screenshot({ path: path.join(os.tmpdir(), 'pulsebar-detail-live.png'), fullPage: true });
  const txt = await detail.textContent('body');
  assert(txt.includes('19/20 indexed') || txt.includes('20/21 indexed'), 'detail shows index count: ' + (txt.match(/\d+\/\d+ indexed/) || [''])[0]);
  assert(txt.includes('500') && txt.includes('−50%'), 'detail clicks match popup');

  // Settings change -> alarm period updates.
  await page.getByLabel('Refresh every').selectOption('6');
  await page.waitForTimeout(400);
  const alarm = await sw.evaluate(() => chrome.alarms.get('refresh'));
  assert(alarm?.periodInMinutes === 360, 'refresh alarm follows the setting (6h)');

  // Revoked access: 401 -> needs_signin, badge "!", no crash.
  await sw.evaluate(() => (self.__fake.mode = '401'));
  await ev(() => chrome.runtime.sendMessage({ type: 'refresh' }));
  assert((await get('authStatus')) === 'needs_signin', '401 twice -> needs_signin');
  assert((await get('refreshStatus')).error === 'auth', 'refresh reports auth error');
  assert((await sw.evaluate(() => chrome.action.getBadgeText({}))) === '!', 'badge shows !');
  await popup.reload();
  await popup.waitForTimeout(500);
  assert((await popup.textContent('body')).includes('Sign in again'), 'popup offers Sign in again');

  // Offline: popup shows cached data + offline note.
  await ctx.setOffline(true);
  await popup.reload().catch(() => {});
  await popup.waitForTimeout(500);
  const offTxt = await popup.textContent('body');
  assert(offTxt.includes('offline') && offTxt.includes('big.example'), 'offline note + cached data');
  await ctx.setOffline(false);

  // Sign out clears data.
  await sw.evaluate(() => (self.__fake.mode = 'ok'));
  page.on('dialog', (d) => d.accept());
  await ev(() => chrome.storage.local.set({ authStatus: 'signed_in' }));
  await page.reload();
  await page.getByRole('button', { name: 'Sign out' }).click();
  for (let i = 0; i < 30 && (await get('authStatus')) !== 'signed_out'; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(300);
  assert((await get('authStatus')) === 'signed_out' && !(await get('siteData')), 'sign out clears cached data');

  const errLogs = swLogs.filter((l) => l.startsWith('error'));
  console.log('SW errors:', errLogs);
  await ctx.close();
})();
