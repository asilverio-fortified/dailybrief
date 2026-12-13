// Smoke test for the desktop shell: launches Electron against the production
// build and checks the operator → audience round trip.
//   npm run build && node e2e/desktop.cjs      (use xvfb-run on a headless box)
const { _electron: electron } = require('playwright');
const path = require('path');

(async () => {
  const root = path.join(__dirname, '..');
  const app = await electron.launch({
    executablePath: require(path.join(root, 'node_modules', 'electron')),
    args: [root, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])],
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
  const [audience] = await Promise.all([app.waitForEvent('window'), page.getByRole('button', { name: /Audience/ }).click()]);
  await audience.waitForSelector('.output .slide-text', { timeout: 10000 });
  check(/Amazing grace/.test(await audience.locator('.output').innerText()), 'audience window renders the live slide');
  await page.keyboard.press('ArrowRight');
  await audience.waitForFunction(() => /I once was lost/.test(document.querySelector('.output').innerText), null, { timeout: 5000 }).catch(() => {});
  check(/I once was lost/.test(await audience.locator('.output').innerText()), 'advancing updates the audience window');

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
