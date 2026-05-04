import { BrowserWindow, shell } from 'electron';
import { join } from 'path';

export function createAuthWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 540,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Ponte',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Open external links in the system browser, not in Electron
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
