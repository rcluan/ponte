import { BrowserWindow, shell } from 'electron';
import { join } from 'path';

function buildPreferences() {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
  };
}

export function createAuthWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 540,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Ponte',
    webPreferences: buildPreferences(),
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env['NODE_ENV'] === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}

export function createPairingCodeWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 320,
    height: 260,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Ponte — Pairing Code',
    webPreferences: buildPreferences(),
  });

  if (process.env['NODE_ENV'] === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/pairing.html`);
  } else {
    win.loadFile(join(__dirname, '../renderer/pairing.html'));
  }

  return win;
}

export function createQrCodeWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 340,
    height: 420,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Ponte — Link Workstation',
    webPreferences: buildPreferences(),
  });

  if (process.env['NODE_ENV'] === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/qrcode.html`);
  } else {
    win.loadFile(join(__dirname, '../renderer/qrcode.html'));
  }

  return win;
}
