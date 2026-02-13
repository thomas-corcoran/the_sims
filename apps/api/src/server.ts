import Fastify from 'fastify';
import cors from '@fastify/cors';
import { registerRoutes } from './routes.js';
import { rateLimitHook } from './middleware/rate-limit.js';

const app = Fastify({ logger: true });

await app.register(cors, { origin: true, credentials: true });
app.addHook('onRequest', rateLimitHook);
await registerRoutes(app);

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '0.0.0.0' });
