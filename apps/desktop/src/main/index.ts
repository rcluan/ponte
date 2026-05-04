import { app, ipcMain, BrowserWindow } from 'electron';
import os from 'os';
import { createAuthWindow } from './windows.js';
import { setupTray, destroyTray } from './tray.js';
import { loadPersistedAuth, saveAuth, clearAuth, loginWithApi, getDeviceId } from './auth.js';
import { PtyManager } from './pty-manager.js';
import { connectToApi, disconnectFromApi, sendToApi, onApiMessage } from './ws-client.js';
import type { NavigateRequestMessage } from '@ponte/shared';

const HOME = os.homedir();
const ptyManager = new PtyManager(HOME);
let authWindow: BrowserWindow | null = null;

function showAuthWindow(): void {
  if (!authWindow || authWindow.isDestroyed()) {
    authWindow = createAuthWindow();
  }
  app.dock?.show();
  authWindow.show();
}

async function enterTrayMode(): Promise<void> {
  authWindow?.hide();
  app.dock?.hide();

  setupTray({
    onSignOut() {
      ptyManager.killAll();
      clearAuth();
      disconnectFromApi();
      destroyTray();
      showAuthWindow();
    },
    onClose() {
      ptyManager.killAll();
      clearAuth();
      disconnectFromApi();
      destroyTray();
      app.quit();
    },
  });

  // Connect to API — if not yet running, just log and continue
  const apiWsUrl = (process.env['PONTE_API_URL'] ?? 'http://localhost:3001').replace(/^http/, 'ws');
  connectToApi(`${apiWsUrl}/ws`, async () => {
    sendToApi({
      type: 'DeviceConnected',
      deviceId: getDeviceId(),
      deviceName: os.hostname(),
      os: process.platform as 'darwin' | 'linux' | 'win32',
      shell: (process.env['SHELL'] ?? '/bin/bash').split('/').pop() as 'bash' | 'zsh',
      homeDirectory: HOME,
    });
  });

  // Handle navigation requests from mobile
  onApiMessage(async (msg) => {
    if (msg.type !== 'NavigateRequest') return;
    const { path, forceRefresh } = msg as NavigateRequestMessage;
    try {
      const items = await ptyManager.navigateTo(path, forceRefresh ?? false);
      console.log(`[pty] listed ${items.length} items in ${path}`);
      sendToApi({ type: 'DirectoryListing', path, items });
    } catch (err) {
      console.error(`[pty] navigateTo ${path} failed:`, err);
    }
  });

  // Start the navigation PTY and send the initial home directory listing
  ptyManager.startNavPty();

  try {
    const items = await ptyManager.listDirectory(HOME);
    console.log(`[pty] listed ${items.length} items in ${HOME}`);
    sendToApi({ type: 'DirectoryListing', path: HOME, items });
  } catch (err) {
    console.error('[pty] initial listing failed:', err);
  }
}

app.whenReady().then(async () => {
  ipcMain.handle('auth:login', async (_event, email: string, password: string) => {
    const result = await loginWithApi(email, password);
    if (result.ok) {
      saveAuth({ token: result.token, email });
      await enterTrayMode();
    }
    return result;
  });

  const saved = loadPersistedAuth();
  if (saved) {
    await enterTrayMode();
  } else {
    showAuthWindow();
  }
});

// Prevent the app from quitting when the auth window is closed manually
app.on('window-all-closed', () => {
  // intentionally empty — the process lives in the tray after login
});

app.on('before-quit', () => {
  ptyManager.killAll();
});
