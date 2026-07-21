import { app, safeStorage } from 'electron';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import QRCode from 'qrcode';
import { generateKeyPair } from './crypto.js';

interface WorkstationFile {
  localId: string;
  workstationId?: string;
  identityPublicKey?: string;
  identityPrivateKey?: string;
  identityKeyEncrypted?: boolean;
}

const WORKSTATION_FILE = path.join(app.getPath('userData'), 'workstation.json');

function readFile(): WorkstationFile {
  try {
    return JSON.parse(fs.readFileSync(WORKSTATION_FILE, 'utf-8')) as WorkstationFile;
  } catch {
    return { localId: randomUUID() };
  }
}

function writeFile(data: WorkstationFile): void {
  fs.mkdirSync(path.dirname(WORKSTATION_FILE), { recursive: true });
  fs.writeFileSync(WORKSTATION_FILE, JSON.stringify(data), 'utf-8');
}

export function getLocalId(): string {
  const data = readFile();
  if (!data.localId) {
    data.localId = randomUUID();
    writeFile(data);
  }
  return data.localId;
}

export function getWorkstationId(): string | null {
  return readFile().workstationId ?? null;
}

function saveWorkstationId(id: string): void {
  const data = readFile();
  data.workstationId = id;
  writeFile(data);
}

export function getIpAddress(): string | null {
  const ifaces = os.networkInterfaces();
  for (const addrs of Object.values(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (!addr.internal && addr.family === 'IPv4') return addr.address;
    }
  }
  return null;
}

export async function registerWorkstation(): Promise<string> {
  const base = process.env.PONTE_API_URL ?? (app.isPackaged ? 'https://api.ponteapp.io' : null);

  if (!base) {
    // Local dev with no API server — use a stable local ID so the tray still works offline
    const id = getLocalId();
    saveWorkstationId(id);
    return id;
  }
  const res = await fetch(`${base}/workstations/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      localId: getLocalId(),
      ipAddress: getIpAddress(),
      hostname: os.hostname(),
      os: process.platform,
    }),
  });

  if (!res.ok) throw new Error(`Workstation registration failed: ${res.status}`);

  const { workstationId } = (await res.json()) as { workstationId: string };
  saveWorkstationId(workstationId);
  return workstationId;
}

export function getIdentitySecretKey(): Uint8Array {
  const data = readFile();
  if (data.identityPrivateKey) {
    if (data.identityKeyEncrypted && safeStorage.isEncryptionAvailable()) {
      const encrypted = Buffer.from(data.identityPrivateKey, 'base64');
      const decrypted = safeStorage.decryptString(encrypted);
      return new Uint8Array(Buffer.from(decrypted, 'base64'));
    }
    return new Uint8Array(Buffer.from(data.identityPrivateKey, 'base64'));
  }

  // First run — generate identity key pair (reuse same data to avoid re-reading)
  const { publicKeyBase64, secretKey } = generateKeyPair();

  let storedPrivate: string;
  let encrypted = false;
  if (safeStorage.isEncryptionAvailable()) {
    const encBuf = safeStorage.encryptString(Buffer.from(secretKey).toString('base64'));
    storedPrivate = encBuf.toString('base64');
    encrypted = true;
  } else {
    storedPrivate = Buffer.from(secretKey).toString('base64');
  }

  data.identityPublicKey = publicKeyBase64;
  data.identityPrivateKey = storedPrivate;
  data.identityKeyEncrypted = encrypted;
  writeFile(data);

  return secretKey;
}

export function getIdentityPublicKey(): string {
  const data = readFile();
  if (data.identityPublicKey) return data.identityPublicKey;
  // Trigger generation and return the stored value
  getIdentitySecretKey();
  return readFile().identityPublicKey!;
}

export async function createLinkCode(workstationId: string): Promise<string | null> {
  const ip = getIpAddress() ?? 'localhost';
  const api = process.env.PONTE_API_URL ?? (app.isPackaged ? 'https://api.ponteapp.io' : 'http://localhost:3001');
  const publicKey = getIdentityPublicKey();
  try {
    const res = await fetch(`${api}/link-codes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workstationId, publicKey, api }),
    });
    if (!res.ok) return null;
    const { code } = (await res.json()) as { code: string };
    return code ?? null;
  } catch {
    return null;
  }
}

export async function generateQrDataUrl(workstationId: string): Promise<string> {
  const ip = getIpAddress() ?? 'localhost';
  const api = process.env.PONTE_API_URL ?? (app.isPackaged ? 'https://api.ponteapp.io' : 'http://localhost:3001');
  const publicKey = getIdentityPublicKey();
  const payload = JSON.stringify({ workstationId, api, publicKey });
  return QRCode.toDataURL(payload, { width: 280, margin: 2 });
}
