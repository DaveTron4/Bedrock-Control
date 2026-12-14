import type { AddressInfo } from 'node:net';
import { CLOSE_UNAUTHORIZED, CLOSE_UNSUPPORTED_PROTOCOL } from '@craftctl/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { bearerToken } from './agent-socket.js';
import { buildHttpServer } from './server.js';

let h: Harness;
let app: FastifyInstance;
let baseUrl: string;
const logs: string[] = [];
const clients: WebSocket[] = [];

beforeEach(async () => {
  h = await createHarness();
  app = await buildHttpServer({
    repo: h.repo,
    hub: h.hub,
    log: (m) => logs.push(m),
    pairRateLimit: 3,
    helloTimeoutMs: 200,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  baseUrl = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  await app.close();
  await h.close();
});

async function newCode(): Promise<string> {
  await h.repo.acceptEula(GUILD, 'admin');
  return h.repo.createPairingCode(GUILD);
}

async function pairToken(): Promise<{ token: string; hostId: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/pair',
    payload: { code: await newCode(), agentVersion: '0.1.0' },
  });
  return res.json<{ token: string; hostId: string }>();
}

function openAgent(token: string | null) {
  const ws = new WebSocket(`ws://${baseUrl}/agent`, {
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
  clients.push(ws);
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.on('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    });
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.on('open', () => {
      resolve();
    });
    ws.on('error', reject);
  });
  const send = (message: object) => {
    ws.send(JSON.stringify(message));
  };
  return { ws, opened, closed, send };
}

const hello = {
  type: 'hello',
  id: 'h1',
  protocolVersion: 1,
  agentVersion: '0.2.0',
  capabilities: [],
};

describe('GET /health', () => {
  it('is ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ ok: true });
  });
});

describe('POST /pair', () => {
  it('exchanges a valid code for a token once', async () => {
    const code = await newCode();
    const first = await app.inject({
      method: 'POST',
      url: '/pair',
      payload: { code, agentVersion: '0.1.0' },
    });
    expect(first.statusCode).toBe(200);
    const body = first.json<{ token: string; hostId: string }>();
    expect(body.token.length).toBeGreaterThan(30);
    expect(await h.repo.findAgentByToken(body.token)).toMatchObject({ hostId: body.hostId });

    const again = await app.inject({
      method: 'POST',
      url: '/pair',
      payload: { code, agentVersion: '0.1.0' },
    });
    expect(again.statusCode).toBe(404);
  });

  it('rejects malformed requests', async () => {
    const res = await app.inject({ method: 'POST', url: '/pair', payload: { code: 1 } });
    expect(res.statusCode).toBe(400);
  });

  it('rate-limits attempts', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/pair',
        payload: { code: 'AAAA-AAAA', agentVersion: '1' },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([404, 404, 404, 429]);
  });
});

describe('GET /agent', () => {
  it('connects an authenticated agent after hello and relays messages', async () => {
    const { token, hostId } = await pairToken();
    const agent = openAgent(token);
    await agent.opened;
    agent.send(hello);
    await expect.poll(() => h.hub.isOnline(hostId)).toBe(true);
    expect((await h.repo.getAgentStatus(GUILD))?.agentVersion).toBe('0.2.0');

    agent.send({ type: 'heartbeat', id: 'hb' });
    agent.send({ type: 'state', id: 's1', state: 'ready' });
    agent.ws.send('garbage');
    await expect.poll(() => h.hub.getState(hostId)).toBe('ready');
    expect(logs.some((l) => l.includes('Ignoring invalid message'))).toBe(true);

    agent.ws.close();
    await expect.poll(() => h.hub.isOnline(hostId)).toBe(false);
  });

  it('remembers the join address from hello', async () => {
    const { token, hostId } = await pairToken();
    const agent = openAgent(token);
    await agent.opened;
    agent.send({ ...hello, joinAddress: 'friends.joinmc.link' });
    await expect.poll(() => h.hub.getJoinAddress(hostId)).toBe('friends.joinmc.link');
  });

  it('handles frames sent before authentication finishes', async () => {
    const { token, hostId } = await pairToken();
    const agent = openAgent(token);
    await agent.opened;
    agent.send(hello);
    agent.send({ type: 'state', id: 's1', state: 'starting' });
    await expect.poll(() => h.hub.getState(hostId)).toBe('starting');
  });

  it.each([
    ['no token', null],
    ['a wrong token', 'x'.repeat(43)],
  ])('closes with 4001 for %s', async (_label, token) => {
    const agent = openAgent(token);
    expect((await agent.closed).code).toBe(CLOSE_UNAUTHORIZED);
  });

  it('closes with 4002 for an unsupported protocol', async () => {
    const { token } = await pairToken();
    const agent = openAgent(token);
    await agent.opened;
    agent.send({ ...hello, protocolVersion: 99 });
    expect((await agent.closed).code).toBe(CLOSE_UNSUPPORTED_PROTOCOL);
  });

  it('requires hello first, and in time', async () => {
    const { token } = await pairToken();
    const early = openAgent(token);
    await early.opened;
    early.send({ type: 'heartbeat', id: 'hb' });
    expect(await early.closed).toEqual({ code: 1008, reason: 'expected hello' });

    const silent = openAgent(token);
    expect((await silent.closed).code).toBe(1008);
  });

  it('kicks the old agent when the host is paired again', async () => {
    const { token, hostId } = await pairToken();
    const agent = openAgent(token);
    await agent.opened;
    agent.send(hello);
    await expect.poll(() => h.hub.isOnline(hostId)).toBe(true);
    await pairToken();
    expect((await agent.closed).code).toBe(CLOSE_UNAUTHORIZED);
  });
});

describe('bearerToken', () => {
  it('parses the header', () => {
    expect(bearerToken('Bearer abc')).toBe('abc');
    expect(bearerToken('bearer abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });
});

describe('rate limits behind a proxy', () => {
  async function build(trustProxy: 'none' | 'cloudflare') {
    const server = await buildHttpServer({
      repo: h.repo,
      hub: h.hub,
      log: () => undefined,
      pairRateLimit: 1,
      agentRateLimit: 1,
      trustProxy,
    });
    return server;
  }

  const pairFrom = (server: FastifyInstance, ip: string) =>
    server.inject({
      method: 'POST',
      url: '/pair',
      headers: { 'cf-connecting-ip': ip },
      payload: { code: 'AAAA-AAAA', agentVersion: '1' },
    });

  it('counts each Cloudflare visitor separately when trusted', async () => {
    const server = await build('cloudflare');
    expect((await pairFrom(server, '203.0.113.1')).statusCode).toBe(404);
    expect((await pairFrom(server, '203.0.113.2')).statusCode).toBe(404);
    expect((await pairFrom(server, '203.0.113.1')).statusCode).toBe(429);
    await server.close();
  });

  it('ignores the header when no proxy is trusted', async () => {
    const server = await build('none');
    expect((await pairFrom(server, '203.0.113.1')).statusCode).toBe(404);
    expect((await pairFrom(server, '203.0.113.2')).statusCode).toBe(429);
    await server.close();
  });

  it('limits agent connection attempts', async () => {
    const server = await build('none');
    const first = await server.inject({ method: 'GET', url: '/agent' });
    const second = await server.inject({ method: 'GET', url: '/agent' });
    expect(first.statusCode).not.toBe(429);
    expect(second.statusCode).toBe(429);
    await server.close();
  });
});
