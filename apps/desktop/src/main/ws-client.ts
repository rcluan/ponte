import type { PonteMessage } from '@ponte/shared';

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

let socket: WebSocket | null = null;
let currentUrl: string | null = null;
let currentOnOpen: (() => void) | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
let intentionalDisconnect = false;

type MessageHandler = (msg: PonteMessage) => void;
const handlers: MessageHandler[] = [];

export function onApiMessage(handler: MessageHandler): void {
  handlers.push(handler);
}

export function connectToApi(url: string, onOpen?: () => void): void {
  currentUrl = url;
  currentOnOpen = onOpen;
  intentionalDisconnect = false;
  reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  open();
}

function open(): void {
  if (!currentUrl) return;
  const ws = new WebSocket(currentUrl);
  socket = ws;

  // Guard against stale events from a socket that's no longer current —
  // e.g. 'close' arriving after 'error' already triggered a reconnect.
  const handleDisconnect = () => {
    if (socket !== ws) return;
    socket = null;
    scheduleReconnect();
  };

  ws.onopen = () => {
    if (socket !== ws) return;
    console.log('[ws] connected to API');
    reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
    currentOnOpen?.();
  };

  ws.onmessage = (event) => {
    if (socket !== ws) return;
    try {
      const msg = JSON.parse(event.data as string) as PonteMessage;
      for (const h of handlers) h(msg);
    } catch (err) {
      console.error('[ws] failed to parse message:', err);
    }
  };

  ws.onclose = () => {
    console.log('[ws] disconnected from API');
    handleDisconnect();
  };

  // An abrupt disconnect (e.g. the API process dying) may fire 'error'
  // without ever firing 'close', so treat it as a disconnect too.
  ws.onerror = (err) => {
    console.error('[ws] error:', err);
    try {
      ws.close();
    } catch {
      // already closed
    }
    handleDisconnect();
  };
}

function scheduleReconnect(): void {
  if (intentionalDisconnect || reconnectTimer) return;
  console.log(`[ws] reconnecting to API in ${reconnectDelay}ms`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    open();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
}

export function sendToApi(msg: PonteMessage): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    console.warn('[ws] not connected — dropping message:', msg.type);
    return;
  }
  socket.send(JSON.stringify(msg));
}

export function disconnectFromApi(): void {
  intentionalDisconnect = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  socket?.close();
  socket = null;
}

// Force an immediate reconnect, bypassing any pending backoff timer. Used
// after the OS resumes from sleep — timers don't fire while suspended, so the
// existing reconnect-with-backoff may not have noticed the dropped connection.
export function reconnectNow(): void {
  if (intentionalDisconnect) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
  socket?.close();
  socket = null;
  open();
}
