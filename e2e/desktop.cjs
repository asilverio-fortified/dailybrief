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
    // A made-up camera stands in for a real one; whether a page may open it is still up to the app.
    args: [root, '--use-fake-device-for-media-stream', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'stagelight-e2e-'))}`, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])],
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

  // Video inputs: the app's own windows may open a camera, and nothing more than that.
  const hasPicture = (p, timeout = 12000) => p.waitForFunction(() => {
    const v = document.querySelector('.output [data-layer="video"] .video-input[data-state="live"] video');
    return !!v && v.videoWidth > 0;
  }, null, { timeout }).then(() => true, () => false);
  await page.getByRole('tab', { name: 'Video' }).click();
  await page.getByRole('button', { name: /Add camera/ }).click();
  const added = await page.waitForSelector('.video-card .video-input[data-state="live"]', { timeout: 12000 }).then(() => true, () => false);
  check(added, 'a camera can be added in the desktop app', added ? '' : await page.locator('.video-bin').innerText());
  await page.locator('.video-thumb').first().click();
  check(await hasPicture(audience), 'and shows in the audience window');
  const mic = await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => (s.getTracks().forEach((t) => t.stop()), 'allowed'), (e) => e.name));
  check(mic === 'NotAllowedError', 'the microphone is not opened to the app', mic);
  // MIDI controllers are allowed for the app's own pages (asked for the way the app asks: no system-exclusive messages).
  const midi = await page.evaluate(() => navigator.requestMIDIAccess({ sysex: false }).then((a) => (a.sysexEnabled ? 'allowed with sysex' : 'allowed'), (e) => e.name));
  // A machine with no MIDI system at all (a bare test server) fails later, with InvalidStateError; a refusal is NotAllowedError.
  check(midi === 'allowed' || midi === 'InvalidStateError', `MIDI is not refused to the app (${midi === 'allowed' ? 'opened' : 'this machine has no MIDI system'})`, midi);
  await page.getByRole('tab', { name: 'Media' }).click();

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
  await page.getByLabel('Port', { exact: true }).fill(String(PORT));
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
  check(await hasPicture(device, 20000), 'the live camera reaches it from the desktop app');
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
