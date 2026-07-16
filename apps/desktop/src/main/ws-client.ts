import type { PonteMessage, HandshakeInitMessage, EncryptedMessage } from '@ponte/shared';
import { processHandshakeInit, encryptMessage, decryptMessage } from './crypto.js';
import { getIdentitySecretKey } from './workstation.js';

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

let socket: WebSocket | null = null;
let currentUrl: string | null = null;
let currentOnOpen: (() => void) | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
let intentionalDisconnect = false;
let sessionKey: Uint8Array | null = null;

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

function sendRaw(data: string): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(data);
}

function open(): void {
  if (!currentUrl) return;
  const ws = new WebSocket(currentUrl);
  socket = ws;

  const handleDisconnect = () => {
    if (socket !== ws) return;
    socket = null;
    sessionKey = null;
    scheduleReconnect();
  };

  ws.onopen = () => {
    if (socket !== ws) return;
    console.log('[ws] connected to API');
    reconnectDelay = INITIAL_RECONNECT_DELAY_MS;
    sessionKey = null; // fresh connection, wait for new handshake
    currentOnOpen?.();
  };

  ws.onmessage = (event) => {
    if (socket !== ws) return;
    let msg: PonteMessage;
    try {
      msg = JSON.parse(event.data as string) as PonteMessage;
    } catch (err) {
      console.error('[ws] failed to parse message:', err);
      return;
    }

    if (msg.type === 'HandshakeInit') {
      const init = msg as HandshakeInitMessage;
      try {
        const identitySecretKey = getIdentitySecretKey();
        const { ephemeralPublicKeyBase64, sessionKey: newKey } = processHandshakeInit(
          identitySecretKey,
          init.ephemeralPublicKey,
        );
        sessionKey = newKey;
        sendRaw(JSON.stringify({ type: 'HandshakeAck', ephemeralPublicKey: ephemeralPublicKeyBase64 }));
        console.log('[ws] E2E handshake complete');
      } catch (err) {
        console.error('[ws] handshake failed:', err);
      }
      return;
    }

    if (msg.type === 'EncryptedMessage') {
      const enc = msg as EncryptedMessage;
      if (!sessionKey) {
        console.warn('[ws] received EncryptedMessage but no session key — dropping');
        return;
      }
      const plaintext = decryptMessage(sessionKey, enc.nonce, enc.ciphertext);
      if (!plaintext) {
        console.warn('[ws] decryption failed — dropping message');
        return;
      }
      try {
        const inner = JSON.parse(plaintext) as PonteMessage;
        for (const h of handlers) h(inner);
      } catch (err) {
        console.error('[ws] failed to parse decrypted message:', err);
      }
      return;
    }

    // Plaintext messages (WorkstationConnected, WorkstationDisconnected, etc.)
    for (const h of handlers) h(msg);
  };

  ws.onclose = () => {
    console.log('[ws] disconnected from API');
    handleDisconnect();
  };

  ws.onerror = (err) => {
    console.error('[ws] error:', err);
    try { ws.close(); } catch { /* already closed */ }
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
  if (sessionKey) {
    const { nonce, ciphertext } = encryptMessage(sessionKey, JSON.stringify(msg));
    sendRaw(JSON.stringify({ type: 'EncryptedMessage', nonce, ciphertext }));
  } else {
    sendRaw(JSON.stringify(msg));
  }
}

export function disconnectFromApi(): void {
  intentionalDisconnect = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  socket?.close();
  socket = null;
  sessionKey = null;
}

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
