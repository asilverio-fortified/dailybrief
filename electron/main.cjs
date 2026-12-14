// Desktop shell. Serves the built app from a private app:// origin (so
// IndexedDB and cross-window messaging behave exactly as in a browser), and
// places output windows fullscreen on the displays chosen in Screens & Looks,
// and hosts the network server that feeds outputs on other devices.
const { app, BrowserWindow, ipcMain, net, protocol, screen, session, shell, systemPreferences } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startNetworkServer } = require('../server/network.cjs');

const DEV_URL = process.env.STAGELIGHT_DEV_URL || null;
const DIST = path.join(__dirname, '..', 'dist');
const APP_ORIGIN = 'app://stagelight';
const PRELOAD = path.join(__dirname, 'preload.cjs');

// Backgrounds and videos must start without a click in the output window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Timers must keep their time when a window is covered or minimised: loops advance and outputs stay in sync.
const webPreferences = { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false };

function appUrl(search = '') {
  return DEV_URL ? `${DEV_URL.replace(/\/$/, '')}/${search}` : `${APP_ORIGIN}/index.html${search}`;
}

/** The origin pages of the app send. (URL#origin is "null" for custom schemes, so it is spelled out.) */
function appOrigin() {
  return DEV_URL ? new URL(DEV_URL).origin : APP_ORIGIN;
}

function isAppUrl(url) {
  try {
    const a = new URL(url);
    const b = new URL(appUrl());
    return a.protocol === b.protocol && a.host === b.host;
  } catch {
    return false;
  }
}

function outputWindowOptions(url) {
  const params = new URL(url).searchParams;
  const displayId = params.has('display') ? Number(params.get('display')) : null;
  const display = screen.getAllDisplays().find((d) => d.id === displayId);
  const base = {
    title: 'Stagelight — Output',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences,
  };
  if (!display) return { ...base, width: 1280, height: 720 };
  return { ...base, ...display.bounds, frame: false, fullscreen: true, alwaysOnTop: true, skipTaskbar: true };
}

// ------------------------------------------------------------ network ----

let operatorWindow = null;
let network = null; // { server, port } while running
let networkQueue = Promise.resolve();

async function stopNetwork() {
  const running = network;
  network = null;
  if (running) await running.server.close().catch(() => {});
}

/** Brings the network server in line with the operator's settings. */
async function setNetwork({ enabled, port }) {
  const wanted = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 4680;
  if (!enabled) {
    await stopNetwork();
    return { running: false, port: null, token: null, addresses: [], error: null };
  }
  if (!network || network.port !== wanted) {
    await stopNetwork();
    try {
      const server = await startNetworkServer({ dist: DIST, port: wanted, host: '0.0.0.0', allowedOrigins: [appOrigin()] });
      network = { server, port: wanted };
    } catch (err) {
      const error = err.code === 'EADDRINUSE' ? `port ${wanted} is already in use` : err.message;
      return { running: false, port: wanted, token: null, addresses: [], error };
    }
  }
  return { running: true, port: network.server.port, token: network.server.token, addresses: network.server.addresses(), error: null };
}

function createOperatorWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1180,
    minHeight: 720,
    title: 'Stagelight',
    backgroundColor: '#0b0c0f',
    autoHideMenuBar: true,
    webPreferences,
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    const view = isAppUrl(url) ? new URL(url).searchParams.get('view') : null;
    if (view === 'output') {
      return { action: 'allow', overrideBrowserWindowOptions: outputWindowOptions(url) };
    }
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  // The app never navigates away from itself.
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });

  win.on('closed', () => {
    if (operatorWindow === win) operatorWindow = null;
    for (const w of BrowserWindow.getAllWindows()) w.close();
  });

  operatorWindow = win;
  void win.loadURL(appUrl());
  return win;
}

/**
 * Pages of the app itself may open a camera (video inputs), listen to MIDI controllers and go fullscreen;
 * nothing else is granted, and no other page is granted anything.
 */
function setUpPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((_contents, _permission, origin) => isAppUrl(origin || ""));
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const url = details?.requestingUrl || contents?.getURL() || '';
    if (!isAppUrl(url)) return callback(false);
    if (permission === 'fullscreen') return callback(true);
    // MIDI controllers (pads, pedals) for the operator. Electron reports any MIDI request as
    // 'midiSysex', so the two cannot be told apart here; the app itself only ever asks to listen,
    // without system-exclusive messages, and only its own pages reach this line.
    if (permission === 'midi' || permission === 'midiSysex') return callback(true);
    if (permission !== 'media' || details?.mediaTypes?.includes('audio')) return callback(false);
    // macOS asks the person once, in its own dialog.
    if (process.platform === 'darwin') {
      systemPreferences.askForMediaAccess('camera').then(callback, () => callback(false));
      return;
    }
    callback(true);
  });
}

app.whenReady().then(() => {
  setUpPermissions();
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  ipcMain.handle('stagelight:displays', () => {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || '',
      width: d.bounds.width,
      height: d.bounds.height,
      primary: d.id === primary,
    }));
  });

  // Only the operator window may start the server or learn its operator token.
  ipcMain.handle('stagelight:network:set', (event, opts) => {
    const fromOperator =
      operatorWindow && event.sender === operatorWindow.webContents && isAppUrl(event.senderFrame?.url ?? '');
    if (!fromOperator) throw new Error('Not allowed from this window');
    const next = networkQueue.then(() => setNetwork({ enabled: !!opts?.enabled, port: Number(opts?.port) }));
    networkQueue = next.catch(() => {});
    return next;
  });

  createOperatorWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createOperatorWindow();
  });
});

app.on('window-all-closed', () => app.quit());

let quitting = false;
app.on('before-quit', (event) => {
  if (quitting || !network) return;
  // Give the server a moment to close sockets and delete its relayed media.
  event.preventDefault();
  quitting = true;
  void Promise.race([stopNetwork(), new Promise((r) => setTimeout(r, 1500))]).finally(() => app.quit());
});
