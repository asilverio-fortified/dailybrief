// Stagelight network server.
//
// Serves the built app to other devices on the local network and relays the
// operator's live state to them over a WebSocket:
//
//   http://<this-machine>:<port>/<screen-id>   an output (e.g. /stage, /stream)
//   http://<this-machine>:<port>/remote        phone remote (PIN protected)
//
// Outputs are read-only. Only the operator (who holds the operator token) can
// publish state; remote-control commands need the PIN the operator has set.
//
// Used by the desktop shell (electron/main.cjs) and runnable on its own:
//   node server/network.cjs [--port 4680] [--host 0.0.0.0] [--dist dist]
// In standalone mode the operator screen is this server's own page opened on
// the same machine (http://localhost:<port>/).
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.map': 'application/json',
};
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MEDIA_WAIT_MS = 15000;
const MAX_MEDIA_BYTES = 4 * 1024 ** 3;
const PIN_TRIES = 5;
const PIN_LOCK_MS = 60_000;

function isLoopback(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/** True when the Host header names this machine by loopback (defeats DNS rebinding). */
function isLoopbackHost(host) {
  const name = String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return name === 'localhost' || name === '127.0.0.1' || name === '::1';
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * @param {{ dist: string, port?: number, host?: string, standalone?: boolean, allowedOrigins?: string[] }} opts
 * @returns {Promise<{ port: number, token: string, addresses: () => string[], close: () => Promise<void> }>}
 */
async function startNetworkServer(opts) {
  const dist = path.resolve(opts.dist);
  const host = opts.host ?? '0.0.0.0';
  const standalone = !!opts.standalone;
  const allowedOrigins = new Set(opts.allowedOrigins ?? []);
  const token = crypto.randomBytes(24).toString('base64url');
  const mediaDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'stagelight-media-'));

  /** @type {Map<string, { file: string, mime: string, size: number }>} */
  const media = new Map();
  /** @type {Map<string, Set<() => void>>} */
  const mediaWaiters = new Map();
  /** @type {Map<string, { fails: number, until: number }>} */
  const pinFails = new Map();

  let operator = null; // WebSocket
  let lastState = null; // raw JSON string
  let lastDeck = null;
  let config = { remote: false, pin: '' };
  /** @type {Map<import('ws').WebSocket, { screen: string | null, authed: boolean, ip: string }>} */
  const clients = new Map();

  // ------------------------------------------------------------- http ----

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
    res.end(body);
  };

  const corsHeaders = (req) => {
    const origin = req.headers.origin;
    if (!origin) return {};
    let ok = allowedOrigins.has(origin);
    try {
      ok ||= isLoopbackHost(new URL(origin).host);
    } catch { /* not a URL (e.g. "null") */ }
    return ok
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers': 'authorization, content-type',
          'Access-Control-Allow-Methods': 'PUT, OPTIONS',
          'Access-Control-Allow-Private-Network': 'true',
          Vary: 'Origin',
        }
      : {};
  };

  const isOperatorRequest = (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return !!m && safeEqual(m[1], token);
  };

  async function serveFile(req, res, file, mime, cache) {
    let stat;
    try {
      stat = await fsp.stat(file);
    } catch {
      return send(res, 404, 'Not found');
    }
    if (!stat.isFile()) return send(res, 404, 'Not found');
    const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
      end = Math.min(end, stat.size - 1);
      if (start > end || start >= stat.size) {
        return send(res, 416, '', { 'Content-Range': `bytes */${stat.size}` });
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }

  function waitForMedia(id) {
    if (media.has(id)) return Promise.resolve(true);
    if (!operator) return Promise.resolve(false);
    operator.send(JSON.stringify({ type: 'need-media', id }));
    return new Promise((resolve) => {
      const set = mediaWaiters.get(id) ?? new Set();
      mediaWaiters.set(id, set);
      const done = () => {
        clearTimeout(timer);
        set.delete(done);
        resolve(media.has(id));
      };
      const timer = setTimeout(done, MEDIA_WAIT_MS);
      set.add(done);
    });
  }

  async function receiveMedia(req, res, id) {
    const headers = corsHeaders(req);
    if (!isOperatorRequest(req)) return send(res, 401, 'Unauthorized', headers);
    const mime = String(req.headers['content-type'] || 'application/octet-stream');
    if (!/^(image|video|audio)\//.test(mime)) return send(res, 415, 'Unsupported media type', headers);
    const tmp = path.join(mediaDir, `${id}.part`);
    const file = path.join(mediaDir, id);
    let size = 0;
    const out = fs.createWriteStream(tmp);
    try {
      await new Promise((resolve, reject) => {
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_MEDIA_BYTES) reject(new Error('too large'));
        });
        req.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        req.pipe(out);
      });
      await fsp.rename(tmp, file);
    } catch {
      out.destroy();
      await fsp.rm(tmp, { force: true });
      return send(res, 400, 'Upload failed', headers);
    }
    media.set(id, { file, mime, size });
    for (const done of [...(mediaWaiters.get(id) ?? [])]) done();
    send(res, 204, '', headers);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const pathname = decodeURIComponent(url.pathname);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (pathname === '/api/info') {
        const local = isLoopback(req.socket.remoteAddress) && isLoopbackHost(req.headers.host);
        return send(res, 200, JSON.stringify({
          app: 'stagelight',
          port: server.address().port,
          addresses: lanAddresses(),
          remote: config.remote,
          // Standalone only: the operator page on this machine learns its token here.
          operator: standalone && local && !req.headers.origin ? token : null,
        }), { 'Content-Type': MIME['.json'] });
      }

      const mediaPut = /^\/api\/media\/([^/]+)$/.exec(pathname);
      if (mediaPut) {
        if (!ID_RE.test(mediaPut[1])) return send(res, 400, 'Bad id');
        if (req.method === 'OPTIONS') return send(res, 204, '', corsHeaders(req));
        if (req.method === 'PUT') return receiveMedia(req, res, mediaPut[1]);
        return send(res, 405, 'Method not allowed');
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');

      const mediaGet = /^\/media\/([^/]+)$/.exec(pathname);
      if (mediaGet) {
        const id = mediaGet[1];
        if (!ID_RE.test(id)) return send(res, 400, 'Bad id');
        if (!(await waitForMedia(id))) return send(res, 404, 'Media not available');
        const m = media.get(id);
        return serveFile(req, res, m.file, m.mime, 'private, max-age=3600');
      }

      // The operator screen only exists on the serving machine (and, in the desktop
      // app, not in a browser at all); the bare address elsewhere means the remote.
      if (pathname === '/' && !(standalone && isLoopback(req.socket.remoteAddress) && isLoopbackHost(req.headers.host))) {
        return send(res, 302, '', { Location: '/remote' });
      }

      // Static files from the build; single-segment paths without a dot are app routes.
      const rel = pathname === '/' || /^\/[A-Za-z0-9_-]+$/.test(pathname) ? '/index.html' : pathname;
      const file = path.normalize(path.join(dist, rel));
      if (!file.startsWith(dist + path.sep)) return send(res, 403, 'Forbidden');
      const ext = path.extname(file).toLowerCase();
      const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      return serveFile(req, res, file, MIME[ext] ?? 'application/octet-stream', cache);
    } catch (err) {
      if (!res.headersSent) send(res, 500, 'Server error');
      else res.destroy();
      console.error('[stagelight] request failed:', err.message);
    }
  });

  // -------------------------------------------------------- websocket ----

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  const toOperator = (msg) => {
    if (operator && operator.readyState === 1) operator.send(JSON.stringify(msg));
  };
  const reportClients = () => {
    const counts = {};
    let remotes = 0;
    for (const c of clients.values()) {
      if (c.screen === 'remote') remotes++;
      else if (c.screen) counts[c.screen] = (counts[c.screen] ?? 0) + 1;
    }
    toOperator({ type: 'clients', counts, remotes });
  };
  const broadcast = (raw) => {
    for (const ws of clients.keys()) if (ws.readyState === 1) ws.send(raw);
  };

  function onOperator(ws) {
    if (operator && operator !== ws) operator.close(4000, 'replaced by a newer operator');
    operator = ws;
    reportClients();
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const raw = data.toString();
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.type === 'state') {
        lastState = raw;
        broadcast(raw);
      } else if (msg.type === 'deck') {
        lastDeck = raw;
        broadcast(raw);
      } else if (msg.type === 'config') {
        config = { remote: !!msg.remote, pin: String(msg.pin ?? '') };
        if (!config.remote) for (const c of clients.values()) c.authed = false;
        broadcast(JSON.stringify({ type: 'remote', enabled: config.remote }));
      } else if (msg.type === 'rtc' && typeof msg.to === 'string') {
        for (const [sock, c] of clients) {
          if (c.id === msg.to && sock.readyState === 1) sock.send(JSON.stringify({ type: 'rtc', data: msg.data }));
        }
      }
    });
    ws.on('close', () => {
      if (operator === ws) operator = null;
    });
  }

  function onClient(ws, ip) {
    const client = { id: crypto.randomBytes(8).toString('hex'), screen: null, authed: false, ip };
    clients.set(ws, client);
    ws.send(JSON.stringify({ type: 'remote', enabled: config.remote }));
    if (lastState) ws.send(lastState);
    if (lastDeck) ws.send(lastDeck);

    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg.type === 'hello') {
        client.screen = typeof msg.screen === 'string' && ID_RE.test(msg.screen) ? msg.screen : null;
        reportClients();
      } else if (msg.type === 'auth') {
        const now = Date.now();
        const rec = pinFails.get(ip) ?? { fails: 0, until: 0 };
        if (rec.until > now) return ws.send(JSON.stringify({ type: 'auth', ok: false, reason: 'locked' }));
        const ok = config.remote && config.pin.length >= 4 && safeEqual(msg.pin ?? '', config.pin);
        if (ok) {
          pinFails.delete(ip);
          client.authed = true;
        } else {
          rec.fails++;
          if (rec.fails >= PIN_TRIES) {
            rec.fails = 0;
            rec.until = now + PIN_LOCK_MS;
          }
          pinFails.set(ip, rec);
        }
        ws.send(JSON.stringify({ type: 'auth', ok, reason: ok ? undefined : config.remote ? 'wrong' : 'disabled' }));
      } else if (msg.type === 'cmd') {
        if (!client.authed || !config.remote) return ws.send(JSON.stringify({ type: 'auth', ok: false, reason: 'required' }));
        toOperator({ type: 'cmd', cmd: msg.cmd });
      } else if (msg.type === 'rtc') {
        // Set-up messages for a live video link, passed between an output and the operator.
        if (!client.screen || client.screen === 'remote' || data.length > 65536) return;
        toOperator({ type: 'rtc', from: client.id, data: msg.data });
      }
    });
    ws.on('close', () => {
      clients.delete(ws);
      toOperator({ type: 'rtc-gone', from: client.id });
      reportClients();
    });
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/live') return socket.destroy();
    const role = url.searchParams.get('role');
    if (role === 'operator' && !safeEqual(url.searchParams.get('token') ?? '', token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.isAlive = true;
      ws.on('pong', () => (ws.isAlive = true));
      ws.on('error', () => {});
      if (role === 'operator') onOperator(ws);
      else onClient(ws, req.socket.remoteAddress ?? '');
    });
  });

  // Drop connections that have silently gone away (tablet asleep, Wi-Fi drop).
  const heartbeat = setInterval(() => {
    for (const ws of [...clients.keys(), ...(operator ? [operator] : [])]) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15000);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 4680, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    port: server.address().port,
    token,
    addresses: lanAddresses,
    close: async () => {
      clearInterval(heartbeat);
      for (const ws of [...clients.keys(), ...(operator ? [operator] : [])]) ws.terminate();
      await new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
      await fsp.rm(mediaDir, { recursive: true, force: true });
    },
  };
}

module.exports = { startNetworkServer, lanAddresses };

if (require.main === module) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const dist = arg('dist', path.join(__dirname, '..', 'dist'));
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error(`No build found in ${dist}. Run "npm run build" first.`);
    process.exit(1);
  }
  startNetworkServer({ dist, port: Number(arg('port', 4680)), host: arg('host', '0.0.0.0'), standalone: true })
    .then((s) => {
      console.log(`Stagelight is serving on port ${s.port}`);
      console.log(`  Operator (this machine only): http://localhost:${s.port}/`);
      for (const a of s.addresses()) console.log(`  Outputs and remote:           http://${a}:${s.port}/stage  ·  /stream  ·  /main  ·  /remote`);
      const stop = () => s.close().then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    })
    .catch((err) => {
      console.error(`Could not start: ${err.message}`);
      process.exit(1);
    });
}
