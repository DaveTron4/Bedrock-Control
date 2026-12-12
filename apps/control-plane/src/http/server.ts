import type { Repository } from '@craftctl/db';
import { PairRequestSchema } from '@craftctl/protocol';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AgentHub } from '../hub/agent-hub.js';
import { CLOSE_UNAUTHORIZED } from '@craftctl/protocol';
import { handleAgentSocket } from './agent-socket.js';

export interface HttpServerOptions {
  repo: Repository;
  hub: AgentHub;
  log: (message: string) => void;
  /** Pairing attempts allowed per IP per minute. */
  pairRateLimit?: number;
  helloTimeoutMs?: number;
}

/** Health check, agent pairing and the agent WebSocket. */
export async function buildHttpServer(options: HttpServerOptions): Promise<FastifyInstance> {
  const { repo, hub, log } = options;
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024 });
  await app.register(rateLimit, { global: false });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  app.get('/health', () => ({ ok: true }));

  app.post(
    '/pair',
    { config: { rateLimit: { max: options.pairRateLimit ?? 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = PairRequestSchema.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: 'invalid request' });
      const paired = await repo.redeemPairingCode(body.data.code, body.data.agentVersion);
      if (!paired) return reply.code(404).send({ error: 'invalid or expired code' });
      // A re-paired host must drop its old agent's connection
      hub.kick(paired.hostId, CLOSE_UNAUTHORIZED, 'host was paired again');
      log(`Paired host ${paired.hostId} for guild ${paired.guildId}`);
      return { token: paired.token, hostId: paired.hostId };
    },
  );

  app.get('/agent', { websocket: true }, (socket, request) => {
    handleAgentSocket(socket, request.headers.authorization, {
      repo,
      hub,
      log,
      ...(options.helloTimeoutMs === undefined ? {} : { helloTimeoutMs: options.helloTimeoutMs }),
    });
  });

  return app;
}
