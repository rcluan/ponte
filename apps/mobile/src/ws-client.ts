import type { PonteMessage, HandshakeAckMessage, EncryptedMessage } from '@ponte/shared';
import { generateEphemeralKeyPair, computeSessionKey, encryptMessage, decryptMessage } from './crypto';
import { getWorkstationIdentityKey } from './storage';


export type ConnStatus = 'connecting' | 'connected' | 'disconnected';

type MessageListener = (msg: PonteMessage) => void;
type StatusListener = (status: ConnStatus) => void;
type HibernatingListener = (hibernating: boolean) => void;

let socket: WebSocket | null = null;
let currentStatus: ConnStatus = 'disconnected';
let isHibernating = false;
let _connectionVersion = 0;

// E2E state
let myEphemeralSecret: Uint8Array | null = null;
let identityKeyPromise: Promise<string | null> | null = null;
// undefined = not yet resolved; null = resolved but no key found
let cachedIdentityKey: string | null | undefined = undefined;
let sessionKey: Uint8Array | null = null;
// When true: no identity key stored (workstation linked before E2E), send plaintext
let plaintextFallback = false;
let pendingMessages: PonteMessage[] = [];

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

export function getStatus(): ConnStatus { return currentStatus; }
export function getHibernating(): boolean { return isHibernating; }
export function getVersion(): number { return _connectionVersion; }
export function bumpVersion(): void { _connectionVersion++; }

function remove<T>(arr: T[], item: T): void {
  const idx = arr.indexOf(item);
  if (idx >= 0) arr.splice(idx, 1);
}

function sendRaw(data: string): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(data);
}

function sendEncrypted(msg: PonteMessage): void {
  if (plaintextFallback) {
    sendRaw(JSON.stringify(msg));
    return;
  }
  if (!sessionKey) {
    pendingMessages.push(msg);
    return;
  }
  const { nonce, ciphertext } = encryptMessage(sessionKey, JSON.stringify(msg));
  sendRaw(JSON.stringify({ type: 'EncryptedMessage', nonce, ciphertext }));
}

function flushPending(): void {
  const queue = pendingMessages;
  pendingMessages = [];
  for (const msg of queue) sendEncrypted(msg);
}

async function startHandshake(): Promise<void> {
  // Resolve identity key before committing to E2E — if absent, stay plaintext
  // and don't send HandshakeInit so the desktop keeps sessionKey=null too.
  if (cachedIdentityKey === undefined) {
    cachedIdentityKey = await (identityKeyPromise ?? Promise.resolve(null));
  }
  if (!cachedIdentityKey) {
    console.warn('[ws] no identity key for workstation — E2E unavailable (re-scan QR to enable)');
    plaintextFallback = true;
    flushPending();
    return;
  }
  const kp = generateEphemeralKeyPair();
  myEphemeralSecret = kp.secretKey;
  sendRaw(JSON.stringify({ type: 'HandshakeInit', ephemeralPublicKey: kp.publicKeyBase64 }));
}

export function connect(api: string, workstationId: string): void {
  if (socket) socket.close();

  isHibernating = false;
  sessionKey = null;
  myEphemeralSecret = null;
  plaintextFallback = false;
  pendingMessages = [];

  cachedIdentityKey = undefined;
  identityKeyPromise = getWorkstationIdentityKey(workstationId);

  const wsBase = api.replace(/^http/, 'ws');
  const url = `${wsBase}/ws?clientType=mobile&workstationId=${encodeURIComponent(workstationId)}`;

  notifyStatus('connecting');
  socket = new WebSocket(url);

  socket.onopen = () => {
    notifyStatus('connected');
    void startHandshake();
  };

  socket.onmessage = (e) => {
    let msg: PonteMessage;
    try {
      msg = JSON.parse(e.data as string) as PonteMessage;
    } catch {
      return;
    }

    if (msg.type === 'HandshakeAck') {
      const ack = msg as HandshakeAckMessage;
      const ephemeral = myEphemeralSecret;
      if (!ephemeral) return;
      myEphemeralSecret = null;
      // cachedIdentityKey is guaranteed resolved: startHandshake awaited it
      // before sending HandshakeInit, so HandshakeAck can't arrive before that.
      if (!cachedIdentityKey) {
        plaintextFallback = true;
        flushPending();
        return;
      }
      sessionKey = computeSessionKey(ephemeral, ack.ephemeralPublicKey, cachedIdentityKey);
      console.log('[ws] E2E session established');
      flushPending();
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
      let inner: PonteMessage;
      try {
        inner = JSON.parse(plaintext) as PonteMessage;
      } catch {
        return;
      }
      dispatchMessage(inner);
      return;
    }

    // WorkstationConnected means the workstation (re-)connected — clear the old session and re-handshake.
    if (msg.type === 'WorkstationConnected') {
      sessionKey = null;
      plaintextFallback = false;
      pendingMessages = [];
      void startHandshake();
    }

    dispatchMessage(msg);
  };

  socket.onclose = () => {
    socket = null;
    sessionKey = null;
    notifyStatus('disconnected');
  };

  socket.onerror = () => {
    socket = null;
    sessionKey = null;
    notifyStatus('disconnected');
  };
}

function dispatchMessage(msg: PonteMessage): void {
  if (msg.type === 'WorkstationHibernating') {
    notifyHibernating(true);
    return;
  }
  if (msg.type === 'WorkstationConnected' || msg.type === 'DirectoryListing') {
    if (isHibernating) notifyHibernating(false);
  }
  messageListeners.forEach((l) => l(msg));
}

export function send(msg: PonteMessage): void {
  sendEncrypted(msg);
}

export function disconnect(): void {
  socket?.close();
  socket = null;
  sessionKey = null;
  plaintextFallback = false;
  pendingMessages = [];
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
