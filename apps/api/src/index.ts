import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';

const server = Fastify({ logger: true });

await server.register(fastifyWebsocket);

// Health check
server.get('/health', async () => ({ status: 'ok' }));

// WebSocket relay endpoint — desktop and mobile both connect here
server.register(async (app) => {
  app.get('/ws', { websocket: true }, (socket, _req) => {
    socket.on('message', (raw) => {
      // TODO: parse PonteMessage, route between desktop and mobile
      server.log.info({ raw: raw.toString() }, 'message received');
    });

    socket.on('close', () => {
      // TODO: handle device/client disconnect
    });
  });
});

await server.listen({ port: 3001, host: '0.0.0.0' });
