import { randomUUID } from 'crypto';
import type { FastifyInstance } from 'fastify';
import type { FileDataMessage } from '@ponte/shared';
import {
  upsertWorkstation,
  getWorkstationSocket,
  addPendingFileRequest,
  removePendingFileRequest,
} from './store.js';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({ status: 'ok' }));

  // Auth skeleton — TODO: validate credentials and issue real JWT
  app.post<{ Body: { email: string; password: string } }>(
    '/auth/login',
    async (_req, _reply) => {
      return { token: 'dev-token' };
    },
  );

  // Reconnect check — returns whether a fresh pairing code is required
  app.post<{
    Body: { workstationId: string; lastConnectedAt: number };
  }>('/workstations/reconnect', async (req, reply) => {
    const { workstationId, lastConnectedAt } = req.body;
    if (!workstationId || lastConnectedAt == null) {
      reply.code(400);
      return { error: 'workstationId and lastConnectedAt are required' };
    }
    const TEN_MINUTES = 10 * 60 * 1000;
    const requiresPairing = Date.now() - lastConnectedAt > TEN_MINUTES;
    return { requiresPairing };
  });

  // File download — streams a workstation file to mobile via a WS bridge
  app.get<{
    Params: { workstationId: string };
    Querystring: { path: string };
  }>('/workstations/:workstationId/files', async (req, reply) => {
    const { workstationId } = req.params;
    const { path: filePath } = req.query;

    if (!filePath) {
      reply.code(400);
      return { error: 'path query parameter is required' };
    }

    const socket = getWorkstationSocket(workstationId);
    if (!socket) {
      reply.code(503);
      return { error: 'workstation not connected' };
    }

    const requestId = randomUUID();

    try {
      const fileData = await new Promise<FileDataMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          removePendingFileRequest(requestId);
          reject(new Error('File read timed out after 30s'));
        }, 30_000);
        addPendingFileRequest(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ type: 'FileReadRequest', path: filePath, requestId }));
      });

      const buf = Buffer.from(fileData.content, 'base64');
      const filename = filePath.split('/').pop() ?? 'file';
      reply.header('Content-Type', fileData.mimeType);
      reply.header('Content-Length', buf.length);
      reply.header('Content-Disposition', `inline; filename="${encodeURIComponent(filename)}"`);
      return reply.send(buf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reply.code(500);
      return { error: msg };
    }
  });

  // Workstation registration — idempotent by localId
  // TODO: require Authorization header with valid token
  app.post<{
    Body: { localId: string; hostname: string; os: string; ipAddress?: string };
  }>('/workstations/register', async (req, reply) => {
    const { localId, hostname, os, ipAddress } = req.body;
    if (!localId || !hostname || !os) {
      reply.code(400);
      return { error: 'localId, hostname, and os are required' };
    }
    const workstationId = upsertWorkstation({
      localId,
      hostname,
      os,
      ipAddress: ipAddress ?? null,
    });
    return { workstationId };
  });
}
