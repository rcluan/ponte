import type { PonteMessage } from '@ponte/shared';

export type ConnStatus = 'connecting' | 'connected' | 'disconnected';

type MessageListener = (msg: PonteMessage) => void;
type StatusListener = (status: ConnStatus) => void;
type HibernatingListener = (hibernating: boolean) => void;

let socket: WebSocket | null = null;
let currentStatus: ConnStatus = 'disconnected';
let isHibernating = false;
// Incremented each time we intentionally switch workstations. Browser reads
// this on focus to decide whether to reset its navigation/file state.
let _connectionVersion = 0;
const messageListeners: MessageListener[] = [];
const statusListeners: StatusListener[] = [];
const hibernatingListeners: HibernatingListener[] = [];

function notifyStatus(status: ConnStatus): void {
  currentStatus = status;
  statusListeners.forEach((l) => l(status));
}

function notifyHibernating(value: boolean): void {
  isHibernating = value;
  hibernatingListeners.forEach((l) => l(value));
}

export function getStatus(): ConnStatus {
  return currentStatus;
}

export function getHibernating(): boolean {
  return isHibernating;
}

export function getVersion(): number {
  return _connectionVersion;
}

export function bumpVersion(): void {
  _connectionVersion++;
}

function remove<T>(arr: T[], item: T): void {
  const idx = arr.indexOf(item);
  if (idx >= 0) arr.splice(idx, 1);
}

export function connect(api: string, workstationId: string): void {
  if (socket) socket.close();

  isHibernating = false;

  const wsBase = api.replace(/^http/, 'ws');
  const url = `${wsBase}/ws?clientType=mobile&workstationId=${encodeURIComponent(workstationId)}`;

  notifyStatus('connecting');
  socket = new WebSocket(url);

  socket.onopen = () => notifyStatus('connected');

  socket.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data as string) as PonteMessage;

      // Intercept hibernate/wake signals before broadcasting to subscribers.
      if (msg.type === 'WorkstationHibernating') {
        notifyHibernating(true);
        return;
      }
      // Clear hibernate flag on successful activity (machine is awake again).
      // WorkstationDisconnected is intentionally NOT here — the relay sends it
      // when the workstation socket drops, which also happens during sleep. We
      // want to keep showing "sleeping" until the machine actually comes back.
      if (msg.type === 'WorkstationConnected' || msg.type === 'DirectoryListing') {
        if (isHibernating) notifyHibernating(false);
      }

      messageListeners.forEach((l) => l(msg));
    } catch {}
  };

  socket.onclose = () => {
    socket = null;
    notifyStatus('disconnected');
  };

  socket.onerror = () => {
    socket = null;
    notifyStatus('disconnected');
  };
}

export function send(msg: PonteMessage): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

export function disconnect(): void {
  socket?.close();
  socket = null;
}

export function onMessage(listener: MessageListener): () => void {
  messageListeners.push(listener);
  return () => remove(messageListeners, listener);
}

export function onStatus(listener: StatusListener): () => void {
  statusListeners.push(listener);
  return () => remove(statusListeners, listener);
}

export function onHibernating(listener: HibernatingListener): () => void {
  hibernatingListeners.push(listener);
  return () => remove(hibernatingListeners, listener);
}
