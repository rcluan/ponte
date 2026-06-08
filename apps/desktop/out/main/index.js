"use strict";
const electron = require("electron");
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const QRCode = require("qrcode");
const pty = require("node-pty");
function buildPreferences() {
  return {
    preload: path.join(__dirname, "../preload/index.js"),
    contextIsolation: true,
    nodeIntegration: false
  };
}
function createAuthWindow() {
  const win = new electron.BrowserWindow({
    width: 420,
    height: 540,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Ponte",
    webPreferences: buildPreferences()
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    electron.shell.openExternal(url);
    return { action: "deny" };
  });
  if (process.env["NODE_ENV"] === "development" && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    win.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
  return win;
}
function createPairingCodeWindow() {
  const win = new electron.BrowserWindow({
    width: 320,
    height: 260,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Ponte — Pairing Code",
    webPreferences: buildPreferences()
  });
  if (process.env["NODE_ENV"] === "development" && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}/pairing.html`);
  } else {
    win.loadFile(path.join(__dirname, "../renderer/pairing.html"));
  }
  return win;
}
function createQrCodeWindow() {
  const win = new electron.BrowserWindow({
    width: 340,
    height: 420,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Ponte — Link Workstation",
    webPreferences: buildPreferences()
  });
  if (process.env["NODE_ENV"] === "development" && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}/qrcode.html`);
  } else {
    win.loadFile(path.join(__dirname, "../renderer/qrcode.html"));
  }
  return win;
}
const TRAY_ICON_B64 = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGOQIxEwjGoY1TB8NQAA2xdaAfXQglkAAAAASUVORK5CYII=";
let tray = null;
function setupTray(handlers2) {
  const icon = electron.nativeImage.createFromDataURL(`data:image/png;base64,${TRAY_ICON_B64}`);
  tray = new electron.Tray(icon);
  tray.setToolTip("Ponte");
  tray.setContextMenu(
    electron.Menu.buildFromTemplate([
      { label: "Show QR Code", click: handlers2.onShowQrCode },
      { type: "separator" },
      { label: "Sign Out", click: handlers2.onSignOut },
      { type: "separator" },
      { label: "Close", click: handlers2.onClose }
    ])
  );
}
function destroyTray() {
  tray?.destroy();
  tray = null;
}
const AUTH_FILE = path.join(electron.app.getPath("userData"), "auth.json");
let current = null;
function loadPersistedAuth() {
  try {
    const raw = fs.readFileSync(AUTH_FILE, "utf-8");
    current = JSON.parse(raw);
    return current;
  } catch {
    return null;
  }
}
function saveAuth(state) {
  current = state;
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(state), "utf-8");
}
function clearAuth() {
  current = null;
  try {
    fs.unlinkSync(AUTH_FILE);
  } catch {
  }
}
function getToken() {
  return current?.token ?? null;
}
async function loginWithApi(email, _password) {
  if (process.env["NODE_ENV"] === "development") {
    return { ok: true, token: `dev-token-${email}` };
  }
  const base = process.env["PONTE_API_URL"] ?? "http://localhost:3001";
  try {
    const res = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: _password })
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.message ?? "Login failed" };
    }
    const { token } = await res.json();
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
const WORKSTATION_FILE = path.join(electron.app.getPath("userData"), "workstation.json");
function readFile() {
  try {
    return JSON.parse(fs.readFileSync(WORKSTATION_FILE, "utf-8"));
  } catch {
    return { localId: crypto.randomUUID() };
  }
}
function writeFile(data) {
  fs.mkdirSync(path.dirname(WORKSTATION_FILE), { recursive: true });
  fs.writeFileSync(WORKSTATION_FILE, JSON.stringify(data), "utf-8");
}
function getLocalId() {
  const data = readFile();
  if (!data.localId) {
    data.localId = crypto.randomUUID();
    writeFile(data);
  }
  return data.localId;
}
function getWorkstationId() {
  return readFile().workstationId ?? null;
}
function saveWorkstationId(id) {
  const data = readFile();
  data.workstationId = id;
  writeFile(data);
}
function getIpAddress() {
  const ifaces = os.networkInterfaces();
  for (const addrs of Object.values(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (!addr.internal && addr.family === "IPv4") return addr.address;
    }
  }
  return null;
}
async function registerWorkstation(token) {
  if (process.env["NODE_ENV"] === "development") {
    const id = getLocalId();
    saveWorkstationId(id);
    return id;
  }
  const base = process.env["PONTE_API_URL"] ?? "http://localhost:3001";
  const res = await fetch(`${base}/workstations/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      localId: getLocalId(),
      ipAddress: getIpAddress(),
      hostname: os.hostname(),
      os: process.platform
    })
  });
  if (!res.ok) throw new Error(`Workstation registration failed: ${res.status}`);
  const { workstationId } = await res.json();
  saveWorkstationId(workstationId);
  return workstationId;
}
async function generateQrDataUrl(workstationId) {
  const ip = getIpAddress() ?? "localhost";
  const api = process.env["PONTE_API_URL"] ?? `http://${ip}:3001`;
  const payload = JSON.stringify({ workstationId, api });
  return QRCode.toDataURL(payload, { width: 280, margin: 2 });
}
function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").replace(/\x1b\][^\x07]*\x07/g, "").replace(/\r/g, "");
}
class PtyManager {
  navPty = null;
  claudePtys = /* @__PURE__ */ new Map();
  dirCache = /* @__PURE__ */ new Map();
  // key: absolutePath
  currentPath;
  cmdCounter = 0;
  constructor(homeDir) {
    this.currentPath = homeDir;
  }
  // ── Navigation PTY ────────────────────────────────────────────────────────
  startNavPty() {
    const shell = process.env["SHELL"] ?? (process.platform === "win32" ? "powershell.exe" : "/bin/bash");
    this.navPty = pty.spawn(shell, [], {
      name: "xterm-color",
      cols: 200,
      rows: 24,
      cwd: this.currentPath,
      env: process.env
    });
    this.navPty.onExit(({ exitCode }) => {
      console.warn(`[pty] navPty exited (code=${exitCode}), restarting in 1s…`);
      this.navPty = null;
      setTimeout(() => {
        if (!this.navPty) this.startNavPty();
      }, 1e3);
    });
  }
  // Injects a command into the navPty and resolves with its stdout.
  // Uses printf sentinels that appear on their own lines so they are
  // distinguishable from the shell echo of the command text.
  runNavCommand(cmd) {
    if (!this.navPty) {
      console.warn("[pty] navPty was not running, starting now…");
      this.startNavPty();
    }
    const id = ++this.cmdCounter;
    const start = `__PNS${id}__`;
    const end = `__PNE${id}__`;
    return new Promise((resolve, reject) => {
      let rawBuf = "";
      const sub = this.navPty.onData((chunk) => {
        rawBuf += chunk;
        const clean = stripAnsi(rawBuf);
        const startIdx = clean.indexOf(`
${start}
`);
        if (startIdx === -1) return;
        const contentStart = startIdx + start.length + 2;
        const endIdx = clean.indexOf(`
${end}`, contentStart);
        if (endIdx === -1) return;
        sub.dispose();
        resolve(clean.slice(contentStart, endIdx).trim());
      });
      this.navPty.write(
        `printf '\\n${start}\\n' && ${cmd} && printf '\\n${end}\\n'\r`
      );
      const t = setTimeout(() => {
        sub.dispose();
        reject(new Error(`navPty command timed out: ${cmd}`));
      }, 1e4);
      t.unref();
    });
  }
  async listDirectory(dirPath, forceRefresh = false) {
    if (!forceRefresh && this.dirCache.has(dirPath)) {
      return this.dirCache.get(dirPath);
    }
    const output = await this.runNavCommand(`ls -1p "${dirPath}" 2>/dev/null`);
    const items = (output ? output.split("\n").filter(Boolean) : []).map((line) => {
      const isDir = line.endsWith("/");
      const name = isDir ? line.slice(0, -1) : line;
      const absolutePath = path.join(dirPath, name);
      return {
        id: absolutePath,
        name,
        type: isDir ? "dir" : "file",
        absolutePath
      };
    });
    this.dirCache.set(dirPath, items);
    return items;
  }
  // Navigate to a directory and return its listing (cache-aware).
  async navigateTo(dirPath, forceRefresh = false) {
    this.currentPath = dirPath;
    return this.listDirectory(dirPath, forceRefresh);
  }
  clearCache() {
    this.dirCache.clear();
  }
  getCurrentPath() {
    return this.currentPath;
  }
  setCurrentPath(p) {
    this.currentPath = p;
  }
  // ── Claude PTYs (one per project path) ───────────────────────────────────
  getClaudePty(path2) {
    return this.claudePtys.get(path2);
  }
  setClaudePty(path2, p) {
    this.claudePtys.set(path2, p);
  }
  killClaudePty(path2) {
    const p = this.claudePtys.get(path2);
    if (p) {
      try {
        p.kill();
      } catch {
      }
      this.claudePtys.delete(path2);
    }
  }
  activeSessions() {
    return [...this.claudePtys.keys()];
  }
  // ── Lifecycle ─────────────────────────────────────────────────────────────
  killAll() {
    if (this.navPty) {
      try {
        this.navPty.kill();
      } catch {
      }
      this.navPty = null;
    }
    for (const [path2, p] of this.claudePtys) {
      try {
        p.kill();
      } catch {
      }
      this.claudePtys.delete(path2);
    }
  }
}
let socket = null;
const handlers = [];
function onApiMessage(handler) {
  handlers.push(handler);
}
function connectToApi(url, onOpen) {
  socket = new WebSocket(url);
  socket.onopen = () => {
    console.log("[ws] connected to API");
    onOpen?.();
  };
  socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      for (const h of handlers) h(msg);
    } catch (err) {
      console.error("[ws] failed to parse message:", err);
    }
  };
  socket.onclose = () => {
    console.log("[ws] disconnected from API");
    socket = null;
  };
  socket.onerror = (err) => {
    console.error("[ws] error:", err);
  };
}
function sendToApi(msg) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    console.warn("[ws] not connected — dropping message:", msg.type);
    return;
  }
  socket.send(JSON.stringify(msg));
}
function disconnectFromApi() {
  socket?.close();
  socket = null;
}
const HOME = os.homedir();
const ptyManager = new PtyManager(HOME);
let authWindow = null;
let qrWindow = null;
let pairingWindow = null;
let pendingPairingCode = null;
let pairingTimer = null;
const PAIRING_TIMEOUT_MS = 6e4;
function clearPairing() {
  if (pairingTimer) clearTimeout(pairingTimer);
  pairingTimer = null;
  pendingPairingCode = null;
  if (pairingWindow && !pairingWindow.isDestroyed()) pairingWindow.close();
  pairingWindow = null;
}
function showAuthWindow() {
  if (!authWindow || authWindow.isDestroyed()) {
    authWindow = createAuthWindow();
  }
  electron.app.dock?.show();
  authWindow.show();
}
function showQrCodeWindow() {
  if (qrWindow && !qrWindow.isDestroyed()) {
    qrWindow.focus();
    return;
  }
  qrWindow = createQrCodeWindow();
}
async function enterTrayMode() {
  authWindow?.hide();
  electron.app.dock?.hide();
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
      electron.app.quit();
    }
  });
  const workstationId = getWorkstationId();
  if (!workstationId) {
    console.error("[ws] no workstationId — cannot connect to API");
    return;
  }
  const apiWsUrl = (process.env["PONTE_API_URL"] ?? "http://localhost:3001").replace(/^http/, "ws");
  const wsUrl = new URL(`${apiWsUrl}/ws`);
  wsUrl.searchParams.set("clientType", "workstation");
  wsUrl.searchParams.set("workstationId", workstationId);
  connectToApi(wsUrl.toString(), () => {
    sendToApi({
      type: "WorkstationConnected",
      workstationId,
      workstationName: os.hostname(),
      os: process.platform,
      shell: (process.env["SHELL"] ?? "/bin/bash").split("/").pop(),
      homeDirectory: HOME
    });
  });
  onApiMessage(async (msg) => {
    if (msg.type === "NavigateRequest") {
      const { path: path2, forceRefresh } = msg;
      try {
        const items = await ptyManager.navigateTo(path2, forceRefresh ?? false);
        sendToApi({ type: "DirectoryListing", path: path2, items });
      } catch (err) {
        console.error(`[pty] navigateTo ${path2} failed:`, err);
      }
    } else if (msg.type === "PairingRequest") {
      clearPairing();
      pendingPairingCode = String(crypto.randomInt(1e5, 1e6)).padStart(6, "0");
      pairingWindow = createPairingCodeWindow();
      pairingTimer = setTimeout(() => {
        clearPairing();
        sendToApi({ type: "PairingResult", accepted: false });
      }, PAIRING_TIMEOUT_MS);
      sendToApi({ type: "PairingChallenge" });
    } else if (msg.type === "PairingCodeSubmit") {
      const { code } = msg;
      if (pendingPairingCode && code === pendingPairingCode) {
        clearPairing();
        sendToApi({ type: "PairingResult", accepted: true, homeDirectory: HOME });
      } else {
        sendToApi({ type: "PairingResult", accepted: false });
      }
    }
  });
  ptyManager.startNavPty();
  try {
    const items = await ptyManager.listDirectory(HOME);
    console.log(`[pty] listed ${items.length} items in ${HOME}`);
    sendToApi({ type: "DirectoryListing", path: HOME, items });
  } catch (err) {
    console.error("[pty] initial listing failed:", err);
  }
}
electron.app.whenReady().then(async () => {
  electron.ipcMain.handle("pairing:get", () => pendingPairingCode);
  electron.ipcMain.handle("qrcode:get", async () => {
    const workstationId = getWorkstationId();
    if (!workstationId) return null;
    const dataUrl = await generateQrDataUrl(workstationId);
    return { dataUrl, workstationId, name: os.hostname() };
  });
  electron.ipcMain.handle("auth:login", async (_event, email, password) => {
    const result = await loginWithApi(email, password);
    if (result.ok) {
      saveAuth({ token: result.token, email });
      try {
        await registerWorkstation(result.token);
      } catch (err) {
        console.error("[workstation] registration failed:", err);
      }
      await enterTrayMode();
    }
    return result;
  });
  const saved = loadPersistedAuth();
  if (saved) {
    try {
      const token = getToken();
      if (token) await registerWorkstation(token);
    } catch (err) {
      console.error("[workstation] registration failed:", err);
    }
    await enterTrayMode();
  } else {
    showAuthWindow();
  }
});
electron.app.on("window-all-closed", () => {
});
electron.app.on("before-quit", () => {
  ptyManager.killAll();
});
