import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('ponte', {
  getQrCode: () =>
    ipcRenderer.invoke('qrcode:get') as Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
    } | null>,

  onLinkState: (cb: (payload: { type: string; code?: string }) => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { type: string; code?: string }) =>
      cb(payload);
    ipcRenderer.on('link:state', handler);
    return () => ipcRenderer.removeListener('link:state', handler);
  },
});
