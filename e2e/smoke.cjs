// End-to-end smoke test: drives the operator window and checks what the
// audience and stage outputs actually render.
//
//   npm run dev            (in another terminal)
//   npm run e2e
//
// Needs Playwright with Chromium available (`npm i -D playwright` if it is not
// installed globally). Screenshots land in e2e/out/.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = process.env.STAGELIGHT_URL || 'http://127.0.0.1:5173/';
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};
const step = (name) => console.log(`\n${name}`);

/** Waits until fn() is truthy; returns the last value either way. */
async function until(fn, timeout = 4000) {
  const end = Date.now() + timeout;
  let v;
  for (;;) {
    try {
      v = await fn();
    } catch {
      v = undefined;
    }
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 80));
  }
}

// 1×1 red PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  const watch = (p, name) => {
    p.on('console', (m) => m.type() === 'error' && errors.push(`[${name}] ${m.text()}`));
    p.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  };
  watch(page, 'operator');

  const shot = (p, name) => p.screenshot({ path: path.join(OUT, `${name}.png`) });
  const openItem = (title) => page.locator('.sidebar .side-row', { hasText: title }).first().click();
  const cells = () => page.locator('.slide-grid .slide-cell:not(.add-cell)');
  const dockTab = (name) => page.getByRole('tab', { name }).click();
  const liveIndex = () => page.locator('.slide-cell.live').getAttribute('data-slide-index');

  step('Boot');
  await page.goto(BASE);
  await page.waitForSelector('.slide-grid .slide-cell');
  await page.evaluate(() => document.fonts.ready);
  check((await page.title()) === 'Stagelight', 'operator window loads');
  check((await page.locator('.sidebar .side-row').count()) >= 8, 'demo playlist is listed');

  step('Go live + audience output');
  await openItem('Amazing Grace');
  check((await cells().count()) === 8, 'Amazing Grace has 8 slides', String(await cells().count()));
  await page.locator('.media-cell', { hasText: 'Midnight Aurora' }).click();
  await cells().first().click();
  check((await page.locator('.slide-cell.live').count()) === 1, 'clicked slide is marked live');

  const [audience] = await Promise.all([ctx.waitForEvent('page'), page.locator('.output-btn', { hasText: 'Main' }).click()]);
  watch(audience, 'audience');
  await audience.setViewportSize({ width: 1280, height: 720 });
  const audText = () => audience.locator('.output .layer').nth(1).innerText();
  check(!!(await until(async () => /Amazing grace/.test(await audText()))), 'audience shows the live slide');
  check(!!(await until(() => audience.locator('.media-generated').count())), 'audience shows the media background');
  check(!!(await until(() => page.locator('.output-btn.on', { hasText: 'Main' }).count())), 'toolbar shows the Main output as connected');
  check(/John Newton/.test(await audience.locator('.copyright-line').innerText()), 'song credit shows on the first slide');
  await audience.waitForTimeout(500);
  await shot(audience, 'audience-lyrics');

  step('Keyboard navigation');
  await page.keyboard.press('ArrowRight');
  check(!!(await until(async () => /I once was lost/.test(await audText()))), '→ advances');
  check((await audience.locator('.copyright-line').count()) === 0 || !!(await until(async () => (await audience.locator('.fade-in .copyright-line').count()) === 0)), 'credit only on first slide');
  await page.keyboard.press('Space');
  check(!!(await until(async () => /taught my heart/.test(await audText()))), 'Space advances');
  await page.keyboard.press('4');
  check(!!(await until(async () => /ten thousand years/.test(await audText()))), 'group hotkey 4 jumps to Verse 4');
  await page.keyboard.press('ArrowLeft');
  check(!!(await until(async () => /safe thus far/.test(await audText()))), '← goes back');

  step('Looks: a second screen with its own routing');
  const [stream] = await Promise.all([ctx.waitForEvent('page'), page.locator('.output-btn', { hasText: 'Stream' }).click()]);
  watch(stream, 'stream');
  await stream.setViewportSize({ width: 1280, height: 720 });
  const streamText = () => stream.locator('.output .layer').nth(1).innerText();
  const textTop = (p) => p.evaluate(() => {
    const el = document.querySelector('.output .fade-in .slide-text, .output .layer-item:last-child .slide-text');
    return el ? el.getBoundingClientRect().top / window.innerHeight : -1;
  });
  check(!!(await until(async () => /safe thus far/.test(await streamText()))), 'stream screen shows the live lyrics');
  check((await stream.locator('.media-generated').count()) === 0, 'stream screen gets no media background');
  check((await audience.locator('.media-generated').count()) === 1, 'main screen still has the background');
  check(!!(await until(async () => (await textTop(stream)) > 0.6)), 'stream lyrics sit in the lower third', String(await textTop(stream)));
  check((await textTop(audience)) < 0.5, 'main lyrics stay full screen', String(await textTop(audience)));
  check(await stream.evaluate(() => document.body.classList.contains('is-transparent') && getComputedStyle(document.querySelector('.output')).backgroundColor === 'rgba(0, 0, 0, 0)'), 'stream screen is transparent for keying');
  await stream.waitForTimeout(400);
  await shot(stream, 'stream-lower-third');
  const alpha = await stream.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 4, height: 4 } });
  fs.writeFileSync(path.join(OUT, 'stream-corner.png'), alpha);
  // PNG with an alpha channel: colour type 6 at byte 25, and the corner must not be painted.
  const painted = await stream.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  check(alpha[25] === 6 && painted === 'light', 'nothing opaque is painted behind a transparent screen', `colour type ${alpha[25]}, scheme ${painted}`);

  await page.getByRole('tab', { name: 'Stream' }).click();
  check((await page.locator('.preview-stage .output.checker-full').count()) === 1, 'operator can preview the stream screen');
  check((await page.locator('.preview-stage .media-generated').count()) === 0, 'the preview matches that screen (no media)');
  await page.waitForTimeout(500);
  await shot(page, 'operator-stream-preview');
  await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Full Screen Everywhere' });
  check(!!(await until(() => stream.locator('.media-generated').count())), 'switching look sends media to the stream');
  check(!!(await until(async () => (await textTop(stream)) < 0.5)), 'switching look makes stream lyrics full screen');
  await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Room + Stream Lower Thirds' });
  check(!!(await until(async () => (await stream.locator('.media-generated').count()) === 0, 3000)), 'switching back removes it again');
  await page.getByRole('tab', { name: 'Main' }).click();

  await page.getByRole('button', { name: 'Screens and Looks', exact: true }).click();
  await page.getByLabel('Stream: Slides').uncheck();
  check(!!(await until(async () => (await streamText()).trim() === '', 3000)), 'turning off a layer in the look removes it from that screen');
  check(/safe thus far/.test(await audText()), 'other screens are unaffected');
  await page.getByLabel('Stream: Slides').check();
  check(!!(await until(async () => /safe thus far/.test(await streamText()))), 'turning it back on restores it');
  await page.getByRole('button', { name: 'Audience screen' }).click();
  check(!!(await until(() => page.locator('.output-btn', { hasText: 'Screen 3' }).count())), 'a new screen gets its own output button');
  await shot(page, 'screens-and-looks');
  await page.getByRole('button', { name: 'Delete Screen 3' }).click();
  check((await page.locator('.output-btn', { hasText: 'Screen 3' }).count()) === 0, 'deleting the screen removes it');
  await page.keyboard.press('Escape');
  await page.locator('.output-btn', { hasText: 'Stream' }).click();
  check(!!(await until(() => stream.isClosed())), 'toolbar button closes the stream window');
  const [stream2] = await Promise.all([ctx.waitForEvent('page'), page.locator('.output-btn', { hasText: 'Stream' }).click()]);
  watch(stream2, 'stream');

  step('Stage display');
  const [stage] = await Promise.all([ctx.waitForEvent('page'), page.locator('.output-btn', { hasText: 'Stage' }).click()]);
  watch(stage, 'stage');
  await stage.setViewportSize({ width: 1280, height: 720 });
  check(!!(await until(async () => /safe thus far/.test(await stage.locator('.stage-current').innerText()))), 'stage shows current lyrics');
  check(/ten thousand years/.test(await stage.locator('.stage-next-text').innerText()), 'stage shows next lyrics');
  await page.getByPlaceholder('Message to stage…').fill('Wrap it up');
  await page.keyboard.press('Enter');
  check(!!(await until(() => stage.locator('.stage-message', { hasText: 'Wrap it up' }).count())), 'stage message arrives');
  await stage.waitForTimeout(300);
  await shot(stage, 'stage-display');
  await page.locator('.stage-msg').getByRole('button', { name: 'Clear' }).click();

  step('Clear layers');
  await page.keyboard.press('F3');
  check(!!(await until(async () => (await audience.locator('.media-generated').count()) === 0, 3000)), 'F3 clears media');
  await page.keyboard.press('F2');
  check(!!(await until(async () => (await audText()).trim() === '', 3000)), 'F2 clears the slide');

  step('Timers + live tokens');
  await dockTab('Timers');
  await page.getByRole('button', { name: 'Start Service Countdown' }).click();
  await openItem('Welcome & Countdown');
  await cells().nth(1).click();
  check(!!(await until(async () => /4:5\d/.test(await audText()))), 'countdown token renders a running timer', await audText());
  await page.getByRole('button', { name: 'Pause Service Countdown' }).click();

  step('Playlist roll-over');
  await page.keyboard.press('ArrowRight');
  check(!!(await until(async () => /Amazing grace/.test(await audText()))), 'Next at the end rolls into the following playlist item');
  check(/Amazing Grace/.test(await page.locator('.pres-title').innerText()), 'operator view follows to that presentation');

  step('Messages + props');
  await dockTab('Messages');
  const row = page.locator('.message-row', { hasText: 'Nursery Call' });
  await row.getByPlaceholder('Number').fill('42');
  await row.getByRole('button', { name: 'Show' }).click();
  check(!!(await until(() => audience.locator('.message-pill', { hasText: 'child #42' }).count())), 'message with filled token shows');
  await page.keyboard.press('F5');
  check(!!(await until(async () => (await audience.locator('.message-pill').count()) === 0, 3000)), 'F5 clears the message');
  await dockTab('Props');
  await page.locator('.media-cell', { hasText: 'Live Bug' }).click();
  check(!!(await until(() => audience.locator('.output .layer').nth(2).getByText('LIVE').count())), 'prop shows on its layer');
  await audience.waitForTimeout(400);
  await shot(audience, 'audience-prop');
  await page.keyboard.press('F1');
  check(!!(await until(async () => (await audience.locator('.output .slide-text').count()) === 0, 3000)), 'F1 clears everything');

  step('Arrangements');
  await openItem('It Is Well');
  check((await cells().count()) === 9, 'master order has 9 slides', String(await cells().count()));
  await page.locator('.arr-select select').selectOption({ label: 'Sunday AM' });
  check((await cells().count()) === 10, 'arrangement reorders and repeats groups (10 slides)', String(await cells().count()));
  await cells().nth(2).click();
  await page.keyboard.press('c');
  check((await liveIndex()) === '5', 'hotkey C jumps to the NEXT chorus in the arrangement', String(await liveIndex()));
  await shot(page, 'operator-show');

  step('Scripture');
  await page.getByRole('tab', { name: 'Bible' }).click();
  const q = page.getByLabel('Scripture reference or search');
  await q.fill('Romans 8:28');
  check(!!(await until(() => page.locator('.bible-view .slide-cell', { hasText: 'work together for good' }).count(), 8000)), 'KJV passage is found and previewed');
  await q.fill('ps 23:1-3');
  await page.getByLabel('Translation').selectOption('rv1909');
  check(!!(await until(() => page.locator('.bible-view .slide-cell', { hasText: 'Jehová es mi pastor' }).count(), 8000)), 'Reina-Valera lookup works with abbreviations');
  check((await page.locator('.bible-view .slide-cell').count()) === 3, 'one slide per verse');
  await shot(page, 'operator-bible');
  await page.getByRole('button', { name: 'Show now' }).click();
  check(!!(await until(async () => /es mi pastor/i.test(await audText()))), '“Show now” puts scripture on the audience screen');
  check(/Salmos 23:1/.test(await audText()), 'reference is shown with the verse');
  await audience.waitForTimeout(500);
  await shot(audience, 'audience-scripture');
  await q.fill('').catch(() => {});

  step('New presentation from pasted lyrics');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.locator('.modal .import-text').fill(
    'Test Song\n\nVerse 1\nLine one\nLine two\nLine three\nLine four\n\nChorus\nSing it out\nSing it loud\n\nCCLI Song # 1234567\nJane Writer\n© 2020 Example Music',
  );
  await page.locator('.modal').getByRole('button', { name: 'Create' }).click();
  check(/Test Song/.test(await page.locator('.pres-title').innerText()), 'title detected from the first line');
  check((await cells().count()) === 3, 'lyrics split 2 lines per slide (3 slides)', String(await cells().count()));

  step('Reflow');
  await page.getByRole('tab', { name: 'Reflow' }).click();
  const ta = page.getByLabel('Presentation text');
  check(/\[Verse 1\]\nLine one\nLine two\n\nLine three/.test(await ta.inputValue()), 'reflow shows the presentation as text');
  await ta.fill((await ta.inputValue()) + '\n[Bridge]\nA brand new bridge\n');
  check(!!(await until(async () => (await page.locator('.reflow-preview .strip-cell').count()) === 4)), 'typing a new section adds a slide');
  await page.getByRole('button', { name: 'Done' }).click();
  check((await cells().count()) === 4, 'grid reflects the reflowed text');

  step('Slide editor');
  await page.getByRole('tab', { name: 'Edit' }).click();
  await page.waitForSelector('.edit-canvas .el-hit');
  const hit = page.locator('.edit-canvas .el-hit').first();
  await hit.click();
  await page.locator('.inspector .text-edit').fill('Edited in place');
  check(!!(await until(() => page.locator('.edit-canvas .slide-text', { hasText: 'Edited in place' }).count())), 'typing updates the canvas');
  const before = await hit.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  const after = await hit.boundingBox();
  check(after.x - before.x > 30 && after.y - before.y > 20, 'dragging moves the text box', `${before.x},${before.y} → ${after.x},${after.y}`);
  await page.getByLabel('Size').fill('120');
  await shot(page, 'operator-edit');
  await page.mouse.click(5, 500);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  const undone = await hit.boundingBox();
  check(Math.abs(undone.x - before.x) < 2, 'undo restores the drag as one step', `${undone.x} vs ${before.x}`);
  await page.getByRole('button', { name: 'Done' }).click();

  step('Media import');
  await dockTab('Media');
  const media = [{ name: 'red.png', mimeType: 'image/png', buffer: PNG }];
  try {
    const webm = path.join(OUT, 'clip.webm');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=1', '-c:v', 'libvpx', webm]);
    media.push({ name: 'clip.webm', mimeType: 'video/webm', buffer: fs.readFileSync(webm) });
  } catch {
    console.log('  (ffmpeg not available — skipping the video import check)');
  }
  await page.locator('.media-bin input[type=file]').setInputFiles(media);
  check(!!(await until(() => page.locator('.media-cell', { hasText: 'red' }).count(), 8000)), 'imported image appears in the bin');
  await page.locator('.media-cell', { hasText: 'red' }).click();
  check(!!(await until(() => audience.locator('img.media-fill').count())), 'imported image plays on the audience media layer');
  if (media.length > 1) {
    check(!!(await until(() => page.locator('.media-cell', { hasText: 'clip' }).count(), 8000)), 'imported video appears in the bin');
    await page.locator('.media-cell', { hasText: 'clip' }).click();
    const playing = await until(
      () => audience.evaluate(() => {
        const v = document.querySelector('video.media-fill');
        return !!v && !v.paused && v.currentTime > 0;
      }),
      8000,
    );
    check(!!playing, 'imported video plays on the audience output');
  }

  step('Video and audio transport');
  {
    let clip = null;
    let tone = null;
    try {
      const mp = path.join(OUT, 'bumper.webm');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libvpx', '-c:a', 'libvorbis', '-shortest', mp]);
      clip = fs.readFileSync(mp);
      const wav = path.join(OUT, 'walk-in.wav');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', wav]);
      tone = fs.readFileSync(wav);
    } catch {
      console.log('  (ffmpeg not available — skipping the transport checks)');
    }
    if (clip && tone) {
      const video = () => audience.evaluate(() => {
        const v = document.querySelector('video.media-fill');
        return v ? { t: v.currentTime, paused: v.paused, muted: v.muted } : null;
      });
      const voice = (slot) => page.evaluate((sl) => {
        const a = document.querySelector(`.audio-engine audio[data-slot="${sl}"]`);
        return a ? { t: a.currentTime, paused: a.paused, muted: a.muted, volume: a.volume } : null;
      }, slot);
      const transport = page.locator('.media-transport.media');

      await dockTab('Media');
      await page.locator('.media-bin input[type=file]').setInputFiles([{ name: 'bumper.webm', mimeType: 'video/webm', buffer: clip }]);
      const cell = page.locator('.media-cell', { hasText: 'bumper' });
      check(!!(await until(() => cell.count(), 8000)), 'video is imported');
      check(/VIDEO 0:04/.test(await cell.innerText()), 'its length is read on import', await cell.innerText());

      // As a background: loops silently, and can still be paused and scrubbed.
      await cell.click();
      check(!!(await until(async () => { const v = await video(); return v && !v.paused && v.t > 0.2; }, 8000)), 'background video plays on the output');
      check(!!(await until(async () => (await voice('media'))?.paused === true && (await voice('media')).muted === true)), 'a background video makes no sound');
      await transport.getByRole('button', { name: 'Pause video' }).click();
      check(!!(await until(async () => (await video())?.paused === true)), 'Pause stops the output');
      await transport.getByLabel('Video position').fill('2.5');
      check(!!(await until(async () => Math.abs((await video()).t - 2.5) < 0.1)), 'scrubbing moves the paused output to that frame', JSON.stringify(await video()));
      await transport.getByRole('button', { name: 'Play video' }).click();
      check(!!(await until(async () => { const v = await video(); return v && !v.paused && v.t > 2.6; })), 'Play resumes from there');

      // As a foreground video: once, with sound, without the lyrics.
      await openItem('Amazing Grace');
      await cells().first().click();
      await cell.click({ button: 'right' });
      await page.locator('.menu-item', { hasText: 'Foreground' }).click();
      check(/FOREGROUND/.test(await cell.innerText()), 'video can be marked as a foreground video');
      await cell.click();
      await cell.click();
      check(!!(await until(async () => (await audText()).trim() === '')), 'taking a foreground video live clears the lyrics');
      check(!!(await until(async () => { const a = await voice('media'); return a && !a.paused && !a.muted && a.t > 0.2; }, 8000)), 'its sound plays from the operator computer');
      check((await video()).muted === true, 'the output window itself stays silent');
      const drift = await until(async () => { const a = await voice('media'); const v = await video(); return a && v && !v.paused && Math.abs(a.t - v.t) < 0.25; });
      check(!!drift, 'picture and sound stay together');
      await transport.getByLabel('Video volume').fill('0.4');
      check(!!(await until(async () => Math.abs((await voice('media')).volume - 0.4) < 0.01)), 'volume follows the slider');
      check(!!(await until(async () => /video\s*-0:0[0-3]/i.test(await stage.locator('.stage-meters').innerText()))), 'stage display counts the video down', await stage.locator('.stage-meters').innerText());
      await shot(page, 'operator-transport');
      check(!!(await until(async () => (await audience.locator('video.media-fill').count()) === 0, 8000)), 'the video clears itself when it ends');
      check((await page.locator('.media-transport.media').count()) === 0, 'and its transport goes away');

      // Audio bin.
      await dockTab('Audio');
      await page.getByLabel('Audio files to import').setInputFiles([{ name: 'walk-in.wav', mimeType: 'audio/wav', buffer: tone }]);
      const row = page.locator('.audio-row', { hasText: 'walk-in' });
      check(!!(await until(() => row.count(), 8000)) && /0:03/.test(await row.innerText()), 'audio is imported with its length');
      await row.getByRole('button', { name: 'Loop walk-in' }).click();
      await row.getByRole('button', { name: 'Play walk-in' }).click();
      check(!!(await until(async () => { const a = await voice('audio'); return a && !a.paused && a.t > 0.2; }, 8000)), 'audio plays from the operator computer');
      const audioBar = page.locator('.media-transport.audio');
      await audioBar.getByRole('button', { name: 'Pause audio' }).click();
      check(!!(await until(async () => (await voice('audio')).paused === true)), 'audio can be paused');
      await audioBar.getByRole('button', { name: 'Play audio' }).click();
      await cells().nth(1).click();
      check(!!(await until(async () => (await voice('audio')).paused === false)) && /I once was lost/.test(await audText()), 'audio keeps playing while slides change');
      await page.keyboard.press('F6');
      check(!!(await until(async () => (await voice('audio')) === null)), 'F6 clears audio');
      check(/I once was lost/.test(await audText()), 'without touching the slide');
      await row.getByRole('button', { name: 'Play walk-in' }).click();
      await until(async () => (await voice('audio')) !== null);
      await page.keyboard.press('F1');
      check(!!(await until(async () => (await voice('audio')) === null)), 'Clear All stops audio too');
      await dockTab('Media');
    }
  }

  step('Import from other programs');
  {
    // The ProPresenter 7 document used by the unit tests (encoded from the published schema).
    const fixtures = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'import', '__tests__', 'fixtures.ts'), 'utf8');
    const pro7 = Buffer.from(/PRO7_PRESENTATION = \[([\s\S]*?)\]/.exec(fixtures)[1].replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
    const openLyrics = `<?xml version="1.0"?><song xmlns="http://openlyrics.info/namespace/2009/song"><properties><titles><title>Be Thou My Vision</title></titles><verseOrder>v1 c v1</verseOrder></properties><lyrics><verse name="v1"><lines>Be Thou my vision<br/>O Lord of my heart</lines></verse><verse name="c"><lines>High King of heaven</lines></verse></lyrics></song>`;
    const chordPro = '{title: Doxology}\n{comment: Verse 1}\n[G]Praise God from [D]whom all blessings flow\nPraise Him all creatures here below\n';
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByLabel('Files to import').setInputFiles([
      { name: 'Amazing Grace.pro', mimeType: 'application/octet-stream', buffer: pro7 },
      { name: 'be-thou.xml', mimeType: 'text/xml', buffer: Buffer.from(openLyrics) },
      { name: 'doxology.cho', mimeType: 'text/plain', buffer: Buffer.from(chordPro) },
      { name: 'notes.xml', mimeType: 'text/xml', buffer: Buffer.from('<html/>') },
    ]);
    const rows = page.locator('.import-list tbody tr');
    check(!!(await until(() => rows.count().then((n) => n === 3))), 'three presentations are read from four files', String(await rows.count()));
    check(/ProPresenter 7/.test(await rows.nth(0).innerText()) && /OpenLyrics/.test(await rows.nth(1).innerText()) && /ChordPro/.test(await rows.nth(2).innerText()), 'each file is recognised by its content');
    check((await rows.nth(0).locator('.badge').count()) === 1, 'a title already in the library is flagged');
    check(/notes\.xml/.test(await page.locator('.import-skipped').innerText()), 'the unreadable file is listed with a reason');
    check(/^2 presentations/.test(await page.locator('.modal-foot .muted').innerText()), 'the duplicate is left out by default');
    await shot(page, 'import-dialog');
    await page.locator('.toggle', { hasText: 'Skip titles' }).locator('input').uncheck();
    check(/^3 presentations · 7 slides/.test(await page.locator('.modal-foot .muted').innerText()), 'it can be imported anyway', await page.locator('.modal-foot .muted').innerText());
    await page.locator('.modal-foot').getByRole('button', { name: 'Import' }).click();
    check(!!(await until(() => page.locator('.import-done', { hasText: 'Imported 3 presentations' }).count())), 'import reports what it added');
    await page.getByRole('button', { name: 'Done' }).click();
    check(/Amazing Grace/.test(await page.locator('.pres-title').innerText()) && (await cells().count()) === 5, 'the imported song opens with its arrangement applied (5 slides)', String(await cells().count()));
    check(/Praise God \u2014 Amen/.test(await cells().nth(3).innerText()), 'slide text came across from RTF, special characters included', await cells().nth(3).innerText());
    await page.locator('.sidebar .side-row', { hasText: 'Be Thou My Vision' }).first().click();
    check((await cells().count()) === 3, 'OpenLyrics verse order becomes the arrangement (3 slides)', String(await cells().count()));
    await cells().first().click();
    check(!!(await until(async () => /Be Thou my vision/.test(await audText()))), 'an imported song goes live');
  }

  step('Persistence');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('.sidebar .side-row');
  await page.locator('.sidebar .side-row', { hasText: 'Library' }).first().click();
  check(!!(await until(() => page.locator('.sidebar .side-row', { hasText: 'Test Song' }).count())), 'library survives a reload');
  check(!!(await until(() => page.locator('.output-btn.on').count().then((n) => n === 3), 5000)), 'outputs reconnect after an operator reload');
  await dockTab('Media');
  check((await page.locator('.media-cell', { hasText: 'red' }).count()) === 1, 'imported media survives a reload');

  step('Console');
  check(errors.length === 0, 'no console errors in any window', errors.slice(0, 5).join(' | '));

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
