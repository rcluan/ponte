import type { PonteMessage } from '@ponte/shared';

let socket: WebSocket | null = null;

type MessageHandler = (msg: PonteMessage) => void;
const handlers: MessageHandler[] = [];

export function onApiMessage(handler: MessageHandler): void {
  handlers.push(handler);
}

export function connectToApi(url: string, onOpen?: () => void): void {
  socket = new WebSocket(url);

  socket.onopen = () => {
    console.log('[ws] connected to API');
    onOpen?.();
  };

  socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data as string) as PonteMessage;
      for (const h of handlers) h(msg);
    } catch (err) {
      console.error('[ws] failed to parse message:', err);
    }
  };

  socket.onclose = () => {
    console.log('[ws] disconnected from API');
    socket = null;
  };

  socket.onerror = (err) => {
    console.error('[ws] error:', err);
  };
}

export function sendToApi(msg: PonteMessage): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    console.warn('[ws] not connected — dropping message:', msg.type);
    return;
  }
  socket.send(JSON.stringify(msg));
}

export function disconnectFromApi(): void {
  socket?.close();
  socket = null;
}
