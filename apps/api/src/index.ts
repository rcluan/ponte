import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import { registerRoutes } from './routes.js';
import { registerRelay } from './relay.js';

const server = Fastify({ logger: true });

await server.register(fastifyWebsocket);
await registerRoutes(server);
await registerRelay(server);

const port = Number(process.env['PORT'] ?? 3001);
await server.listen({ port, host: '0.0.0.0' });
