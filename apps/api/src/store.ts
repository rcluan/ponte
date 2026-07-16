import type { WebSocket } from '@fastify/websocket';
import type { FileDataMessage } from '@ponte/shared';
import db from './db.js';

interface WorkstationRow {
  workstationId: string;
  localId: string;
  hostname: string;
  os: string;
  ipAddress: string | null;
  registeredAt: number;
  lastSeenAt: number;
}

const upsertWorkstationStmt = db.prepare(`
  INSERT INTO workstations (workstationId, localId, hostname, os, ipAddress, registeredAt, lastSeenAt)
  VALUES (@workstationId, @localId, @hostname, @os, @ipAddress, @registeredAt, @lastSeenAt)
  ON CONFLICT(localId) DO UPDATE SET
    hostname     = excluded.hostname,
    os           = excluded.os,
    ipAddress    = excluded.ipAddress,
    lastSeenAt   = excluded.lastSeenAt
`);

const getByLocalId = db.prepare(`SELECT * FROM workstations WHERE localId = ?`);

// Active WebSocket connections — ephemeral, not persisted
const workstationSockets = new Map<string, WebSocket>();
const mobileSockets = new Map<string, Set<WebSocket>>();

export function upsertWorkstation(data: {
  localId: string;
  hostname: string;
  os: string;
  ipAddress: string | null;
}): string {
  const now = Date.now();
  const existing = getByLocalId.get(data.localId) as WorkstationRow | undefined;
  const workstationId = existing?.workstationId ?? data.localId;
  upsertWorkstationStmt.run({
    workstationId,
    ...data,
    registeredAt: existing?.registeredAt ?? now,
    lastSeenAt: now,
  });
  return workstationId;
}

export function connectWorkstation(workstationId: string, socket: WebSocket): void {
  workstationSockets.set(workstationId, socket);
}

export function disconnectWorkstation(workstationId: string): void {
  workstationSockets.delete(workstationId);
}

export function connectMobile(workstationId: string, socket: WebSocket): void {
  if (!mobileSockets.has(workstationId)) {
    mobileSockets.set(workstationId, new Set());
  }
  mobileSockets.get(workstationId)!.add(socket);
}

export function disconnectMobile(workstationId: string, socket: WebSocket): void {
  mobileSockets.get(workstationId)?.delete(socket);
}

export function getWorkstationSocket(workstationId: string): WebSocket | undefined {
  return workstationSockets.get(workstationId);
}

export function getMobileSockets(workstationId: string): Set<WebSocket> {
  return mobileSockets.get(workstationId) ?? new Set();
}

// ── Link codes ────────────────────────────────────────────────────────────

const insertLinkCode = db.prepare(`
  INSERT OR REPLACE INTO link_codes (code, workstationId, publicKey, api, expiresAt)
  VALUES (@code, @workstationId, @publicKey, @api, @expiresAt)
`);

const selectLinkCode = db.prepare(
  `SELECT workstationId, publicKey, api FROM link_codes WHERE code = ? AND expiresAt > ?`,
);

const deleteLinkCodeStmt = db.prepare(`DELETE FROM link_codes WHERE code = ?`);

db.prepare(`DELETE FROM link_codes WHERE expiresAt <= ?`).run(Date.now());

export function createLinkCode(data: {
  code: string;
  workstationId: string;
  publicKey: string;
  api: string;
  expiresAt: number;
}): void {
  insertLinkCode.run(data);
}

export function getLinkCode(code: string): { workstationId: string; publicKey: string; api: string } | null {
  return (selectLinkCode.get(code.toUpperCase(), Date.now()) as { workstationId: string; publicKey: string; api: string } | undefined) ?? null;
}

export function deleteLinkCode(code: string): void {
  deleteLinkCodeStmt.run(code.toUpperCase());
}

// ── Pending file-read requests (HTTP→WS bridge) ───────────────────────────

type PendingFileRequest = {
  resolve: (msg: FileDataMessage) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const pendingFileRequests = new Map<string, PendingFileRequest>();

export function addPendingFileRequest(requestId: string, req: PendingFileRequest): void {
  pendingFileRequests.set(requestId, req);
}

export function removePendingFileRequest(requestId: string): void {
  pendingFileRequests.delete(requestId);
}

export function resolvePendingFileRequest(msg: FileDataMessage): void {
  const pending = pendingFileRequests.get(msg.requestId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingFileRequests.delete(msg.requestId);
  if (msg.error) {
    pending.reject(new Error(msg.error));
  } else {
    pending.resolve(msg);
  }
}
