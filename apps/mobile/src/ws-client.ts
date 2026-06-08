import type { PonteMessage } from '@ponte/shared';

export type ConnStatus = 'connecting' | 'connected' | 'disconnected';

type MessageListener = (msg: PonteMessage) => void;
type StatusListener = (status: ConnStatus) => void;

let socket: WebSocket | null = null;
let currentStatus: ConnStatus = 'disconnected';
const messageListeners: MessageListener[] = [];
const statusListeners: StatusListener[] = [];

function notifyStatus(status: ConnStatus): void {
  currentStatus = status;
  statusListeners.forEach((l) => l(status));
}

export function getStatus(): ConnStatus {
  return currentStatus;
}

function remove<T>(arr: T[], item: T): void {
  const idx = arr.indexOf(item);
  if (idx >= 0) arr.splice(idx, 1);
}

export function connect(api: string, workstationId: string): void {
  if (socket) socket.close();

  const wsBase = api.replace(/^http/, 'ws');
  const url = `${wsBase}/ws?clientType=mobile&workstationId=${encodeURIComponent(workstationId)}`;

  notifyStatus('connecting');
  socket = new WebSocket(url);

  socket.onopen = () => notifyStatus('connected');

  socket.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data as string) as PonteMessage;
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
