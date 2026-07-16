import { BrowserWindow } from 'electron';
import { join } from 'path';

function buildPreferences() {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
  };
}

export function createLinkingWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 400,
    height: 580,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    title: 'Ponte — Link Workstation',
    webPreferences: buildPreferences(),
  });

  if (process.env['NODE_ENV'] === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/linking.html`);
  } else {
    win.loadFile(join(__dirname, '../renderer/linking.html'));
  }

  return win;
}
