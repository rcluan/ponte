import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('ponte', {
  getQrCode: () =>
    ipcRenderer.invoke('qrcode:get') as Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
    } | null>,

  getPairingCode: () =>
    ipcRenderer.invoke('pairing:get') as Promise<string | null>,
});
