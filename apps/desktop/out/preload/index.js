"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("ponte", {
  login: (email, password) => electron.ipcRenderer.invoke("auth:login", email, password),
  getQrCode: () => electron.ipcRenderer.invoke("qrcode:get"),
  getPairingCode: () => electron.ipcRenderer.invoke("pairing:get")
});
