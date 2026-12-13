// Smoke test for the desktop shell: launches Electron against the production
// build and checks the operator → audience round trip.
//   npm run build && node e2e/desktop.cjs      (use xvfb-run on a headless box)
const { _electron: electron } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');

(async () => {
  const root = path.join(__dirname, '..');
  const app = await electron.launch({
    executablePath: require(path.join(root, 'node_modules', 'electron')),
    // A throwaway profile, so runs do not see each other's library or media.
    args: [root, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'stagelight-e2e-'))}`, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])],
  });
  let failures = 0;
  const check = (ok, label, detail = '') => {
    console.log(`${ok ? '  ✓' : '  ✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
    if (!ok) failures++;
  };

  const page = await app.firstWindow();
  await page.waitForSelector('.slide-grid .slide-cell', { timeout: 20000 });
  check(new URL(page.url()).protocol === 'app:', 'app is served from its private origin', page.url());
  const displays = await page.evaluate(() => window.stagelight.getDisplays());
  check(Array.isArray(displays) && displays.length >= 1, 'display list reaches the renderer', JSON.stringify(displays));

  await page.locator('.sidebar .side-row', { hasText: 'Amazing Grace' }).first().click();
  await page.locator('.slide-grid .slide-cell').first().click();
  const [audience] = await Promise.all([app.waitForEvent('window'), page.locator('.output-btn', { hasText: 'Main' }).click()]);
  await audience.waitForSelector('.output .slide-text', { timeout: 10000 });
  check(/Amazing grace/.test(await audience.locator('.output').innerText()), 'audience window renders the live slide');
  await page.keyboard.press('ArrowRight');
  await audience.waitForFunction(() => /I once was lost/.test(document.querySelector('.output').innerText), null, { timeout: 5000 }).catch(() => {});
  check(/I once was lost/.test(await audience.locator('.output').innerText()), 'advancing updates the audience window');

  // Network outputs hosted by the desktop app.
  const { chromium } = require('playwright');
  const http = require('http');
  const PORT = 4697;
  const reachable = () => new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: PORT, path: '/api/info' }, (res) => resolve(res.statusCode === 200) || res.resume()).on('error', () => resolve(false));
  });
  check(!(await reachable()), 'network server is off by default');
  const denied = await audience.evaluate(() => window.stagelight.network.set({ enabled: true, port: 4697 }).then(() => false, () => true));
  check(denied && !(await reachable()), 'output windows cannot switch the server on');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Port').fill(String(PORT));
  await page.locator('.toggle', { hasText: 'Share outputs on the local network' }).locator('input').check();
  const listed = await page.waitForSelector('.net-urls code', { timeout: 8000 }).then(() => true, () => false);
  check(listed && (await reachable()), 'switching it on in Settings starts the server and lists addresses');
  await page.keyboard.press('Escape');

  const browser = await chromium.launch();
  const device = await browser.newPage();
  await device.goto(`http://127.0.0.1:${PORT}/main`);
  const shows = (re) => device.waitForFunction((src) => new RegExp(src).test(document.querySelector('.output')?.innerText ?? ''), re.source, { timeout: 8000 }).then(() => true, () => false);
  check(await shows(/I once was lost/), 'a browser on the network shows the live slide');
  await page.keyboard.press('ArrowRight');
  check(await shows(/taught my heart/), 'and follows the operator');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');
  await page.locator('.media-bin input[type=file]').setInputFiles([{ name: 'red.png', mimeType: 'image/png', buffer: PNG }]);
  await page.locator('.media-cell', { hasText: 'red' }).click();
  const relayed = await device.waitForFunction(() => {
    const img = document.querySelector('img.media-fill');
    return !!img && img.complete && img.naturalWidth === 2;
  }, null, { timeout: 12000 }).then(() => true, () => false);
  check(relayed, 'imported media is relayed from the desktop app to network outputs');
  const info = await device.evaluate(() => fetch('/api/info').then((r) => r.json()));
  check(info.operator === null, 'the hosted server never hands out the operator token');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('.toggle', { hasText: 'Share outputs on the local network' }).locator('input').uncheck();
  await page.keyboard.press('Escape');
  let down = false;
  for (let i = 0; i < 40 && !down; i++) {
    down = !(await reachable());
    if (!down) await new Promise((r) => setTimeout(r, 100));
  }
  check(down, 'switching it off stops the server');
  await browser.close();

  await page.getByRole('tab', { name: 'Bible' }).click();
  await page.getByLabel('Scripture reference or search').fill('John 3:16');
  const found = await page.waitForSelector('.bible-view .slide-cell', { timeout: 10000 }).then(() => true, () => false);
  check(found, 'bundled Bible loads over app://');

  await app.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll desktop checks passed');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
