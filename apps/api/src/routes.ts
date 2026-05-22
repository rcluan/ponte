import type { FastifyInstance } from 'fastify';
import { upsertWorkstation } from './store.js';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({ status: 'ok' }));

  // Auth skeleton — TODO: validate credentials and issue real JWT
  app.post<{ Body: { email: string; password: string } }>(
    '/auth/login',
    async (_req, _reply) => {
      return { token: 'dev-token' };
    },
  );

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
