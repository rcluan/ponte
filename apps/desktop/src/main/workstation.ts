import { app } from 'electron';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import QRCode from 'qrcode';

interface WorkstationFile {
  localId: string;
  workstationId?: string;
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

// Stable UUID that persists across sign-outs and reboots.
// Generated once on first run, never regenerated.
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

export async function registerWorkstation(token: string): Promise<string> {
  if (process.env['NODE_ENV'] === 'development') {
    const id = getLocalId();
    saveWorkstationId(id);
    return id;
  }

  const base = process.env['PONTE_API_URL'] ?? 'http://localhost:3001';
  const res = await fetch(`${base}/workstations/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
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

export async function generateQrDataUrl(workstationId: string): Promise<string> {
  const ip = getIpAddress() ?? 'localhost';
  const api = process.env['PONTE_API_URL'] ?? `http://${ip}:3001`;
  const payload = JSON.stringify({ workstationId, api });
  return QRCode.toDataURL(payload, { width: 280, margin: 2 });
}
