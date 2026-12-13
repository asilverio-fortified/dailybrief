// Desktop shell. Serves the built app from a private app:// origin (so
// IndexedDB and cross-window messaging behave exactly as in a browser), and
// places output windows fullscreen on the displays chosen in Settings.
const { app, BrowserWindow, ipcMain, net, protocol, screen, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEV_URL = process.env.STAGELIGHT_DEV_URL || null;
const DIST = path.join(__dirname, '..', 'dist');
const APP_ORIGIN = 'app://stagelight';
const PRELOAD = path.join(__dirname, 'preload.cjs');

// Backgrounds and videos must start without a click in the output window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const webPreferences = { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true };

function appUrl(search = '') {
  return DEV_URL ? `${DEV_URL.replace(/\/$/, '')}/${search}` : `${APP_ORIGIN}/index.html${search}`;
}

function isAppUrl(url) {
  try {
    return new URL(url).origin === new URL(appUrl()).origin;
  } catch {
    return false;
  }
}

function outputWindowOptions(url) {
  const params = new URL(url).searchParams;
  const view = params.get('view');
  const displayId = params.has('display') ? Number(params.get('display')) : null;
  const display = screen.getAllDisplays().find((d) => d.id === displayId);
  const base = {
    title: view === 'stage' ? 'Stagelight — Stage' : 'Stagelight — Audience',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences,
  };
  if (!display) return { ...base, width: 1280, height: 720 };
  return { ...base, ...display.bounds, frame: false, fullscreen: true, alwaysOnTop: true, skipTaskbar: true };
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
    if (view === 'audience' || view === 'stage') {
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
    for (const w of BrowserWindow.getAllWindows()) w.close();
  });

  void win.loadURL(appUrl());
  return win;
}

app.whenReady().then(() => {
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

  createOperatorWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createOperatorWindow();
  });
});

app.on('window-all-closed', () => app.quit());
