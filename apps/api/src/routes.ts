import { randomUUID, randomBytes } from 'crypto';
import type { FastifyInstance } from 'fastify';
import type { FileDataMessage } from '@ponte/shared';
import {
  upsertWorkstation,
  getWorkstationSocket,
  addPendingFileRequest,
  removePendingFileRequest,
  createLinkCode,
  getLinkCode,
} from './store.js';
import { registerUser, loginUser, getUserByToken } from './users.js';

function extractToken(header: string | undefined): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7);
}

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({ status: 'ok' }));

  app.post<{ Body: { email: string; password: string } }>(
    '/auth/register',
    async (req, reply) => {
      const { email, password } = req.body;
      if (!email || !password) {
        reply.code(400);
        return { error: 'email and password are required' };
      }
      if (password.length < 8) {
        reply.code(400);
        return { error: 'Password must be at least 8 characters' };
      }
      const result = registerUser(email, password);
      if (!result.ok) {
        reply.code(409);
        return { error: result.error };
      }
      return { token: result.token };
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    '/auth/login',
    async (req, reply) => {
      const { email, password } = req.body;
      if (!email || !password) {
        reply.code(400);
        return { error: 'email and password are required' };
      }
      const result = loginUser(email, password);
      if (!result.ok) {
        reply.code(401);
        return { error: result.error };
      }
      return { token: result.token };
    },
  );

  app.get('/me/membership', async (req, reply) => {
    const token = extractToken(req.headers.authorization);
    if (!token) {
      reply.code(401);
      return { error: 'Authorization required' };
    }
    const user = getUserByToken(token);
    if (!user) {
      reply.code(401);
      return { error: 'Invalid token' };
    }
    return { plan: user.plan };
  });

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

  // Link code creation — desktop calls this to generate a short typeable code
  app.post<{
    Body: { workstationId: string; publicKey: string; api: string };
  }>('/link-codes', async (req, reply) => {
    const { workstationId, publicKey, api } = req.body;
    if (!workstationId || !publicKey || !api) {
      reply.code(400);
      return { error: 'workstationId, publicKey, and api are required' };
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    const bytes = randomBytes(6);
    for (const b of bytes) code += chars[b % chars.length];
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
    createLinkCode({ code, workstationId, publicKey, api, expiresAt });
    return { code };
  });

  // Link code lookup — mobile calls this to resolve a typed code
  app.get<{ Params: { code: string } }>('/link-codes/:code', async (req, reply) => {
    const result = getLinkCode(req.params.code);
    if (!result) {
      reply.code(404);
      return { error: 'Link code not found or expired' };
    }
    return result;
  });

  // Workstation registration — no user auth required (daemon)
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
