import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('ponte', {
  login: (email: string, password: string) =>
    ipcRenderer.invoke('auth:login', email, password) as Promise<
      { ok: true; token: string } | { ok: false; error: string }
    >,

  getQrCode: () =>
    ipcRenderer.invoke('qrcode:get') as Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
    } | null>,

  getPairingCode: () =>
    ipcRenderer.invoke('pairing:get') as Promise<string | null>,
});
