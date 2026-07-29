import { app, ipcMain, BrowserWindow, powerMonitor, powerSaveBlocker } from 'electron';
import os from 'os';
import fsPromises from 'fs/promises';
import nodePath from 'path';
import { createLinkingWindow } from './windows.js';
import { setupTray, destroyTray } from './tray.js';
import { registerWorkstation, getWorkstationId, generateQrDataUrl, createLinkCode } from './workstation.js';
import { PtyManager } from './pty-manager.js';
import { getSystemInfo } from './system-info.js';
import { connectToApi, disconnectFromApi, sendToApi, onApiMessage, reconnectNow } from './ws-client.js';
import { randomInt } from 'crypto';
import type {
  NavigateRequestMessage,
  PairingCodeSubmitMessage,
  FileReadRequestMessage,
  DeleteRequestMessage,
  TerminalSessionStartMessage,
  TerminalSessionStopMessage,
  TerminalInputMessage,
  TerminalResizeMessage,
  EditorSessionStartMessage,
} from '@ponte/shared';

const FILE_MAX_BYTES = 20 * 1024 * 1024; // 20 MB

const MIME_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.ts': 'text/plain',
  '.tsx': 'text/plain',
  '.jsx': 'text/plain',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.csv': 'text/csv',
  '.xml': 'application/xml',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.sh': 'text/plain',
  '.py': 'text/plain',
  '.rb': 'text/plain',
  '.go': 'text/plain',
  '.rs': 'text/plain',
  '.swift': 'text/plain',
  '.kt': 'text/plain',
  '.java': 'text/plain',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

function mimeTypeFor(filePath: string): string {
  return MIME_TYPES[nodePath.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

const HOME = os.homedir();
const ptyManager = new PtyManager(HOME);
let sleepBlockerId: number | null = null;
let linkingWindow: BrowserWindow | null = null;
let pendingPairingCode: string | null = null;
let pairingTimer: ReturnType<typeof setTimeout> | null = null;

const PAIRING_TIMEOUT_MS = 60_000;

function clearPairing(): void {
  if (pairingTimer) clearTimeout(pairingTimer);
  pairingTimer = null;
  pendingPairingCode = null;
}

function sendLinkState(payload: { type: string; code?: string }): void {
  if (linkingWindow && !linkingWindow.isDestroyed()) {
    linkingWindow.webContents.send('link:state', payload);
  }
}

function showLinkingWindow(): void {
  if (linkingWindow && !linkingWindow.isDestroyed()) {
    linkingWindow.focus();
    return;
  }
  linkingWindow = createLinkingWindow();
  linkingWindow.on('closed', () => { linkingWindow = null; });
}

async function enterTrayMode(): Promise<void> {
  app.dock?.hide();

  setupTray({
    onShowQrCode: showLinkingWindow,
    onToggleSleepBlocker(enabled) {
      if (enabled) {
        sleepBlockerId = powerSaveBlocker.start('prevent-app-suspension');
        console.log('[sleep] sleep blocker started, id:', sleepBlockerId);
      } else if (sleepBlockerId !== null) {
        powerSaveBlocker.stop(sleepBlockerId);
        console.log('[sleep] sleep blocker stopped');
        sleepBlockerId = null;
      }
    },
    onQuit() {
      if (sleepBlockerId !== null) { powerSaveBlocker.stop(sleepBlockerId); sleepBlockerId = null; }
      ptyManager.killAll();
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

  const apiBase = process.env.PONTE_API_URL ?? (app.isPackaged ? 'https://api.ponteapp.io' : 'http://localhost:3001');
  console.log('[ws] connecting to API base:', apiBase);
  const apiWsUrl = apiBase.replace(/^http/, 'ws');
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

  powerMonitor.on('suspend', () => {
    console.log('[power] suspend — notifying mobile');
    sendToApi({ type: 'WorkstationHibernating', workstationId });
  });
  powerMonitor.on('resume', () => {
    console.log('[power] resume — reconnecting to API');
    reconnectNow();
  });

  onApiMessage(async (msg) => {
    if (msg.type === 'NavigateRequest') {
      const { path, forceRefresh } = msg as NavigateRequestMessage;
      try {
        const items = await ptyManager.navigateTo(path, forceRefresh ?? false);
        sendToApi({ type: 'DirectoryListing', path, items });
      } catch (err) {
        console.error(`[pty] navigateTo ${path} failed:`, err);
      }
    } else if (msg.type === 'FileReadRequest') {
      const { path: filePath, requestId } = msg as FileReadRequestMessage;
      try {
        const stat = await fsPromises.stat(filePath);
        if (stat.size > FILE_MAX_BYTES) {
          const mb = Math.round(stat.size / 1024 / 1024);
          sendToApi({
            type: 'FileData',
            path: filePath,
            content: '',
            mimeType: '',
            requestId,
            error: `File too large (${mb} MB). Maximum is 20 MB.`,
          });
          return;
        }
        const buf = await fsPromises.readFile(filePath);
        sendToApi({
          type: 'FileData',
          path: filePath,
          content: buf.toString('base64'),
          mimeType: mimeTypeFor(filePath),
          requestId,
        });
      } catch (err) {
        sendToApi({
          type: 'FileData',
          path: filePath,
          content: '',
          mimeType: '',
          requestId,
          error: String(err),
        });
      }
    } else if (msg.type === 'DeleteRequest') {
      const { path: filePath } = msg as DeleteRequestMessage;
      try {
        await fsPromises.unlink(filePath);
        ptyManager.clearCacheForDirectory(nodePath.dirname(filePath));
        sendToApi({ type: 'DeleteResult', path: filePath, success: true });
      } catch (err) {
        sendToApi({ type: 'DeleteResult', path: filePath, success: false, error: String(err) });
      }
    } else if (msg.type === 'TerminalSessionStart') {
      const { sessionId, cwd, cols, rows } = msg as TerminalSessionStartMessage;
      ptyManager.startTerminal(
        sessionId,
        cwd,
        cols,
        rows,
        (data) => sendToApi({ type: 'TerminalOutput', sessionId, data }),
        (exitCode) => sendToApi({ type: 'TerminalSessionEnd', sessionId, exitCode }),
      );
    } else if (msg.type === 'TerminalInput') {
      const { sessionId, data } = msg as TerminalInputMessage;
      ptyManager.writeToTerminal(sessionId, data);
    } else if (msg.type === 'TerminalResize') {
      const { sessionId, cols, rows } = msg as TerminalResizeMessage;
      ptyManager.resizeTerminal(sessionId, cols, rows);
    } else if (msg.type === 'TerminalSessionStop') {
      const { sessionId } = msg as TerminalSessionStopMessage;
      ptyManager.killTerminal(sessionId);
    } else if (msg.type === 'EditorSessionStart') {
      const { sessionId, path: filePath, cols, rows } = msg as EditorSessionStartMessage;
      ptyManager.startEditor(
        sessionId,
        filePath,
        cols,
        rows,
        (data) => sendToApi({ type: 'TerminalOutput', sessionId, data }),
        (exitCode, error) => sendToApi({ type: 'EditorSessionEnd', sessionId, exitCode, error }),
      );
    } else if (msg.type === 'WorkstationInfoRequest') {
      sendToApi({ type: 'WorkstationInfo', ...getSystemInfo(HOME) });
    } else if (msg.type === 'PairingRequest') {
      clearPairing();
      pendingPairingCode = String(randomInt(100000, 1000000)).padStart(6, '0');
      showLinkingWindow();
      sendLinkState({ type: 'code', code: pendingPairingCode });
      pairingTimer = setTimeout(() => {
        clearPairing();
        sendLinkState({ type: 'qr' });
        sendToApi({ type: 'PairingResult', accepted: false });
      }, PAIRING_TIMEOUT_MS);
      sendToApi({ type: 'PairingChallenge' });
    } else if (msg.type === 'PairingCodeSubmit') {
      const { code } = msg as PairingCodeSubmitMessage;
      if (pendingPairingCode && code === pendingPairingCode) {
        clearPairing();
        sendLinkState({ type: 'success' });
        setTimeout(() => {
          if (linkingWindow && !linkingWindow.isDestroyed()) linkingWindow.close();
        }, 1500);
        sendToApi({ type: 'PairingResult', accepted: true, homeDirectory: HOME, workstationName: os.hostname() });
      } else {
        sendToApi({ type: 'PairingResult', accepted: false });
      }
    }
  });

  try {
    const items = await ptyManager.listDirectory(HOME);
    console.log(`[pty] listed ${items.length} items in ${HOME}`);
    sendToApi({ type: 'DirectoryListing', path: HOME, items });
  } catch (err) {
    console.error('[pty] initial listing failed:', err);
  }
}

app.whenReady().then(async () => {
  ipcMain.handle('qrcode:get', async () => {
    const workstationId = getWorkstationId();
    if (!workstationId) return null;
    const [dataUrl, linkCode] = await Promise.all([
      generateQrDataUrl(workstationId),
      createLinkCode(workstationId),
    ]);
    return { dataUrl, workstationId, name: os.hostname(), linkCode };
  });

  try {
    await registerWorkstation();
  } catch (err) {
    console.error('[workstation] registration failed:', err);
  }

  await enterTrayMode();
});

app.on('window-all-closed', () => {
  // intentionally empty — the process lives in the tray
});

app.on('before-quit', () => {
  ptyManager.killAll();
});
