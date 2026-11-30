// Renders every page (demo data) in light/dark at popup, 480px and 1280px
// widths into .output/screenshots for design review and store listing.
// Run: npm run build && npm run screenshots   (needs Playwright + Chromium)
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const ext = path.resolve(__dirname, '../../.output/chrome-mv3');
const out = path.resolve(__dirname, '../../.output/screenshots');
require('fs').mkdirSync(out, { recursive: true });
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), 'pulsebar-shots-' + Date.now()), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  console.log('extension id', id);
  const errors = [];
  const shot = async (name, url, width, height, scheme = 'light') => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push(name + ' console: ' + m.text()));
    await p.emulateMedia({ colorScheme: scheme });
    await p.setViewportSize({ width, height });
    await p.goto(`chrome-extension://${id}/${url}`);
    await p.waitForTimeout(600);
    await p.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
    await p.close();
  };
  await shot('popup-demo', 'popup.html?demo', 380, 600);
  await shot('popup-demo-dark', 'popup.html?demo', 380, 600, 'dark');
  await shot('popup-empty', 'popup.html', 380, 400);
  await shot('dashboard-1280', 'dashboard.html?demo', 1280, 900);
  await shot('dashboard-480', 'dashboard.html?demo', 480, 900);
  await shot('dashboard-dark', 'dashboard.html?demo', 1280, 900, 'dark');
  await shot('detail-1280', 'detail.html?demo', 1280, 900);
  await shot('detail-480', 'detail.html?demo', 480, 900);
  await shot('detail-dark', 'detail.html?demo', 1280, 900, 'dark');
  await shot('options', 'options.html', 1000, 900);
  await shot('onboarding', 'onboarding.html', 1000, 700);
  await shot('privacy', 'privacy.html', 900, 700);
  console.log('pages opened at install:', ctx.pages().map((p) => p.url()));
  console.log('errors', errors);
  await ctx.close();
})();
