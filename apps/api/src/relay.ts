import type { FastifyInstance } from 'fastify';
import type { WebSocket } from '@fastify/websocket';
import type { PonteMessage } from '@ponte/shared';
import {
  connectWorkstation,
  disconnectWorkstation,
  connectMobile,
  disconnectMobile,
  getWorkstationSocket,
  getMobileSockets,
  resolvePendingFileRequest,
} from './store.js';
import type { FileDataMessage } from '@ponte/shared';

function send(socket: WebSocket, msg: PonteMessage): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

function broadcast(sockets: Set<WebSocket>, msg: PonteMessage): void {
  for (const socket of sockets) {
    send(socket, msg);
  }
}

function parseMessage(raw: Buffer): PonteMessage | null {
  try {
    return JSON.parse(raw.toString()) as PonteMessage;
  } catch {
    return null;
  }
}

export async function registerRelay(app: FastifyInstance): Promise<void> {
  await app.register(async (instance) => {
    instance.get<{
      Querystring: { clientType?: string; workstationId?: string };
    }>('/ws', { websocket: true }, (socket, req) => {
      const { clientType, workstationId } = req.query;

      if (!clientType || !workstationId) {
        socket.close(1008, 'clientType and workstationId query params are required');
        return;
      }

      if (clientType === 'workstation') {
        handleWorkstation(socket, workstationId, app);
      } else if (clientType === 'mobile') {
        handleMobile(socket, workstationId, app);
      } else {
        socket.close(1008, `Unknown clientType: ${clientType}`);
      }
    });
  });
}

function handleWorkstation(
  socket: WebSocket,
  workstationId: string,
  app: FastifyInstance,
): void {
  app.log.info({ workstationId }, 'workstation connected');
  connectWorkstation(workstationId, socket);

  socket.on('message', (raw: Buffer) => {
    const msg = parseMessage(raw);
    if (!msg) {
      app.log.warn({ workstationId }, 'invalid JSON from workstation');
      return;
    }
    // FileData is a response to a pending HTTP file-read request — resolve it, don't broadcast
    if (msg.type === 'FileData') {
      resolvePendingFileRequest(msg as FileDataMessage);
      return;
    }
    app.log.debug({ type: msg.type, workstationId }, 'workstation → mobile');
    broadcast(getMobileSockets(workstationId), msg);
  });

  socket.on('close', () => {
    app.log.info({ workstationId }, 'workstation disconnected');
    disconnectWorkstation(workstationId);
    // Notify all connected mobile clients that the workstation went offline
    broadcast(getMobileSockets(workstationId), {
      type: 'WorkstationDisconnected',
      workstationId,
    });
  });
}

function handleMobile(socket: WebSocket, workstationId: string, app: FastifyInstance): void {
  app.log.info({ workstationId }, 'mobile connected');
  connectMobile(workstationId, socket);

  socket.on('message', (raw: Buffer) => {
    const msg = parseMessage(raw);
    if (!msg) {
      app.log.warn({ workstationId }, 'invalid JSON from mobile');
      return;
    }

    const workstationSocket = getWorkstationSocket(workstationId);
    if (!workstationSocket) {
      app.log.warn({ workstationId }, 'workstation not connected — dropping message');
      return;
    }

    app.log.debug({ type: msg.type, workstationId }, 'mobile → workstation');
    send(workstationSocket, msg);
  });

  socket.on('close', () => {
    app.log.info({ workstationId }, 'mobile disconnected');
    disconnectMobile(workstationId, socket);
  });
}
