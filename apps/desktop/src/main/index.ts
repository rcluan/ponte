import { app, ipcMain, BrowserWindow } from 'electron';
import os from 'os';
import { createAuthWindow, createQrCodeWindow } from './windows.js';
import { setupTray, destroyTray } from './tray.js';
import { loadPersistedAuth, saveAuth, clearAuth, loginWithApi, getToken } from './auth.js';
import { registerWorkstation, getWorkstationId, generateQrDataUrl } from './workstation.js';
import { PtyManager } from './pty-manager.js';
import { connectToApi, disconnectFromApi, sendToApi, onApiMessage } from './ws-client.js';
import type { NavigateRequestMessage } from '@ponte/shared';

const HOME = os.homedir();
const ptyManager = new PtyManager(HOME);
let authWindow: BrowserWindow | null = null;
let qrWindow: BrowserWindow | null = null;

function showAuthWindow(): void {
  if (!authWindow || authWindow.isDestroyed()) {
    authWindow = createAuthWindow();
  }
  app.dock?.show();
  authWindow.show();
}

function showQrCodeWindow(): void {
  if (qrWindow && !qrWindow.isDestroyed()) {
    qrWindow.focus();
    return;
  }
  qrWindow = createQrCodeWindow();
}

async function enterTrayMode(): Promise<void> {
  authWindow?.hide();
  app.dock?.hide();

  setupTray({
    onShowQrCode: showQrCodeWindow,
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

  const workstationId = getWorkstationId();
  if (!workstationId) {
    console.error('[ws] no workstationId — cannot connect to API');
    return;
  }

  const apiWsUrl = (process.env['PONTE_API_URL'] ?? 'http://localhost:3001').replace(/^http/, 'ws');
  const wsUrl = new URL(`${apiWsUrl}/ws`);
  wsUrl.searchParams.set('clientType', 'workstation');
  wsUrl.searchParams.set('workstationId', workstationId);

  connectToApi(wsUrl.toString(), () => {
    sendToApi({
      type: 'WorkstationConnected',
      workstationId,
      workstationName: os.hostname(),
      os: process.platform as 'darwin' | 'linux' | 'win32',
      shell: (process.env['SHELL'] ?? '/bin/bash').split('/').pop() as 'bash' | 'zsh',
      homeDirectory: HOME,
    });
  });

  onApiMessage(async (msg) => {
    if (msg.type !== 'NavigateRequest') return;
    const { path, forceRefresh } = msg as NavigateRequestMessage;
    try {
      const items = await ptyManager.navigateTo(path, forceRefresh ?? false);
      sendToApi({ type: 'DirectoryListing', path, items });
    } catch (err) {
      console.error(`[pty] navigateTo ${path} failed:`, err);
    }
  });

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
  // Renderer requests QR code data
  ipcMain.handle('qrcode:get', async () => {
    const workstationId = getWorkstationId();
    if (!workstationId) return null;
    const dataUrl = await generateQrDataUrl(workstationId);
    return { dataUrl, workstationId, name: os.hostname() };
  });

  ipcMain.handle('auth:login', async (_event, email: string, password: string) => {
    const result = await loginWithApi(email, password);
    if (result.ok) {
      saveAuth({ token: result.token, email });
      try {
        await registerWorkstation(result.token);
      } catch (err) {
        console.error('[workstation] registration failed:', err);
      }
      await enterTrayMode();
    }
    return result;
  });

  const saved = loadPersistedAuth();
  if (saved) {
    // Re-register on every sign-in to keep IP and hostname fresh
    try {
      const token = getToken();
      if (token) await registerWorkstation(token);
    } catch (err) {
      console.error('[workstation] registration failed:', err);
    }
    await enterTrayMode();
  } else {
    showAuthWindow();
  }
});

app.on('window-all-closed', () => {
  // intentionally empty — the process lives in the tray after login
});

app.on('before-quit', () => {
  ptyManager.killAll();
});
