import type { WebSocket } from '@fastify/websocket';
import type { FileDataMessage } from '@ponte/shared';

// Registered workstations (persisted across WS reconnects)
interface WorkstationRecord {
  workstationId: string;
  localId: string;
  hostname: string;
  os: string;
  ipAddress: string | null;
}

const registeredWorkstations = new Map<string, WorkstationRecord>(); // workstationId → record
const localIdIndex = new Map<string, string>(); // localId → workstationId

// Active WebSocket connections
const workstationSockets = new Map<string, WebSocket>(); // workstationId → socket
const mobileSockets = new Map<string, Set<WebSocket>>(); // workstationId → set of mobile sockets

export function upsertWorkstation(data: {
  localId: string;
  hostname: string;
  os: string;
  ipAddress: string | null;
}): string {
  let workstationId = localIdIndex.get(data.localId);
  if (!workstationId) {
    workstationId = data.localId; // localId is used as workstationId — idempotent by design
    localIdIndex.set(data.localId, workstationId);
  }
  registeredWorkstations.set(workstationId, { workstationId, ...data });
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
