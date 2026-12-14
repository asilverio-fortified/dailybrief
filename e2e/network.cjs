// End-to-end test for network outputs and the phone remote.
//
// Starts the network server against the production build, drives the operator
// screen from one browser context and connects "other devices" (outputs and a
// remote) from a second, isolated context that shares nothing but the network.
//
//   npm run e2e:network
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { startNetworkServer } = require('../server/network.cjs');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};
const step = (name) => console.log(`\n${name}`);

async function until(fn, timeout = 5000) {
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

/** A bare HTTP request, so headers like Host can be set freely. */
function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// 2×2 red PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==',
  'base64',
);

(async () => {
  const dist = path.join(__dirname, '..', 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Build first: npm run build');
  const server = await startNetworkServer({ dist, port: 0, host: '127.0.0.1', standalone: true });
  const base = `http://127.0.0.1:${server.port}`;

  // A made-up camera stands in for a real one. Only the operator's computer may use it.
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const operatorCtx = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2, permissions: ['camera'] });
  const deviceCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const errors = [];
  const watch = (p, name) => {
    p.on('console', (m) => m.type() === 'error' && errors.push(`[${name}] ${m.text()}`));
    p.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  };

  const page = await operatorCtx.newPage();
  watch(page, 'operator');
  const liveIndex = () => page.locator('.slide-cell.live').getAttribute('data-slide-index');
  const cells = () => page.locator('.slide-grid .slide-cell:not(.add-cell)');

  step('Operator on the serving machine');
  await page.goto(`${base}/`);
  await page.waitForSelector('.slide-grid .slide-cell');
  await page.locator('.sidebar .side-row', { hasText: 'Amazing Grace' }).first().click();
  await page.locator('.media-cell', { hasText: 'Midnight Aurora' }).click();
  await cells().first().click();
  check((await liveIndex()) === '0', 'operator screen loads from the server and goes live');

  step('Outputs on other devices');
  const open = async (ctx, route, name) => {
    const p = await ctx.newPage();
    watch(p, name);
    await p.goto(`${base}${route}`);
    return p;
  };
  const main = await open(deviceCtx, '/main', 'main');
  const stream = await open(deviceCtx, '/stream?clean', 'stream');
  const stage = await open(deviceCtx, '/stage', 'stage');
  const text = (p) => p.locator('.output [data-layer="slide"]').innerText();
  check(!!(await until(async () => /Amazing grace/.test(await text(main)))), 'a late-joining output gets the current slide');
  check(!!(await until(() => main.locator('.media-generated').count())), 'main output shows the background');
  check(!!(await until(async () => /Amazing grace/.test(await text(stream)))), 'stream output shows lyrics');
  check((await stream.locator('.media-generated').count()) === 0, 'stream output follows the look (no background)');
  check(!!(await until(async () => /Amazing grace/.test(await stage.locator('.stage-current').innerText()))), 'stage display shows current lyrics');
  check(!!(await until(() => page.locator('.output-btn.net').count().then((n) => n === 3))), 'operator sees three network outputs');
  check((await page.locator('.output-btn', { hasText: 'Stage' }).locator('.net-count').innerText()) === '1', 'with a count per screen');

  await page.keyboard.press('ArrowRight');
  check(!!(await until(async () => /I once was lost/.test(await text(main)))), 'advancing reaches the main output');
  check(!!(await until(async () => /I once was lost/.test(await stage.locator('.stage-current').innerText()))), 'and the stage display');
  await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Full Screen Everywhere' });
  check(!!(await until(() => stream.locator('.media-generated').count())), 'switching look re-routes network outputs');
  await page.getByLabel('Look', { exact: true }).selectOption({ label: 'Room + Stream Lower Thirds' });
  // The announcement layer and masks reach other devices like any other layer.
  const annText = (p) => p.locator('.output [data-layer="announcements"]').innerText();
  await page.locator('.sidebar .side-row', { hasText: 'Announcements' }).first().click();
  await cells().first().click();
  check(!!(await until(async () => /Welcome Lunch/.test(await annText(main)))), 'an announcement reaches the main output on its own layer');
  check(/I once was lost/.test(await text(main)) && (await annText(stream)).trim() === '', 'lyrics stay underneath, and the stream gets no announcements');
  check(!!(await until(async () => /Youth Night/.test(await annText(main)), 12000)), 'the loop advances on network outputs by itself');
  await page.getByRole('button', { name: 'Screens and Looks', exact: true }).click();
  await page.getByLabel('Main: mask').selectOption({ label: 'Oval' });
  check(!!(await until(async () => main.evaluate(() => /svg/.test(getComputedStyle(document.querySelector('.layers.masked') ?? document.body).maskImage)))), 'a mask from the look is applied on the network output');
  await page.getByLabel('Main: mask').selectOption('');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F7');
  check(!!(await until(async () => (await annText(main)).trim() === '')), 'clearing announcements reaches the output');
  await page.locator('.sidebar .side-row', { hasText: 'Amazing Grace' }).first().click();
  const other = await open(deviceCtx, '/nowhere', 'unknown');
  check(!!(await until(() => other.locator('.output-wait', { hasText: 'no screen called' }).count())), 'an unknown screen address explains itself');
  await other.close();

  step('Media relay');
  await page.locator('.media-bin input[type=file]').setInputFiles([{ name: 'red.png', mimeType: 'image/png', buffer: PNG }]);
  await until(() => page.locator('.media-cell', { hasText: 'red' }).count(), 8000);
  await page.locator('.media-cell', { hasText: 'red' }).click();
  const loaded = await until(
    () => main.evaluate(() => {
      const img = document.querySelector('img.media-fill');
      return !!img && img.complete && img.naturalWidth === 2 && new URL(img.src).pathname.startsWith('/media/');
    }),
    10000,
  );
  check(!!loaded, 'imported media is relayed to network outputs on demand');
  const mediaPath = await main.evaluate(() => new URL(document.querySelector('img.media-fill').src).pathname);
  const ranged = await request(server.port, { path: mediaPath, headers: { Range: 'bytes=0-7' } });
  check(ranged.status === 206 && ranged.body.length === 8 && ranged.body.subarray(1, 4).toString() === 'PNG', 'media supports range requests (video seeking)');

  step('Camera over the network');
  {
    await page.getByRole('tab', { name: 'Video' }).click();
    await page.getByRole('button', { name: /Add camera/ }).click();
    const card = page.locator('.video-card').first();
    check(!!(await until(() => card.locator('.video-input[data-state="live"]').count(), 8000)), 'the operator adds a camera');
    const inputId = await card.getAttribute('data-video-input');

    // Asking for a camera that is not on any screen gets nothing.
    const ask = (id) => main.evaluate((wanted) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://${location.host}/live?role=client`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'hello', screen: 'main' }));
        ws.send(JSON.stringify({ type: 'rtc', data: { kind: 'want', session: 'probe', inputId: wanted } }));
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type !== 'rtc') return;
        ws.close();
        resolve(msg.data.kind);
      };
      setTimeout(() => resolve('nothing'), 3000);
    }), id);
    check((await ask(inputId)) === 'unavailable', 'a device cannot pull a camera that is not on screen', await ask(inputId));

    await card.locator('.video-thumb').click();
    const picture = main.locator('.output [data-layer="video"] .video-input[data-state="live"] video');
    check(!!(await until(() => picture.count(), 15000)), 'a live camera reaches an output on another device');
    check(!!(await until(() => picture.evaluate((v) => v.videoWidth > 0 && v.currentTime > 0.2), 10000)), 'and its picture is moving there');
    check(/How precious|Amazing|lost|grace/i.test(await text(main)), 'with the slide on top');
    check((await stream.locator('.video-input').count()) === 0, 'the look keeps it off the stream output');
    check((await ask('no-such-input')) === 'unavailable', 'an unknown input is refused');
    await main.waitForTimeout(300);
    await main.screenshot({ path: path.join(OUT, 'network-camera.png') });

    // A late joiner gets it too, and a stage layout can carry it.
    const late = await open(deviceCtx, '/main', 'late');
    check(!!(await until(() => late.locator('.video-input[data-state="live"] video').evaluate((v) => v.videoWidth > 0), 15000)), 'a late-joining output gets the camera');
    await late.close();
    // A receiver that never lets go: the operator's side must stop sending by itself.
    await main.evaluate((wanted) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://${location.host}/live?role=client`);
      const pc = new RTCPeerConnection();
      const send = (data) => ws.send(JSON.stringify({ type: 'rtc', data: { session: 'clingy', ...data } }));
      window.__clingy = pc;
      pc.onicecandidate = (e) => e.candidate && send({ kind: 'ice', candidate: e.candidate.toJSON() });
      pc.onconnectionstatechange = () => pc.connectionState === 'connected' && resolve(true);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'hello', screen: 'main' }));
        send({ kind: 'want', inputId: wanted });
      };
      ws.onmessage = async (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type !== 'rtc' || msg.data.session !== 'clingy') return;
        if (msg.data.kind === 'offer') {
          await pc.setRemoteDescription({ type: 'offer', sdp: msg.data.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          send({ kind: 'answer', sdp: answer.sdp });
        } else if (msg.data.kind === 'ice') await pc.addIceCandidate(msg.data.candidate).catch(() => {});
      };
      setTimeout(() => resolve(false), 12000);
    }), inputId);
    const received = () => main.evaluate(async () => {
      let bytes = 0;
      (await window.__clingy.getStats()).forEach((r) => {
        if (r.type === 'inbound-rtp') bytes += r.bytesReceived;
      });
      return bytes;
    });
    check(!!(await until(async () => (await received()) > 0, 8000)), 'video flows to a receiver while the input is live');

    await page.keyboard.press('F8');
    check(!!(await until(async () => (await main.locator('.video-input').count()) === 0)), 'clearing the input clears it on the network');
    await main.waitForTimeout(1000);
    const then = await received();
    await main.waitForTimeout(1500);
    check((await received()) === then, 'and the operator stops sending, even to a receiver that does not let go', `${then} → ${await received()}`);
    await main.evaluate(() => window.__clingy.close());

    await page.getByRole('button', { name: 'Edit stage layouts' }).click();
    await page.getByLabel('Add element').selectOption('input');
    check(!!(await until(() => stage.locator('[data-stage-kind="input"] .video-input[data-state="live"] video').evaluate((v) => v.videoWidth > 0), 15000)), 'a camera on a stage layout reaches a network stage display');
    await page.keyboard.press('Delete');
    check(!!(await until(async () => (await stage.locator('[data-stage-kind="input"]').count()) === 0)), 'and goes when it is removed');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Media' }).click();
  }

  step('Phone remote');
  const remote = await open(phoneCtx, '/remote', 'remote');
  check(!!(await until(() => remote.locator('.remote-note', { hasText: 'switched off' }).count())), 'remote is off until the operator allows it');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  check((await page.locator('.net-urls code', { hasText: '/stage' }).count()) + (await page.locator('.hint', { hasText: 'no network address' }).count()) > 0, 'settings list the addresses to open');
  await page.locator('.modal').screenshot({ path: path.join(OUT, 'settings-network.png') });
  await page.locator('.toggle', { hasText: 'Allow the phone remote' }).locator('input').check();
  const pin = await page.getByLabel('Remote PIN').inputValue();
  check(/^\d{6}$/.test(pin), 'a PIN is ready');
  await page.keyboard.press('Escape');

  const pinBox = remote.getByLabel('Remote PIN');
  await pinBox.waitFor();
  const wrong = pin === '111111' ? '222222' : '111111';
  await pinBox.fill(wrong);
  await remote.getByRole('button', { name: 'Connect' }).click();
  check(!!(await until(() => remote.locator('.remote-error', { hasText: 'not right' }).count())), 'a wrong PIN is refused');

  // A device that skips the PIN and talks to the socket directly gets nowhere.
  const before = await liveIndex();
  const reply = await main.evaluate(() => new Promise((resolve) => {
    const ws = new WebSocket(`ws://${location.host}/live?role=client`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'cmd', cmd: { name: 'next' } }));
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'auth') {
        ws.close();
        resolve(msg);
      }
    };
    setTimeout(() => resolve(null), 3000);
  }));
  await page.waitForTimeout(300);
  check(reply && reply.ok === false && (await liveIndex()) === before, 'commands without the PIN are rejected');

  await pinBox.fill(pin);
  await remote.getByRole('button', { name: 'Connect' }).click();
  check(!!(await until(() => remote.locator('.remote-slide').count().then((n) => n === 8))), 'the right PIN opens the remote with the slide list');
  check(/I once was lost/.test(await remote.locator('.remote-current').innerText()), 'remote shows the live slide');
  await remote.waitForTimeout(400);
  await remote.screenshot({ path: path.join(OUT, 'remote.png') });

  await remote.getByRole('button', { name: 'Next slide' }).tap();
  check(!!(await until(async () => (await liveIndex()) === '2')), 'Next on the remote advances the operator');
  check(!!(await until(async () => /taught my heart/.test(await text(main)))), 'and every output follows');
  await remote.getByRole('button', { name: 'Previous slide' }).tap();
  check(!!(await until(async () => (await liveIndex()) === '1')), 'Previous goes back');
  await remote.locator('.remote-slide').nth(6).tap();
  check(!!(await until(async () => (await liveIndex()) === '6')), 'tapping a slide takes it live');
  check(!!(await until(() => remote.locator('.remote-slide.live').count().then((n) => n === 1))), 'remote highlights the live slide');
  await remote.getByPlaceholder('Message to stage…').fill('Two more minutes');
  await remote.getByRole('button', { name: 'Send' }).tap();
  check(!!(await until(() => stage.locator('.stage-message', { hasText: 'Two more minutes' }).count())), 'a stage message from the remote reaches the stage display');
  await remote.locator('.remote-items').selectOption({ label: 'It Is Well With My Soul' });
  check(!!(await until(async () => /It Is Well/.test(await page.locator('.pres-title').innerText()))), 'remote can open another playlist item');
  check(!!(await until(async () => /It Is Well/.test(await remote.locator('.remote-head b').innerText()))), 'and its slide list follows');
  await remote.getByRole('button', { name: 'Clear All' }).tap();
  check(!!(await until(async () => (await page.locator('.slide-cell.live').count()) === 0)), 'Clear All from the remote clears the output');
  check(!!(await until(async () => (await text(main)).trim() === '')), 'outputs go clear');

  step('Operator reload and switching the remote off');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('.slide-grid .slide-cell');
  check(!!(await until(() => page.locator('.output-btn.net').count().then((n) => n === 3), 8000)), 'outputs stay connected across an operator reload');
  await page.locator('.sidebar .side-row', { hasText: 'Amazing Grace' }).first().click();
  await cells().nth(3).click();
  check(!!(await until(async () => /How precious/.test(await text(main)))), 'and keep following');
  check(!!(await until(() => remote.locator('.remote-slide.live').count())), 'the remote signs back in by itself');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('.toggle', { hasText: 'Allow the phone remote' }).locator('input').uncheck();
  await page.keyboard.press('Escape');
  check(!!(await until(() => remote.locator('.remote-note', { hasText: 'switched off' }).count())), 'switching the remote off locks remotes out at once');

  step('Server hardening');
  const info = await request(server.port, { path: '/api/info' });
  check(JSON.parse(info.body).operator === server.token, 'the operator page on this machine can get its token');
  const rebound = await request(server.port, { path: '/api/info', headers: { Host: `attacker.example:${server.port}` } });
  check(JSON.parse(rebound.body).operator === null, 'the token is withheld when the Host is not this machine (DNS rebinding)');
  const cross = await request(server.port, { path: '/api/info', headers: { Origin: 'https://attacker.example' } });
  check(JSON.parse(cross.body).operator === null, 'and from cross-origin requests');
  const front = await request(server.port, { path: '/', headers: { Host: `192.0.2.10:${server.port}` } });
  check(front.status === 302 && front.headers.location === '/remote', 'the operator screen is not offered to other devices', `${front.status} ${front.headers.location}`);
  const put = await request(server.port, { method: 'PUT', path: '/api/media/abc', headers: { 'Content-Type': 'image/png' }, body: PNG });
  check(put.status === 401, 'uploads without the operator token are refused', String(put.status));
  const badType = await request(server.port, { method: 'PUT', path: '/api/media/abc', headers: { 'Content-Type': 'text/html', Authorization: `Bearer ${server.token}` }, body: '<script>' });
  check(badType.status === 415, 'only media types can be uploaded', String(badType.status));
  const escape = await request(server.port, { path: '/..%2f..%2f..%2fetc%2fpasswd' });
  check(escape.status === 403 || escape.status === 404, 'paths outside the app are not served', String(escape.status));
  const wsDenied = await main.evaluate(() => new Promise((resolve) => {
    const ws = new WebSocket(`ws://${location.host}/live?role=operator&token=guess`);
    ws.onopen = () => resolve(false);
    ws.onerror = () => resolve(true);
  }));
  check(wsDenied === true, 'nobody can pose as the operator without the token');
  const pushed = await main.evaluate(() => new Promise((resolve) => {
    // A plain client trying to publish state must be ignored.
    const ws = new WebSocket(`ws://${location.host}/live?role=client`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'state', live: { hacked: true }, sentAt: 0 }));
      setTimeout(() => {
        ws.close();
        resolve(true);
      }, 400);
    };
  }));
  check(pushed && /How precious/.test(await text(main)), 'outputs cannot publish state');

  // Wrong PINs lock the address out for a while.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('.toggle', { hasText: 'Allow the phone remote' }).locator('input').check();
  await page.keyboard.press('Escape');
  const lock = await main.evaluate(() => new Promise((resolve) => {
    const ws = new WebSocket(`ws://${location.host}/live?role=client`);
    const reasons = [];
    ws.onopen = () => {
      for (let i = 0; i < 7; i++) ws.send(JSON.stringify({ type: 'auth', pin: '000000' }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type !== 'auth') return;
      reasons.push(msg.reason);
      if (reasons.length === 7) {
        ws.close();
        resolve(reasons);
      }
    };
    setTimeout(() => resolve(reasons), 3000);
  }));
  check(Array.isArray(lock) && lock.includes('locked'), 'repeated wrong PINs are locked out', JSON.stringify(lock));

  step('Console');
  // Refused connections are logged by the browser itself; they are the point of the checks above.
  const real = errors.filter((e) => !/WebSocket connection to .*role=operator&token=guess/.test(e));
  check(real.length === 0, 'no console errors in any window', real.slice(0, 5).join(' | '));

  await browser.close();
  await server.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll network checks passed');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
