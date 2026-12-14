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
const zlib = require('zlib');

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

/** The colour a page is showing at one point (first pixel of a tiny screenshot). */
async function pixel(p, x, y, alpha = false) {
  const png = await p.screenshot({ clip: { x, y, width: 1, height: 1 }, omitBackground: alpha });
  const idat = [];
  for (let off = 8; off < png.length;) {
    const len = png.readUInt32BE(off);
    if (png.toString('ascii', off + 4, off + 8) === 'IDAT') idat.push(png.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  return alpha ? [raw[1], raw[2], raw[3], png[25] === 6 ? raw[4] : 255] : [raw[1], raw[2], raw[3]];
}
const isBlack = (c) => c[0] < 8 && c[1] < 8 && c[2] < 8;
const isRed = (c) => c[0] > 240 && c[1] < 16 && c[2] < 16;

/** A solid-colour PNG. (A 1×1 picture stretched over the output rasterises unevenly, so colour checks use a real size.) */
function solidPng(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([r, g, b]))]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// 1×1 red PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

(async () => {
  // A made-up camera (a moving test pattern) stands in for a real one.
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2, permissions: ['camera'] });
  // A made-up MIDI controller too: window.__midi([status, data1, data2]) plays a message on it.
  await ctx.addInitScript(() => {
    const port = { name: 'Test Pedal', state: 'connected', onmidimessage: null };
    window.__midi = (bytes) => port.onmidimessage && port.onmidimessage({ data: new Uint8Array(bytes) });
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['pedal', port]]), onstatechange: null });
  });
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
  const audText = () => audience.locator('.output [data-layer="slide"]').innerText();
  check(!!(await until(async () => /Amazing grace/.test(await audText()))), 'audience shows the live slide');
  check(!!(await until(() => audience.locator('.media-generated').count())), 'audience shows the media background');
  check(!!(await until(() => page.locator('.output-btn.on', { hasText: 'Main' }).count())), 'toolbar shows the Main output as connected');
  check(/John Newton/.test(await audience.locator('.copyright-line').innerText()), 'song credit shows on the first slide');
  await audience.waitForTimeout(500);
  await shot(audience, 'audience-lyrics');

  step('Keyboard navigation');
  await page.keyboard.press('ArrowRight');
  check(!!(await until(async () => /I once was lost/.test(await audText()))), '→ advances');
  check((await audience.locator('.copyright-line').count()) === 0 || !!(await until(async () => (await audience.locator('.layer-item:not([data-transit="leave"]) .copyright-line').count()) === 0)), 'credit only on first slide');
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
  const streamText = () => stream.locator('.output [data-layer="slide"]').innerText();
  const textTop = (p) => p.evaluate(() => {
    const el = document.querySelector('.output [data-layer="slide"] > .layer-item:last-child .slide-text');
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

  await page.getByRole('button', { name: 'Screens and looks', exact: true }).click();
  await page.getByLabel('Stream: Slides').uncheck();
  check(!!(await until(async () => (await streamText()).trim() === '', 3000)), 'turning off a layer in the look removes it from that screen');
  check(/safe thus far/.test(await audText()), 'other screens are unaffected');
  await page.getByLabel('Stream: Slides').check();
  check(!!(await until(async () => /safe thus far/.test(await streamText()))), 'turning it back on restores it');
  await page.getByRole('tab', { name: 'Screens', exact: true }).click();
  await page.getByRole('button', { name: 'Audience screen' }).click();
  check(!!(await until(() => page.locator('.output-btn', { hasText: 'Screen 4' }).count())), 'a new screen gets its own output button');
  await shot(page, 'screens-and-looks');
  await page.getByRole('button', { name: 'Delete Screen 4' }).click();
  check((await page.locator('.output-btn', { hasText: 'Screen 4' }).count()) === 0, 'deleting the screen removes it');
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
  check(!!(await until(() => audience.locator('.output [data-layer="props"]').getByText('LIVE').count())), 'prop shows on its layer');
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
  await page.getByRole('button', { name: 'New…', exact: true }).click();
  await page.locator('.modal .import-text').fill(
    'Test Song\n\nVerse 1\nLine one\nLine two\nLine three\nLine four\n\nChorus\nSing it out\nSing it loud\n\nCCLI Song # 1234567\nJane Writer\n© 2020 Example Music',
  );
  await page.locator('.modal').getByRole('button', { name: 'Create' }).click();
  check(/Test Song/.test(await page.locator('.pres-title').innerText()), 'title detected from the first line');
  check((await cells().count()) === 3, 'lyrics split 2 lines per slide (3 slides)', String(await cells().count()));

  step('Reflow');
  await page.getByRole('tab', { name: 'Reflow' }).click();
  const ta = page.getByLabel('Presentation text');
  check(!!(await until(async () => /\[Verse 1\]\nLine one\nLine two\n\nLine three/.test(await ta.inputValue()))), 'reflow shows the presentation as text', await ta.inputValue());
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
      check(!!(await until(async () => /video\s*-0:0[0-3]/i.test(await stage.locator('.stage-timer.video').innerText()))), 'stage display counts the video down', await stage.locator('.stage-view').innerText());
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

  step('Announcement layer');
  {
    const annText = (p) => p.locator('.output [data-layer="announcements"]').innerText();
    const strip = page.locator('.media-transport.announcement');
    await openItem('Amazing Grace');
    await cells().nth(1).click();
    await openItem('Announcements');
    check((await cells().count()) === 3, 'demo announcement loop has 3 slides');
    check((await page.getByLabel('Layer', { exact: true }).inputValue()) === 'announcements', 'it is set to play on the announcement layer');
    await page.getByLabel('Advance', { exact: true }).selectOption('3');
    await cells().first().click();
    check(!!(await until(async () => /Welcome Lunch/.test(await annText(audience)))), 'announcement shows on its own layer');
    check(/I once was lost/.test(await audText()), 'the slide layer keeps its lyrics underneath');
    await page.getByRole('tab', { name: 'Stream' }).click();
    check((await page.locator('.preview-stage [data-layer="announcements"]').innerText()).trim() === '' && /I once was lost/.test(await page.locator('.preview-stage [data-layer="slide"]').innerText()), 'the look keeps announcements off the stream');
    await page.getByRole('tab', { name: 'Main' }).click();
    check((await strip.count()) === 1 && /1\s*\/ 3/.test(await strip.innerText()), 'operator sees the loop and where it is', await strip.innerText().catch(() => ''));
    await shot(page, 'operator-announcements');
    check(!!(await until(async () => /Youth Night/.test(await annText(audience)), 6000)), 'the loop advances by itself');
    await strip.getByRole('button', { name: 'Hold announcements' }).click();
    await page.waitForTimeout(3600);
    check(/Youth Night/.test(await annText(audience)), 'Hold keeps it on the current announcement');
    await strip.getByRole('button', { name: 'Next announcement' }).click();
    check(!!(await until(async () => /Serve Day/.test(await annText(audience)))), 'Next moves the loop by hand');
    await strip.getByRole('button', { name: 'Resume announcements' }).click();
    check(!!(await until(async () => /Welcome Lunch/.test(await annText(audience)), 6000)), 'after the last one it starts over');
    await strip.getByRole('button', { name: 'Hold announcements' }).click();

    await page.keyboard.press('ArrowRight');
    check(!!(await until(async () => /Youth Night/.test(await annText(audience)))) && /I once was lost/.test(await audText()), 'with the loop open, → drives the loop, not the service');
    await openItem('Amazing Grace');
    await page.keyboard.press('ArrowRight');
    check(!!(await until(async () => /taught my heart/.test(await audText()))) && /Youth Night/.test(await annText(audience)), 'with a song open, → drives the service, not the loop');

    await page.keyboard.press('F7');
    check(!!(await until(async () => (await annText(audience)).trim() === '')) && (await strip.count()) === 0, 'F7 clears the announcement layer');
    check(/taught my heart/.test(await audText()), 'without touching the slide');

    // A foreground video takes the screen from the loop, then gives it back.
    const bumper = page.locator('.media-cell', { hasText: 'bumper' });
    if (await bumper.count()) {
      await openItem('Announcements');
      await cells().nth(1).click();
      await strip.getByRole('button', { name: 'Hold announcements' }).click();
      await until(async () => /Youth Night/.test(await annText(audience)));
      await bumper.click();
      check(!!(await until(async () => (await audience.locator('video.media-fill').count()) === 1 && (await annText(audience)).trim() === '')), 'a foreground video hides the loop while it plays');
      check(!!(await until(async () => (await audience.locator('video.media-fill').count()) === 0 && /Youth Night/.test(await annText(audience)), 9000)), 'and the loop is back when the video ends');
      await page.keyboard.press('F7');
    }

    // A loop made straight from picture files.
    let pics = null;
    try {
      pics = ['blue', 'green'].map((c) => {
        const f = path.join(OUT, `ann-${c}.png`);
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${c}:s=320x180`, '-frames:v', '1', f]);
        return { name: `0${c === 'blue' ? 1 : 2}-${c}.png`, mimeType: 'image/png', buffer: fs.readFileSync(f) };
      });
    } catch {
      console.log('  (ffmpeg not available — skipping the picture loop checks)');
    }
    if (pics) {
      await page.getByRole('button', { name: 'New…', exact: true }).click();
      await page.getByLabel('Title').fill('Lobby Loop');
      await page.getByLabel('Type', { exact: true }).selectOption('announcements');
      await page.getByLabel('Pictures to make slides from').setInputFiles(pics);
      check(!!(await until(async () => (await cells().count()) === 2, 8000)), 'pictures become a presentation, one slide each');
      check((await page.getByLabel('Layer', { exact: true }).inputValue()) === 'announcements' && (await page.getByLabel('Advance', { exact: true }).inputValue()) === '8', 'made as a self-advancing announcement loop');
      await cells().first().click();
      check(!!(await until(() => audience.locator('.output [data-layer="announcements"] img').count())), 'its pictures show on the announcement layer');
      await page.keyboard.press('F7');
    }
    await openItem('Amazing Grace');
  }

  step('Masks');
  {
    const main = (label) => page.getByLabel(`Main: ${label}`);
    await page.keyboard.press('F1');
    await dockTab('Media');
    await page.locator('.media-bin input[type=file]').setInputFiles([{ name: 'card.png', mimeType: 'image/png', buffer: solidPng(320, 180, [255, 0, 0]) }]);
    await page.locator('.media-cell', { hasText: 'card' }).first().click();
    check(!!(await until(async () => isRed(await pixel(audience, 8, 8)) && isRed(await pixel(audience, 640, 360)) && isRed(await pixel(audience, 1000, 100)), 8000)), 'unmasked, the picture fills the screen to its corners');

    await page.getByRole('button', { name: 'Screens and looks', exact: true }).click();
    await main('mask').selectOption({ label: 'Oval' });
    check(!!(await until(async () => isBlack(await pixel(audience, 8, 8)))), 'an oval mask hides the corners', String(await pixel(audience, 8, 8)));
    check(isRed(await pixel(audience, 640, 360)), 'and keeps the middle', String(await pixel(audience, 640, 360)));
    await shot(page, 'looks');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Stream' }).click();
    check((await page.locator('.preview-stage .layers').count()) === 1 && (await page.locator('.preview-stage .layers.masked').count()) === 0, 'other screens are not masked');
    await page.getByRole('tab', { name: 'Main' }).click();
    check((await page.locator('.preview-stage .layers.masked').count()) === 1, 'the operator preview shows the mask');
    await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Full Screen Everywhere' });
    check(!!(await until(async () => isRed(await pixel(audience, 8, 8)))), 'the mask belongs to the look: another look, no mask');
    await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Room + Stream Lower Thirds' });
    await until(async () => isBlack(await pixel(audience, 8, 8)));

    // Shape a new mask and watch the output follow.
    await page.getByRole('button', { name: 'Screens and looks', exact: true }).click();
    await page.getByRole('tab', { name: 'Masks', exact: true }).click();
    await page.getByRole('button', { name: 'New mask' }).click();
    check(/Keeps 1800 × 960/.test(await page.locator('.mask-fields').innerText()), 'a new mask starts as an inset rounded rectangle', await page.locator('.mask-fields').innerText());
    await page.locator('.mask-insets').first().locator('input').nth(3).fill('960');
    check(!!(await until(async () => /Keeps 900 × 960/.test(await page.locator('.mask-fields').innerText()))), 'changing an inset changes what is kept');
    await page.waitForTimeout(300);
    await shot(page, 'masks');
    await page.getByRole('tab', { name: 'Looks', exact: true }).click();
    await main('mask').selectOption({ label: 'Mask 4' });
    check(!!(await until(async () => isBlack(await pixel(audience, 300, 360)) && isRed(await pixel(audience, 900, 360)))), 'the output is cut where the mask says', `${await pixel(audience, 300, 360)} / ${await pixel(audience, 900, 360)}`);
    await shot(audience, 'audience-mask');
    check(isRed(await pixel(audience, 1000, 100)) && isRed(await pixel(audience, 1200, 600)), 'what the mask keeps is untouched');
    await page.getByRole('tab', { name: 'Masks', exact: true }).click();
    check(/Keeps 900 × 960/.test(await page.locator('.mask-fields').innerText()), 'the mask being worked on stays selected across tabs');
    await page.getByLabel('Hide the inside instead of the outside').check();
    check(!!(await until(async () => isRed(await pixel(audience, 300, 360)) && isBlack(await pixel(audience, 900, 360)))), 'inverting swaps what is hidden');

    // A picture as a mask: its solid half hides the output.
    let cutout = null;
    try {
      const f = path.join(OUT, 'mask-left.png');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180,format=rgba', '-vf', "geq=r=0:g=0:b=0:a='if(lt(X,W/2),255,0)'", '-frames:v', '1', f]);
      cutout = fs.readFileSync(f);
    } catch {
      console.log('  (ffmpeg not available — skipping the picture mask checks)');
    }
    if (cutout) {
      await page.getByLabel('Hide the inside instead of the outside').uncheck();
      await page.getByLabel('Mask shape').selectOption('image');
      await page.getByLabel('Mask picture file').setInputFiles([{ name: 'left-half.png', mimeType: 'image/png', buffer: cutout }]);
      check(!!(await until(async () => isBlack(await pixel(audience, 300, 360)) && isRed(await pixel(audience, 900, 360)), 8000)), 'a picture mask hides the output where the picture is solid', `${await pixel(audience, 300, 360)} / ${await pixel(audience, 900, 360)}`);
      await page.getByLabel('Show only where the picture is solid').check();
      check(!!(await until(async () => isRed(await pixel(audience, 300, 360)) && isBlack(await pixel(audience, 900, 360)))), 'or the other way round');
    }
    await page.getByRole('button', { name: 'Delete mask' }).click();
    check(!!(await until(async () => isRed(await pixel(audience, 300, 360)) && isRed(await pixel(audience, 900, 360)))), 'deleting a mask takes it off the screens that used it');
    // On a transparent screen a mask cuts the picture out rather than painting over it.
    await stream2.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('tab', { name: 'Looks', exact: true }).click();
    await page.getByLabel('Stream: Media').check();
    await page.getByLabel('Stream: mask').selectOption({ label: 'Oval' });
    const cut = await until(async () => (await pixel(stream2, 8, 8, true))[3] === 0 && (await pixel(stream2, 640, 360, true))[3] === 255, 8000);
    check(!!cut, 'on a transparent screen the masked area stays see-through', `${await pixel(stream2, 8, 8, true)} / ${await pixel(stream2, 640, 360, true)}`);
    await page.getByLabel('Stream: mask').selectOption('');
    await page.getByLabel('Stream: Media').uncheck();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F1');
  }

  step('Video inputs');
  {
    await dockTab('Video');
    check((await page.locator('.video-card').count()) === 0, 'no inputs to begin with');
    await page.getByRole('button', { name: /Add camera/ }).click();
    const card = page.locator('.video-card').first();
    check(!!(await until(() => card.count(), 8000)), 'a camera on this computer is added as an input');
    check(!!(await until(() => card.locator('.video-input[data-state="live"]').count(), 8000)), 'its thumbnail shows the picture');
    await openItem('Amazing Grace');
    await cells().first().click();
    await card.locator('.video-thumb').click();
    const audVideo = audience.locator('.output [data-layer="video"] .video-input[data-state="live"] video');
    check(!!(await until(() => audVideo.count(), 8000)), 'the camera reaches the audience screen');
    check(!!(await until(() => audVideo.evaluate((v) => v.videoWidth > 0 && v.currentTime > 0.2), 8000)), 'and its picture is moving');
    const order = await audience.evaluate(() => [...document.querySelectorAll('.output [data-layer]')].map((n) => n.dataset.layer).join(' '));
    check(order === 'video media slide announcements props messages', 'the camera is the bottom layer', order);
    check(/Amazing grace/.test(await audText()), 'with the slide on top of it');
    check(!isBlack(await pixel(audience, 640, 360)), 'the screen shows a picture');
    check((await stream2.locator('.video-input').count()) === 0, 'the look keeps the camera off the stream screen');
    check((await page.locator('.clear-btn.active', { hasText: 'Video' }).count()) === 1 && (await card.locator('.badge.live').count()) === 1, 'the operator sees that the input is live');

    await card.locator('.toggle', { hasText: 'Mirror' }).locator('input').check();
    check(!!(await until(() => audVideo.evaluate((v) => /scaleX\(-1\)/.test(v.style.transform)))), 'mirroring applies to the live picture');
    await card.getByRole('button', { name: 'Fit', exact: true }).click();
    check(!!(await until(() => audVideo.evaluate((v) => v.style.objectFit === 'contain'))), 'so does fit / fill');
    await card.locator('.toggle', { hasText: 'Mirror' }).locator('input').uncheck();
    await card.getByRole('button', { name: 'Fill', exact: true }).click();
    await audience.waitForTimeout(400);
    await shot(page, 'operator-video-input');
    await shot(audience, 'audience-camera');

    await page.keyboard.press('F8');
    check(!!(await until(async () => (await audience.locator('.video-input').count()) === 0, 4000)), 'F8 clears the video input');
    check(/Amazing grace/.test(await audText()), 'and leaves the slide');
    await card.locator('.video-thumb').click();
    await until(() => audVideo.count(), 8000);
    await page.keyboard.press('F1');
    check(!!(await until(async () => (await audience.locator('.video-input').count()) === 0, 4000)), 'Clear All clears it too');
  }

  step('Stage layouts');
  {
    await openItem('Amazing Grace');
    await cells().first().click();
    const kinds = () => stage.evaluate(() => [...document.querySelectorAll('[data-stage-kind]')].map((n) => n.dataset.stageKind).join(' '));
    check(!!(await until(async () => /Amazing grace/.test(await stage.locator('.stage-current').innerText()))) && /title/.test(await kinds()), 'the stage screen starts on the Standard layout', await kinds());
    await page.getByLabel('Stage layout', { exact: true }).selectOption({ label: 'Lyrics, large' });
    check(!!(await until(async () => (await kinds()) === 'current next clock message')), 'switching layout changes the stage screen at once', await kinds());
    const words = await stage.locator('[data-stage-kind="current"]').evaluate((box) => `${box.style.height} ${getComputedStyle(box.firstElementChild).textAlign} ${box.firstElementChild.innerText.split('\n').length}`);
    check(words === '640px center 2', 'with more room for the words, centred, line breaks kept', words);
    const fitsBox = await stage.locator('[data-stage-kind="current"]').evaluate((box) => box.firstElementChild.offsetHeight <= box.offsetHeight + 1 && box.firstElementChild.scrollWidth <= box.offsetWidth + 1);
    check(fitsBox, 'words are shrunk to fit their box');

    await page.getByRole('button', { name: 'Edit stage layouts' }).click();
    const dialog = page.getByRole('dialog', { name: 'Stage layouts' });
    check((await dialog.locator('.side-row.active', { hasText: 'Lyrics, large' }).locator('.badge.live').count()) === 1, 'the editor opens on the layout in use');

    // Drag the clock up and to the left: the editor is drawn at one third size.
    const clock = stage.locator('[data-stage-kind="clock"]');
    const place = () => clock.evaluate((n) => `${n.style.left} ${n.style.top}`);
    check((await place()) === '1500px 970px', 'the clock starts bottom right', await place());
    const hit = dialog.locator('.stage-hit[data-stage-element="clock"]');
    const b = await hit.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 - 50, b.y + b.height / 2 - 30, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2 - 100, b.y + b.height / 2 - 60, { steps: 4 });
    await page.mouse.up();
    check(!!(await until(async () => (await place()) === '1200px 790px')), 'dragging an element moves it on the stage screen as you drag', await place());
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    check(!!(await until(async () => (await place()) === '1201px 800px')), 'arrow keys nudge it', await place());
    await dialog.getByLabel('Width').fill('500');
    check(!!(await until(async () => (await clock.evaluate((n) => n.style.width)) === '500px')), 'its size can be typed in');
    await dialog.locator('.stage-inspector .seg').getByRole('button', { name: 'Centre' }).click();
    check(!!(await until(async () => (await stage.locator('.stage-clock').evaluate((n) => getComputedStyle(n).textAlign)) === 'center')), 'and its alignment set');

    // Resize by a handle: pull the top edge of the words down.
    const cur = dialog.locator('.stage-hit[data-stage-element="current"]');
    await cur.click({ position: { x: 20, y: 20 } });
    const hb = await cur.locator('.handle.h-n').boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 40, { steps: 5 });
    await page.mouse.up();
    const curBox = () => stage.locator('[data-stage-kind="current"]').evaluate((n) => `${n.style.top} ${n.style.height}`);
    check(!!(await until(async () => (await curBox()) === '170px 520px')), 'handles resize an element', await curBox());

    // Add, edit and remove an element.
    await dialog.getByLabel('Add element').selectOption('label');
    await dialog.getByLabel('Words').fill('BAND');
    check(!!(await until(() => stage.locator('.stage-label', { hasText: 'BAND' }).count())), 'a text element can be added');
    await dialog.getByLabel('Add element').selectOption('input');
    check(!!(await until(() => stage.locator('[data-stage-kind="input"] .video-input[data-state="live"]').count(), 8000)), 'a camera can be put on the stage screen');
    await dialog.getByLabel('Add element').selectOption('output');
    check(!!(await until(async () => /Amazing grace/.test(await stage.locator('[data-stage-kind="output"] .output').innerText()))), 'and so can a copy of the main screen');
    await stage.waitForTimeout(300);
    await shot(page, 'stage-layout-editor');
    await shot(stage, 'stage-layout-custom');
    await page.keyboard.press('Delete');
    check(!!(await until(async () => (await stage.locator('[data-stage-kind="output"]').count()) === 0)), 'Delete removes the selected element');
    await page.keyboard.press('Control+z');
    check(!!(await until(() => stage.locator('[data-stage-kind="output"]').count())), 'and undo brings it back');
    await page.keyboard.press('Control+Shift+z');
    await until(async () => (await stage.locator('[data-stage-kind="output"]').count()) === 0);

    // A new layout, shown on the stage screen, then deleted while in use.
    await dialog.getByRole('button', { name: 'New layout' }).click();
    check((await kinds()) !== 'current clock', 'a new layout is not shown until asked');
    await dialog.getByRole('button', { name: 'Show on Stage' }).click();
    check(!!(await until(async () => (await kinds()) === 'current clock')), 'a new layout can be put on the stage screen from the editor', await kinds());
    await dialog.getByRole('button', { name: 'Delete layout' }).click();
    check(!!(await until(async () => /title/.test(await kinds()))), 'deleting the layout in use falls back to another', await kinds());
    await page.keyboard.press('Escape');
    check((await page.getByLabel('Stage layout', { exact: true }).locator('option').count()) === 3, 'three layouts remain');

    // The Speaker layout: main screen, clock, notes.
    await page.getByLabel('Stage layout', { exact: true }).selectOption({ label: 'Speaker' });
    check(!!(await until(async () => /Amazing grace/.test(await stage.locator('[data-stage-kind="output"] .output').innerText()))), 'the Speaker layout shows the main screen');
    await stage.waitForTimeout(300);
    await shot(stage, 'stage-speaker');
    await page.getByLabel('Stage layout', { exact: true }).selectOption({ label: 'Standard' });
    await page.keyboard.press('F1');
    await dockTab('Media');
  }

  step('Slide actions and timing');
  {
    await openItem('Amazing Grace');
    const kinds = () => stage.evaluate(() => [...document.querySelectorAll('[data-stage-kind]')].map((n) => n.dataset.stageKind).join(' '));
    const background = () => audience.locator('.output [data-layer="media"] .media-generated').last().evaluate((n) => n.style.background).catch(() => '');
    await cells().nth(1).click({ button: 'right' });
    await page.getByText('Actions and timing…').click();
    const d = page.getByRole('dialog', { name: 'Slide actions' });
    check(/I once was lost/.test(await d.locator('.slide-actions-for').innerText()), 'the slide menu opens its actions');
    await d.getByLabel('Add action').selectOption('media');
    await d.getByLabel('Media', { exact: true }).selectOption({ label: 'Steel Blue' });
    await d.getByLabel('Add action').selectOption('timer');
    await d.getByLabel('Timer', { exact: true }).selectOption({ label: 'Stopwatch' });
    await d.getByLabel('Add action').selectOption('stageLayout');
    await d.getByLabel('Stage layout', { exact: true }).selectOption({ label: 'Lyrics, large' });
    await d.getByLabel('Add action').selectOption('stageMessage');
    await d.getByLabel('Stage message').fill('Band in');
    await d.getByLabel('Add action').selectOption('clear');
    const layers = await d.getByLabel('Layer to clear').locator('option').allInnerTexts();
    check(!layers.includes('Slide') && layers.includes('Everything but the slide'), 'a slide cannot be told to clear itself', layers.join(', '));
    await d.locator('.action-row[data-action="clear"]').getByRole('button', { name: 'Remove action' }).click();
    await d.locator('.action-row[data-action="stageMessage"]').getByRole('button', { name: 'Move up' }).click();
    const order = await d.locator('.action-row').evaluateAll((rows) => rows.map((r) => r.dataset.action).join(' '));
    check(order === 'media timer stageMessage stageLayout', 'actions can be added, removed and reordered', order);
    await d.getByText('Go to the next slide by itself').click();
    await d.locator('.slide-advance input').fill('2');
    await page.waitForTimeout(200);
    await shot(page, 'slide-actions');
    await d.getByRole('button', { name: 'Done' }).click();
    const badges = await cells().nth(1).locator('.cell-badge').allInnerTexts();
    check(badges.join(' ') === '2s 4', 'the slide shows badges for its timing and its actions', badges.join(' '));

    await page.keyboard.press('F1');
    await cells().first().click();
    await page.waitForTimeout(300);
    check((await audience.locator('.media-generated').count()) === 0 && /title/.test(await kinds()), 'nothing happens until that slide goes live');
    await cells().nth(1).click();
    check(!!(await until(async () => /rgb\(30, 58, 95\)/.test(await background()))), 'going live sets off its background', await background());
    check(!!(await until(async () => /^current next clock message/.test(await kinds()))), 'and switches the stage layout', await kinds());
    check(!!(await until(() => stage.locator('.stage-message', { hasText: 'Band in' }).count())), 'and sends its stage message');
    await dockTab('Timers');
    check(!!(await until(() => page.getByRole('button', { name: 'Pause Stopwatch' }).count())), 'and starts its timer');
    check((await page.locator('.auto-row').count()) === 1, 'the operator sees the slide is timed');
    check(!!(await until(async () => (await liveIndex()) === '2', 5000)), 'after its 2 seconds it moves on by itself', await liveIndex());
    await page.waitForTimeout(2600);
    check((await liveIndex()) === '2' && (await page.locator('.auto-row').count()) === 0, 'and the next slide waits for the operator', await liveIndex());
    await page.getByRole('button', { name: 'Pause Stopwatch' }).click();

    // Media dragged from the bin onto a slide.
    await dockTab('Media');
    await page.locator('.media-cell', { hasText: 'Ember Glow' }).dragTo(cells().nth(3));
    check(!!(await until(async () => (await cells().nth(3).locator('[data-badge="actions"]').innerText()) === '1')), 'media dragged onto a slide becomes an action on it');
    await page.locator('.media-cell', { hasText: 'Golden Dawn' }).dragTo(cells().nth(3));
    await page.waitForTimeout(200);
    check((await cells().nth(3).locator('[data-badge="actions"]').innerText()) === '1', 'a second background replaces the first');
    await cells().nth(3).click();
    check(!!(await until(() => page.locator('.media-cell.live', { hasText: 'Golden Dawn' }).count())), 'and goes live with the slide');
    await shot(page, 'slide-badges');
  }

  step('Macros');
  {
    const background = () => audience.locator('.output [data-layer="media"] .media-generated').last().evaluate((n) => n.style.background).catch(() => '');
    const propText = () => audience.locator('.output [data-layer="props"]').innerText();
    await dockTab('Macros');
    check((await page.locator('.macro-btn[data-macro]').count()) === 4, 'the demo macros are in the dock');
    await page.locator('.macro-btn', { hasText: 'Sermon' }).click();
    check(!!(await until(async () => /rgb\(30, 58, 95\)/.test(await background()))), 'a macro changes the background', await background());
    check(!!(await until(() => stage.locator('[data-stage-kind="output"]').count())), 'and the stage layout');
    check((await liveIndex()) === '3', 'and leaves the live slide alone', await liveIndex());
    await dockTab('Timers');
    check(!!(await until(() => page.getByRole('button', { name: 'Pause Sermon' }).count())), 'and restarts its timer');
    await page.getByRole('button', { name: 'Pause Sermon' }).click();
    await dockTab('Macros');
    await page.waitForTimeout(300);
    await shot(page, 'macros-dock');
    await page.locator('.macro-btn', { hasText: 'Blackout' }).click();
    check(!!(await until(async () => (await page.locator('.slide-cell.live').count()) === 0 && (await audience.locator('.media-generated').count()) === 0)), 'Blackout clears every layer');

    await page.locator('.macro-btn.edit').click();
    const m = page.getByRole('dialog', { name: 'Macros' });
    await m.getByRole('button', { name: 'New macro' }).click();
    check((await m.locator('.side-row.active', { hasText: 'Macro 5' }).count()) === 1, 'a new macro can be made');
    await m.getByLabel('Add action').selectOption('stageMessage');
    await m.getByLabel('Stage message').fill('Wrap up');
    await m.getByLabel('Add action').selectOption('macro');
    const others = await m.getByLabel('Macro', { exact: true }).locator('option').allInnerTexts();
    check(others.length === 4 && !others.includes('Macro 5'), 'a macro can run other macros, but not itself', others.join(', '));
    await m.getByLabel('Macro', { exact: true }).selectOption({ label: 'Walk-in' });
    await m.getByRole('button', { name: 'Run' }).click();
    check(!!(await until(() => stage.locator('.stage-message', { hasText: 'Wrap up' }).count())), 'Run tries it out: its own action…');
    check(!!(await until(async () => (await propText()).trim().length > 0)), '…and the macro it calls', await propText());
    await m.locator('.swatch').nth(4).click();
    await page.waitForTimeout(200);
    await shot(page, 'macros-editor');
    await page.keyboard.press('Escape');
    check((await page.locator('.macro-btn[data-macro]').count()) === 5 && /Macro 5/.test(await page.locator('.macro-btn[data-macro]').last().innerText()), 'and it joins the dock');
    await page.keyboard.press('F1');
  }

  step('MIDI controllers');
  {
    const propText = () => audience.locator('.output [data-layer="props"]').innerText();
    const midi = (...bytes) => page.evaluate((b) => window.__midi(b), bytes);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Control…' }).click();
    const c = page.getByRole('dialog', { name: 'Control' });
    check((await c.getByRole('button', { name: 'Assign a button' }).count()) === 0, 'MIDI is off until it is switched on');
    await c.getByText('Listen to MIDI controllers').click();
    check(!!(await until(() => c.getByText('Listening to Test Pedal').count())), 'switching it on finds the controller');
    await c.getByRole('button', { name: 'Assign a button' }).click();
    await midi(0x80, 60, 0); // a note-off is not a press
    await page.waitForTimeout(150);
    check((await c.locator('.midi-wait').count()) === 1, 'it waits for a press');
    await midi(0x90, 60, 100);
    check(!!(await until(() => c.locator('.midi-table tbody tr', { hasText: 'Note C4 (60)' }).count())), 'the pad that was pressed is added');
    await c.getByLabel(/^Command for Note C4/).selectOption({ label: 'Macro: Macro 5' });
    await c.getByRole('button', { name: 'Assign a button' }).click();
    await midi(0xb0, 64, 127);
    check(!!(await until(() => c.locator('.midi-table tbody tr', { hasText: 'Control 64' }).count())), 'and so is a pedal');
    await midi(0xb0, 64, 0);
    await c.getByRole('button', { name: 'Assign a button' }).click();
    await midi(0x90, 60, 100);
    check(!!(await until(() => c.getByText('is already in the list').count())) && (await c.locator('.midi-table tbody tr').count()) === 2, 'the same pad is not added twice');
    check((await propText()).trim() === '', 'presses made while assigning do not run anything');
    await page.waitForTimeout(200);
    await shot(page, 'control-midi');
    await page.keyboard.press('Escape');

    await openItem('It Is Well With My Soul');
    await cells().first().click();
    await midi(0xb0, 64, 127);
    check(!!(await until(async () => (await liveIndex()) === '1')), 'the pedal moves to the next slide');
    await midi(0xb0, 64, 127);
    await page.waitForTimeout(250);
    check((await liveIndex()) === '1', 'holding it down does not run on');
    await midi(0xb0, 64, 0);
    await midi(0xb0, 64, 127);
    check(!!(await until(async () => (await liveIndex()) === '2')), 'the next press does');
    await midi(0xb0, 64, 0);
    await midi(0x91, 60, 100);
    await page.waitForTimeout(250);
    check((await propText()).trim() === '', 'a pad on another channel does nothing');
    await midi(0x90, 60, 100);
    check(!!(await until(async () => (await propText()).trim().length > 0)), 'the pad runs its macro');

    // Deleting the macro leaves the pad pointing at nothing, and says so.
    await dockTab('Macros');
    await page.locator('.macro-btn.edit').click();
    const m = page.getByRole('dialog', { name: 'Macros' });
    await m.locator('.side-row', { hasText: 'Macro 5' }).click();
    await m.getByRole('button', { name: 'Delete macro' }).click();
    await m.getByRole('button', { name: 'Control', exact: true }).click();
    check(!!(await until(() => c.locator('select.missing').count())), 'a pad whose macro was deleted is flagged');
    await page.keyboard.press('F1');
    await until(async () => (await propText()).trim() === '');
    await midi(0x90, 60, 100);
    await page.waitForTimeout(400);
    check((await propText()).trim() === '', 'and does nothing', await propText());
    await c.getByText('Listen to MIDI controllers').click();
    await page.keyboard.press('Escape');
    await midi(0xb0, 64, 127);
    await page.waitForTimeout(250);
    check((await page.locator('.slide-cell.live').count()) === 0, 'switched off, the controller is ignored');
    await page.getByLabel('Stage layout', { exact: true }).selectOption({ label: 'Standard' });
    await dockTab('Media');
  }

  step('Audio playlists');
  {
    let tones = null;
    try {
      tones = [['opener', 330], ['middle', 440], ['closer', 550]].map(([name, hz]) => {
        const file = path.join(OUT, `${name}.wav`);
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=4`, file]);
        return { name: `${name}.wav`, mimeType: 'audio/wav', buffer: fs.readFileSync(file) };
      });
    } catch {
      console.log('  (ffmpeg not available — skipping the audio playlist checks)');
    }
    if (tones) {
      /** Every sounding voice: the track, and any on their way out. */
      const voices = () => page.evaluate(() => [...document.querySelectorAll('.audio-engine audio')]
        .filter((a) => a.dataset.slot !== 'media')
        .map((a) => ({ slot: a.dataset.slot, t: a.currentTime, volume: a.volume, paused: a.paused })));
      const current = async () => (await voices()).find((v) => v.slot === 'audio') ?? null;
      const tails = async () => (await voices()).filter((v) => v.slot === 'audio-tail');
      const bar = page.locator('.media-transport.audio');
      const position = () => bar.locator('.transport-playlist').innerText().then((t) => t.replace(/\s+/g, ' '));

      await dockTab('Audio');
      await page.getByRole('button', { name: 'New audio playlist' }).click();
      check((await page.locator('.audio-lists .side-row.active', { hasText: 'Playlist 1' }).count()) === 1, 'a playlist can be made in the Audio tab');
      await page.getByLabel('Audio files to import').setInputFiles(tones);
      check(!!(await until(() => page.locator('.audio-main .audio-row').count().then((n) => n === 3), 8000)), 'tracks imported with a playlist open go into it');
      check(/3 tracks · 0:12/.test(await page.locator('.playlist-head').innerText()), 'it shows how long it runs', await page.locator('.playlist-head').innerText());
      await page.getByLabel('Crossfade').selectOption('1');
      await page.getByRole('button', { name: 'Move closer up' }).click();
      await page.getByRole('button', { name: 'Move closer down' }).click();
      const names = await page.locator('.audio-main .audio-row').evaluateAll((rows) => rows.map((r) => r.querySelector('.ellipsis').textContent).join(' '));
      check(names === 'opener middle closer', 'tracks can be reordered', names);

      await page.getByRole('button', { name: 'Play Playlist 1', exact: true }).click();
      check(!!(await until(async () => { const a = await current(); return a && !a.paused && a.t > 0.2 && a.volume === 1; }, 8000)), 'the playlist starts with its first track, at full level');
      check(/Playlist 1 1 of 3/.test(await position()) && /opener/.test(await bar.innerText()), 'the transport shows where the playlist is', await position());
      check((await page.locator('.audio-main .audio-row.running', { hasText: 'opener' }).count()) === 1 && (await page.locator('.audio-lists .badge.live').count()) === 1, 'and the tab marks what is playing');

      // The hand-over: one second before the first track ends, the second starts under it.
      const cross = await until(async () => {
        const [out] = await tails();
        const inn = await current();
        return out && inn && !out.paused && !inn.paused && out.volume < 0.97 && out.volume > 0.05 && inn.volume > 0.05 && inn.volume < 1 && { out, inn };
      }, 6000);
      check(!!cross, 'at the end of a track the next one starts under it and the two cross over', JSON.stringify(await voices()));
      check(!!cross && cross.out.t > 2.9 && cross.inn.t < 1.1, 'at the right moment: the last second of one, the first of the next', JSON.stringify(cross));
      check(!!(await until(async () => /2 of 3/.test(await position()))) && /middle/.test(await bar.innerText()), 'the playlist has moved to its second track', await position());
      check(!!(await until(async () => (await tails()).length === 0 && (await current())?.volume === 1, 3000)), 'and the first track is gone once it has faded', JSON.stringify(await voices()));

      await bar.getByRole('button', { name: 'Next track' }).click();
      check(!!(await until(async () => /3 of 3/.test(await position()))) && (await tails()).length === 1, 'Next skips on, fading rather than cutting', JSON.stringify(await voices()));
      await bar.getByRole('button', { name: 'Previous track' }).click();
      check(!!(await until(async () => /2 of 3/.test(await position()))), 'Previous goes back a track', await position());
      await bar.getByRole('button', { name: 'Next track' }).click();
      await until(async () => /3 of 3/.test(await position()));

      // Repeating is on by default: after the last track comes the first again.
      check(!!(await until(async () => /1 of 3/.test(await position()), 7000)), 'a repeating playlist starts over after its last track', await position());
      await page.getByRole('button', { name: 'Repeat playlist' }).click();
      await page.getByRole('button', { name: 'Play Playlist 1 from closer' }).click();
      check(!!(await until(async () => /3 of 3/.test(await position()))), 'a playlist can be started from any track');
      check(!!(await until(async () => (await current()) === null && (await page.locator('.media-transport.audio').count()) === 0, 7000)), 'one that does not repeat stops after its last track');

      // Stopping fades out; so does starting something else by hand.
      await page.getByRole('button', { name: 'Play Playlist 1', exact: true }).click();
      await until(async () => { const a = await current(); return a && a.t > 0.3; }, 8000);
      await page.keyboard.press('F6');
      const fading = await until(async () => { const [out] = await tails(); return (await current()) === null && out && out.volume < 0.95 && out.volume > 0 && out; });
      check(!!fading, 'stopping the music fades it out instead of cutting it', JSON.stringify(await voices()));
      check(!!(await until(async () => (await voices()).length === 0, 4000)), 'and then it is silent');
      await shot(page, 'audio-playlist');

      // A track dragged from the library onto a playlist joins it.
      await page.locator('.audio-lists .side-row', { hasText: 'All tracks' }).click();
      check((await page.locator('.audio-main .audio-row').count()) === 4, 'the library lists every track');
      await page.locator('.audio-row', { hasText: 'walk-in' }).dragTo(page.locator('.audio-lists .side-row', { hasText: 'Playlist 1' }));
      check(!!(await until(async () => /4/.test(await page.locator('.audio-lists .side-row', { hasText: 'Playlist 1' }).innerText()))), 'a track dragged onto a playlist is added to it');

      // A macro (or a slide) can start a playlist.
      await dockTab('Macros');
      await page.locator('.macro-btn.edit').click();
      const m = page.getByRole('dialog', { name: 'Macros' });
      await m.locator('.side-row', { hasText: 'Walk-in' }).click();
      await m.getByLabel('Add action').selectOption('audioPlaylist');
      check((await m.getByLabel('Audio playlist').inputValue()) !== '', 'a macro can be given an audio playlist');
      await page.keyboard.press('Escape');
      await page.locator('.macro-btn', { hasText: 'Walk-in' }).click();
      check(!!(await until(async () => /Playlist 1/.test(await position()), 5000)), 'and running it starts the music');
      await page.keyboard.press('F1');
      await until(async () => (await voices()).length === 0, 4000);
    }
  }

  step('In and out points');
  {
    const trimmable = (await page.locator('.media-transport').count()) === 0;
    await dockTab('Audio');
    await page.locator('.audio-lists .side-row', { hasText: 'All tracks' }).click();
    const row = page.locator('.audio-row', { hasText: 'walk-in' });
    if (trimmable && (await row.count())) {
      const voice = () => page.evaluate(() => {
        const a = document.querySelector('.audio-engine audio[data-slot="audio"]');
        return a ? { t: a.currentTime, paused: a.paused } : null;
      });
      await row.getByRole('button', { name: 'Trim walk-in' }).click();
      const d = page.getByRole('dialog', { name: /^Trim/ });
      await d.getByLabel('Start').fill('1');
      await d.getByLabel('Start').press('Enter');
      await d.getByLabel('End').fill('0:02.5');
      await d.getByLabel('End').press('Enter');
      check(!!(await until(async () => (await d.getByLabel('Length of the clip').innerText()) === '0:01.5')), 'start and end can be typed in', await d.getByLabel('Length of the clip').innerText());
      await d.getByLabel('End').fill('0.5');
      await d.getByLabel('End').press('Enter');
      check(!!(await until(async () => (await d.getByLabel('End').inputValue()) === '0:01.2')), 'the end is kept after the start', await d.getByLabel('End').inputValue());
      await d.getByLabel('End').fill('2.5');
      await d.getByLabel('End').press('Enter');
      // The preview plays the clip and stops on its end.
      await d.getByLabel('Position in the file').fill('1');
      await d.getByRole('button', { name: 'Play preview' }).click();
      check(!!(await until(async () => (await d.getByLabel('Preview position').innerText()).startsWith('0:02.5') && (await d.getByRole('button', { name: 'Play preview' }).count()) === 1, 5000)), 'the preview stops at the end point', await d.getByLabel('Preview position').innerText());
      await page.waitForTimeout(200);
      await shot(page, 'trim-audio');
      await d.getByRole('button', { name: 'Done' }).click();
      check(/0:01/.test(await row.innerText()) && (await row.locator('.icon-btn.on[aria-label="Trim walk-in"]').count()) === 1, 'the track shows its trimmed length', await row.innerText());

      // It was set to loop earlier: the loop now runs between the two points.
      await row.getByRole('button', { name: 'Play walk-in', exact: true }).click();
      // Playing, and past the moment the file loads (an element reports 0 until then).
      await until(async () => { const a = await voice(); return a && !a.paused && a.t > 0.5; }, 8000);
      const seen = [];
      for (let i = 0; i < 16; i++) {
        const a = await voice();
        if (a) seen.push(a.t);
        await page.waitForTimeout(170);
      }
      const inside = seen.every((t) => t > 0.9 && t < 2.8);
      const wrapped = seen.some((t, i) => i > 0 && t < seen[i - 1] - 0.5);
      check(seen.length > 10 && inside, 'a trimmed track plays only its part of the file', seen.map((t) => t.toFixed(2)).join(' '));
      check(wrapped, 'and loops back to its start point, not to the start of the file', seen.map((t) => t.toFixed(2)).join(' '));
      check(/\/ 0:01/.test(await page.locator('.media-transport.audio .transport-time').innerText()), 'the transport counts within the clip');
      await page.keyboard.press('F6');

      // A video, trimmed: the outputs start on its in point and it ends on its out point.
      await dockTab('Media');
      const cell = page.locator('.media-cell', { hasText: 'bumper' });
      await cell.click({ button: 'right' });
      await page.locator('.menu-item', { hasText: 'Trim' }).click();
      const v = page.getByRole('dialog', { name: /^Trim/ });
      await v.getByLabel('Start').fill('1.5');
      await v.getByLabel('Start').press('Enter');
      check(!!(await until(async () => v.locator('video.trim-preview').evaluate((el) => Math.abs(el.currentTime - 1.5) < 0.1))), 'the preview jumps to the new start frame');
      await v.getByLabel('Position in the file').fill('3');
      await v.getByRole('button', { name: 'End here' }).click();
      check(!!(await until(async () => (await v.getByLabel('Length of the clip').innerText()) === '0:01.5')), 'the end can be set from where the preview is', await v.getByLabel('Length of the clip').innerText());
      await page.waitForTimeout(300);
      await shot(page, 'trim-video');
      await v.getByRole('button', { name: 'Done' }).click();
      check(/0:01 ✂/.test(await cell.innerText()), 'the bin marks a trimmed video', await cell.innerText());
      await cell.click();
      const started = Date.now();
      const first = await until(() => audience.evaluate(() => {
        const el = document.querySelector('video.media-fill');
        return el && !el.paused && el.currentTime > 0 ? el.currentTime : null;
      }), 8000);
      check(first >= 1.4 && first < 3.05, 'on the output a trimmed video starts at its in point', String(first));
      check(/-0:0[0-2]/.test(await until(() => stage.locator('.stage-timer.video').innerText().catch(() => ''))), 'the stage counts down to the out point');
      check(!!(await until(async () => (await audience.locator('video.media-fill').count()) === 0, 6000)), 'and it ends there');
      const ran = (Date.now() - started) / 1000;
      check(ran < 3.4, 'after its trimmed length, not the length of the file', `${ran.toFixed(1)} s`);

      await cell.click({ button: 'right' });
      await page.locator('.menu-item', { hasText: 'Trim' }).click();
      await v.getByRole('button', { name: 'Whole file' }).click();
      await v.getByRole('button', { name: 'Done' }).click();
      check(/0:04/.test(await cell.innerText()) && !/✂/.test(await cell.innerText()), 'Whole file removes the points', await cell.innerText());
      await page.keyboard.press('F1');
    } else {
      console.log('  (no imported audio and video — skipping the trimming checks)');
    }
    await dockTab('Media');
  }

  step('Different media on different screens');
  {
    await page.keyboard.press('F1');
    await openItem('Amazing Grace');
    await dockTab('Media');
    const [sides] = await Promise.all([ctx.waitForEvent('page'), page.locator('.output-btn', { hasText: 'Sides' }).click()]);
    watch(sides, 'sides');
    await sides.setViewportSize({ width: 1280, height: 720 });
    // Each demo background has a colour of its own to know it by.
    const MARKS = { ocean: 'rgb(6, 182, 212)', evergreen: 'rgb(16, 185, 129)', violet: 'rgb(168, 85, 247)', ember: 'rgb(249, 115, 22)', midnight: 'rgb(59, 130, 246)', steel: 'rgb(30, 58, 95)', dawn: 'rgb(251, 191, 36)' };
    const showing = async (p, root = '.output') => {
      const css = await p.evaluate((r) => {
        const els = document.querySelectorAll(`${r} [data-layer="media"] > .layer-item:not([data-transit="leave"]) .media-generated`);
        return els.length ? els[els.length - 1].style.background : '';
      }, root);
      return Object.keys(MARKS).find((k) => css.includes(MARKS[k])) ?? (css ? 'other' : null);
    };
    const shows = (p, what, root) => until(async () => (await showing(p, root)) === what, 5000);
    const bin = (name) => page.locator('.dock .media-cell', { hasText: name });
    const target = page.getByRole('radiogroup', { name: 'Send media to' });

    check((await target.getByRole('radio').count()) === 4 && (await target.getByRole('radio', { name: 'Every screen' }).getAttribute('aria-checked')) === 'true', 'the media bin can send to every screen or to one', await target.innerText());
    await bin('Deep Ocean').click();
    check(!!(await shows(audience, 'ocean')) && !!(await shows(sides, 'ocean')), 'sent to every screen, a background reaches them all');

    await target.getByRole('radio', { name: 'Sides' }).click();
    await bin('Evergreen').click();
    check(!!(await shows(sides, 'evergreen')), 'sent to one screen, that screen changes');
    check((await showing(audience)) === 'ocean', 'and the others keep what they had', String(await showing(audience)));
    check(/Sides/.test(await bin('Evergreen').locator('.media-where').innerText()) && /Every screen/.test(await bin('Deep Ocean').locator('.media-where').innerText()), 'the bin says what is playing where');
    check((await target.locator('.own-dot').count()) === 1, 'and marks the screen that has its own media');

    await page.getByRole('tab', { name: 'All', exact: true }).click();
    const previews = page.locator('.preview-grid .screen-preview');
    check((await previews.count()) === 3, 'the preview can show every audience screen side by side');
    check((await showing(page, '.screen-preview[data-screen="sides"]')) === 'evergreen' && (await showing(page, '.screen-preview[data-screen="main"]')) === 'ocean', 'each preview shows what its screen shows');
    check(/Evergreen/.test(await page.locator('.screen-preview[data-screen="sides"] .own-media').innerText()), 'a screen with its own media says so');
    await page.waitForTimeout(400);
    await shot(page, 'operator-screens-different-media');

    await target.getByRole('radio', { name: 'Every screen' }).click();
    await bin('Ember Glow').click();
    check(!!(await shows(audience, 'ember')) && (await showing(sides)) === 'evergreen', 'changing every screen leaves a screen with its own media alone', `${await showing(audience)} / ${await showing(sides)}`);
    await page.locator('.screen-preview[data-screen="sides"]').getByRole('button', { name: "Clear Sides's own media" }).click();
    check(!!(await shows(sides, 'ember')), 'taking its own media off, a screen shows what every screen shows');

    await bin('Violet Haze').dragTo(page.locator('.screen-preview[data-screen="main"]'));
    check(!!(await shows(audience, 'violet')) && (await showing(sides)) === 'ember', 'media dragged onto a preview goes to that screen', `${await showing(audience)} / ${await showing(sides)}`);
    await bin('Violet Haze').click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Send to Sides only' }).click();
    check(!!(await shows(sides, 'violet')), 'or sent there from its menu');
    await page.keyboard.press('F3');
    check(!!(await until(async () => (await showing(audience)) === null && (await showing(sides)) === null)), 'F3 clears the media on every screen');

    // Scenes: one button for every screen.
    await dockTab('Scenes');
    const grid = page.getByRole('grid', { name: 'Scenes' });
    check((await grid.locator('.scene-head').count()) === 3 && (await grid.getByRole('row').count()) === 4, 'the scenes grid has a row per screen and a column per scene');
    await grid.getByRole('button', { name: 'Take Walk-in live' }).click();
    check(!!(await shows(audience, 'ocean')) && !!(await shows(sides, 'violet')), 'a scene gives each screen its own picture at once', `${await showing(audience)} / ${await showing(sides)}`);
    check((await grid.locator('.scene-head.live', { hasText: 'Walk-in' }).count()) === 1, 'and is marked live');
    await page.waitForTimeout(900);
    await shot(page, 'operator-scenes');
    await shot(sides, 'sides-own-media');
    await grid.getByRole('button', { name: 'Take Worship live' }).click();
    check(!!(await shows(audience, 'midnight')) && !!(await shows(sides, 'ember')), 'the next scene changes them all', `${await showing(audience)} / ${await showing(sides)}`);
    await grid.getByRole('button', { name: 'Steel Blue: send to Every screen' }).click();
    check(!!(await shows(audience, 'steel')) && (await showing(sides)) === 'ember', 'one cell can be sent to its screen by itself');

    await grid.getByRole('button', { name: 'Save what is live' }).click();
    check(!!(await until(() => grid.locator('.scene-head.live', { hasText: 'Scene 4' }).count())), 'what the screens are showing can be saved as a scene');
    await grid.getByRole('button', { name: 'Choose media for Main in Scene 4' }).click();
    const picker = page.getByRole('dialog');
    await picker.locator('.media-cell', { hasText: 'Golden Dawn' }).click();
    check((await grid.getByRole('button', { name: 'Golden Dawn: send to Main' }).count()) === 1, 'a scene can be edited cell by cell');
    await grid.getByRole('button', { name: 'Take Scene 4 live' }).click();
    check(!!(await shows(audience, 'dawn')) && (await showing(sides)) === 'ember', 'and the edited scene plays as edited', `${await showing(audience)} / ${await showing(sides)}`);
    check(!!(await shows(stream2, null)), 'a screen whose look keeps media off still shows none');

    // A scene as a macro action.
    await dockTab('Macros');
    await page.locator('.macro-btn.edit').click();
    const m = page.getByRole('dialog');
    await m.getByRole('button', { name: 'New macro' }).click();
    await m.getByLabel('Add action').selectOption('scene');
    await m.getByLabel('Scene', { exact: true }).selectOption({ label: 'Walk-in' });
    await m.getByLabel('Add action').selectOption('media');
    await m.getByLabel('Media', { exact: true }).selectOption({ label: 'Evergreen' });
    await m.getByLabel('Which screen').selectOption({ label: 'on Main only' });
    await m.getByRole('button', { name: 'Run' }).click();
    check(!!(await shows(audience, 'evergreen')) && !!(await shows(sides, 'violet')), 'macros can take a scene and send media to one screen', `${await showing(audience)} / ${await showing(sides)}`);
    await m.getByRole('button', { name: 'Delete macro' }).click();
    await page.keyboard.press('Escape');

    // Two videos at once, each with its own transport and its own end.
    await dockTab('Media');
    await page.keyboard.press('F1');
    if ((await bin('clip').count()) && (await bin('bumper').count())) {
      await cells().first().click();
      await target.getByRole('radio', { name: 'Main' }).click();
      await bin('clip').click();
      await bin('bumper').click({ button: 'right' });
      await page.locator('.menu-item', { hasText: 'Foreground' }).click();
      await target.getByRole('radio', { name: 'Sides' }).click();
      await bin('bumper').click();
      const vid = (p) => p.evaluate(() => {
        const v = document.querySelector('.output [data-layer="media"] video.media-fill');
        return v ? { paused: v.paused, t: v.currentTime, long: v.duration > 2 } : null;
      });
      check(!!(await until(async () => (await vid(audience))?.long === false && (await vid(sides))?.long === true, 8000)), 'two screens play two different videos');
      const bars = page.locator('.media-transport.media');
      check(!!(await until(async () => (await bars.count()) === 2)) && (await page.getByLabel('Main video transport').count()) === 1 && (await page.getByLabel('Sides video transport').count()) === 1, 'each has its own transport, named for its screen');
      const sidesText = () => sides.locator('.output [data-layer="slide"]').innerText();
      check(!!(await until(async () => (await sidesText()).trim() === '')) && /Amazing grace/.test(await audText()), 'a foreground video on one screen covers the slide there and nowhere else', `${JSON.stringify(await sidesText())} / ${JSON.stringify(await audText())}`);
      await page.getByRole('button', { name: 'Pause sides video' }).click();
      check(!!(await until(async () => (await vid(sides))?.paused === true)) && (await vid(audience))?.paused === false, 'pausing one leaves the other playing');
      const sound = await page.evaluate(() => [...document.querySelectorAll('.audio-engine audio[data-slot="screen-media"]')].map((a) => `${a.dataset.screen}:${a.muted ? 'silent' : 'sound'}`).sort().join(' '));
      check(sound === 'main:silent sides:sound', 'sound follows each video\'s own setting, from the operator\'s computer', sound);
      await page.getByRole('button', { name: 'Play sides video' }).click();
      check(!!(await until(async () => (await sides.locator('video.media-fill').count()) === 0 && /Amazing grace/.test(await sides.locator('.output [data-layer="slide"]').innerText()), 9000)), 'when it ends, that screen goes back to what the others show');
      check((await vid(audience))?.paused === false && (await bars.count()) === 1, 'and the other video carries on');
    } else {
      console.log('  (no imported videos — skipping the two-video checks)');
    }
    await page.keyboard.press('F1');
    await target.getByRole('radio', { name: 'Every screen' }).click();
    await page.getByRole('tab', { name: 'Main', exact: true }).click();
    await page.locator('.output-btn', { hasText: 'Sides' }).click();
  }

  step('Transitions');
  {
    await page.keyboard.press('F1');
    await openItem('Amazing Grace');
    const d = page.getByRole('dialog');
    const items = (p, layer) => p.evaluate((l) => [...document.querySelectorAll(`.output [data-layer="${l}"] > .layer-item`)].map((el) => ({
      transit: el.dataset.transit, type: el.dataset.transition, mask: getComputedStyle(el).maskImage, anims: el.getAnimations().length,
    })), layer);
    const settled = (layer, n = 1) => until(async () => {
      const it = await items(audience, layer);
      return it.length === n && it.every((i) => i.transit === 'rest' && i.anims === 0) ? it : null;
    }, 6000);
    // The transitions only: animated backdrops run for ever and cannot be finished.
    const finish = () => audience.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.classList.contains('layer-item')).forEach((a) => a.finish()));
    /** Waits for something to start arriving on a layer, then skips to the end of its transition. */
    const arrive = async (layer) => {
      await until(async () => (await items(audience, layer)).some((i) => i.transit === 'enter'));
      await finish();
      return settled(layer);
    };
    const choose = async (type, ms) => {
      await d.locator(`.transition-tile[data-type="${type}"]`).click();
      if (type !== 'cut') await d.getByLabel('Transition time').fill(String(ms));
    };

    await page.getByRole('button', { name: 'Slide transition' }).click();
    check((await d.locator('.transition-tile').count()) === 15, 'there are fifteen transitions to choose from');
    await choose('push', 3000);
    await d.getByRole('radio', { name: 'Up' }).click();
    check(/Push up · 3 s/.test(await d.getByLabel('Chosen transition').innerText()), 'a transition has a time and a direction', await d.getByLabel('Chosen transition').innerText());
    check(!!(await until(() => d.locator('.transition-preview [data-transition="push"][data-transit="enter"]').count(), 6000)), 'the chooser plays what was chosen');
    await page.waitForTimeout(600);
    await shot(page, 'transition-chooser');
    await d.getByRole('button', { name: 'Done' }).click();
    check(/Push up/.test(await page.getByRole('button', { name: 'Slide transition' }).innerText()), 'the operator sees the transition in use');

    await cells().nth(0).click();
    await arrive('slide');
    await cells().nth(1).click();
    const mid = await until(async () => {
      const it = await items(audience, 'slide');
      return it.length === 2 && it[0].transit === 'leave' && it[1].transit === 'enter' ? it : null;
    });
    check(!!mid && mid.every((i) => i.type === 'push' && i.anims === 1), 'on the output the old slide leaves as the new one arrives', JSON.stringify(mid));
    const moves = await audience.evaluate(() => [...document.querySelectorAll('.output [data-layer="slide"] > .layer-item')].map((el) => el.getAnimations()[0]?.effect.getKeyframes().map((k) => k.transform).join(' → ')));
    check(/-100%\)$/.test(moves[0] ?? '') && /^translate\(0%, 100%\)/.test(moves[1] ?? ''), 'both travel the way the transition points', JSON.stringify(moves));
    await finish();
    check(!!(await settled('slide')), 'and nothing of the transition is left on the slide afterwards', JSON.stringify(await items(audience, 'slide')));

    // A wipe across full-frame media, stopped half way to see where its edge is.
    await page.keyboard.press('F2');
    await finish();
    await page.getByRole('button', { name: 'Media transition' }).click();
    await choose('wipe', 3000);
    await d.getByRole('button', { name: 'Done' }).click();
    await dockTab('Media');
    const bin = (name) => page.locator('.dock .media-cell', { hasText: name });
    await bin('Ember Glow').click();
    await arrive('media');
    const before = [await pixel(audience, 200, 200), await pixel(audience, 1100, 200)];
    await bin('Solid Black').click();
    const wipe = await until(async () => {
      const it = await items(audience, 'media');
      return it.length === 2 && it[1].transit === 'enter' ? it : null;
    });
    check(!!wipe && wipe[1].type === 'wipe' && /linear-gradient/.test(wipe[1].mask) && wipe[1].anims === 1, 'a wipe masks the picture that arrives', JSON.stringify(wipe));
    check(!!wipe && wipe[0].anims === 0 && wipe[0].mask === 'none', 'full-frame media underneath is covered, not faded', JSON.stringify(wipe));
    await audience.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.classList.contains('layer-item')).forEach((a) => {
      a.pause();
      a.currentTime = 1500;
    }));
    const half = [await pixel(audience, 200, 200), await pixel(audience, 1100, 200)];
    check(!isBlack(before[0]) && isBlack(half[0]) && !isBlack(half[1]), 'half way through, the new picture has reached half way across', JSON.stringify({ before, half }));
    await finish();
    check(!!(await settled('media')), 'and the mask is gone when it is over');

    // A slide, a presentation and a media item can each have their own.
    await cells().nth(2).click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Transition…' }).click();
    check(/Follows the show: Push up/.test(await d.innerText()), 'a slide follows the show until it is given its own');
    await d.getByLabel('Give it its own transition').check();
    await choose('iris', 2000);
    await d.getByRole('button', { name: 'Done' }).click();
    check((await cells().nth(2).locator('[data-badge="transition"]').count()) === 1, 'a slide with its own transition is marked');
    await cells().nth(2).click();
    const iris = await until(async () => (await items(audience, 'slide')).find((i) => i.transit === 'enter' && i.type === 'iris' && /radial-gradient/.test(i.mask)));
    check(!!iris, 'and it arrives that way', JSON.stringify(await items(audience, 'slide')));
    await finish();
    await page.getByRole('button', { name: 'Presentation transition' }).click();
    await d.getByLabel('Give it its own transition').check();
    await choose('cut');
    await d.getByRole('button', { name: 'Done' }).click();
    await cells().nth(3).click();
    const cut = await until(async () => {
      const it = await items(audience, 'slide');
      return it.length === 1 && it[0].type === 'cut' && it[0].transit === 'rest' ? it : null;
    });
    check(!!cut, 'a presentation can have its own: here a cut, though the show pushes', JSON.stringify(await items(audience, 'slide')));
    await cells().nth(2).click();
    check(!!(await until(async () => (await items(audience, 'slide')).find((i) => i.transit === 'enter' && i.type === 'iris'))), 'the slide\'s own still wins over its presentation\'s');
    await finish();
    await bin('Deep Ocean').click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Transition…' }).click();
    await d.getByLabel('Give it its own transition').check();
    await choose('blur', 2000);
    await d.getByRole('button', { name: 'Done' }).click();
    await bin('Deep Ocean').click();
    check(!!(await until(async () => (await items(audience, 'media')).find((i) => i.transit === 'enter' && i.type === 'blur'))), 'a media item can have its own too');
    await finish();

    // Back to how the show began.
    await bin('Deep Ocean').click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Transition…' }).click();
    await d.getByLabel('Give it its own transition').uncheck();
    await d.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Presentation transition' }).click();
    await d.getByLabel('Give it its own transition').uncheck();
    await d.getByRole('button', { name: 'Done' }).click();
    await cells().nth(2).click({ button: 'right' });
    await page.locator('.menu-item', { hasText: 'Transition…' }).click();
    await d.getByLabel('Give it its own transition').uncheck();
    await d.getByRole('button', { name: 'Done' }).click();
    check((await cells().nth(2).locator('[data-badge="transition"]').count()) === 0, 'taking it off again, the slide follows the show');
    await page.getByRole('button', { name: 'Slide transition' }).click();
    await choose('dissolve', 350);
    await d.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Media transition' }).click();
    await choose('dissolve', 900);
    await d.getByRole('button', { name: 'Done' }).click();
    check(/Dissolve · 0.35 s/.test(await page.getByRole('button', { name: 'Slide transition' }).innerText()) && /Dissolve · 0.9 s/.test(await page.getByRole('button', { name: 'Media transition' }).innerText()), 'the show\'s own transitions are set from the preview panel');
    await page.keyboard.press('F1');
  }

  step('Import from other programs');
  {
    // The ProPresenter 7 document used by the unit tests (encoded from the published schema).
    const fixtures = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'import', '__tests__', 'fixtures.ts'), 'utf8');
    const pro7 = Buffer.from(/PRO7_PRESENTATION = \[([\s\S]*?)\]/.exec(fixtures)[1].replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
    const openLyrics = `<?xml version="1.0"?><song xmlns="http://openlyrics.info/namespace/2009/song"><properties><titles><title>Be Thou My Vision</title></titles><verseOrder>v1 c v1</verseOrder></properties><lyrics><verse name="v1"><lines>Be Thou my vision<br/>O Lord of my heart</lines></verse><verse name="c"><lines>High King of heaven</lines></verse></lyrics></song>`;
    const chordPro = '{title: Doxology}\n{comment: Verse 1}\n[G]Praise God from [D]whom all blessings flow\nPraise Him all creatures here below\n';
    await page.getByRole('button', { name: 'Import…', exact: true }).click();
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
