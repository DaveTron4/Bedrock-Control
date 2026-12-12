import type { AddressInfo } from 'node:net';
import { CLOSE_UNAUTHORIZED, parseAgentMessage, type AgentMessage } from '@craftctl/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { AgentConnection, rawDataToString } from './agent-connection.js';

let server: WebSocketServer;
let url: string;
let received: AgentMessage[];
let sockets: WebSocket[];
let authHeaders: (string | undefined)[];
let connection: AgentConnection | undefined;

beforeEach(async () => {
  received = [];
  sockets = [];
  authHeaders = [];
  server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/agent`;
  server.on('connection', (socket, request) => {
    sockets.push(socket);
    authHeaders.push(request.headers.authorization);
    socket.on('message', (data) => {
      const parsed = parseAgentMessage(rawDataToString(data));
      if (parsed.ok) received.push(parsed.message);
    });
  });
});

afterEach(async () => {
  connection?.stop();
  connection = undefined;
  for (const socket of sockets) socket.terminate();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

function connect(overrides: Partial<ConstructorParameters<typeof AgentConnection>[0]> = {}) {
  connection = new AgentConnection({
    url,
    token: 'secret-token',
    agentVersion: '0.1.0',
    onCommand: () => Promise.resolve('done'),
    onFatal: vi.fn(),
    heartbeatMs: 20,
    random: () => 0,
    ...overrides,
  });
  connection.start();
  return connection;
}

describe('rawDataToString', () => {
  it('handles every frame shape', () => {
    expect(rawDataToString(Buffer.from('a'))).toBe('a');
    expect(rawDataToString([Buffer.from('a'), Buffer.from('b')])).toBe('ab');
    expect(rawDataToString(new TextEncoder().encode('c').buffer)).toBe('c');
  });
});

describe('AgentConnection', () => {
  it('authenticates, says hello and sends heartbeats', async () => {
    const onConnected = vi.fn();
    connect({ onConnected });
    await vi.waitFor(() => {
      expect(received.filter((m) => m.type === 'heartbeat').length).toBeGreaterThan(1);
    });
    expect(authHeaders[0]).toBe('Bearer secret-token');
    expect(received[0]).toMatchObject({ type: 'hello', protocolVersion: 1, agentVersion: '0.1.0' });
    expect(onConnected).toHaveBeenCalledOnce();
    expect(received[0]).not.toHaveProperty('joinAddress');
  });

  it('includes the join address in hello when configured', async () => {
    connect({ joinAddress: 'friends.joinmc.link' });
    await vi.waitFor(() => {
      expect(received[0]).toMatchObject({ type: 'hello', joinAddress: 'friends.joinmc.link' });
    });
  });

  it('runs commands and replies with results', async () => {
    connect({
      onCommand: (command) =>
        command.type === 'start' ? Promise.resolve('Starting') : Promise.reject(new Error('nope')),
    });
    await vi.waitFor(() => {
      expect(sockets).toHaveLength(1);
    });
    sockets[0]?.send(JSON.stringify({ type: 'start', id: 'c1' }));
    sockets[0]?.send(JSON.stringify({ type: 'restart', id: 'c2' }));
    sockets[0]?.send('not json');
    await vi.waitFor(() => {
      expect(received.filter((m) => m.type === 'result')).toHaveLength(2);
    });
    const results = received.filter((m) => m.type === 'result');
    expect(results).toContainEqual({ type: 'result', id: 'c1', ok: true, output: 'Starting' });
    expect(results).toContainEqual({ type: 'result', id: 'c2', ok: false, error: 'nope' });
  });

  it('sends reports with ids and drops them while offline', async () => {
    const conn = new AgentConnection({
      url,
      token: 't',
      agentVersion: '0.1.0',
      onCommand: () => Promise.resolve(''),
      onFatal: vi.fn(),
    });
    expect(conn.send({ type: 'state', state: 'ready' })).toBe(false);
    connection = conn;
    conn.start();
    await vi.waitFor(() => {
      expect(conn.connected).toBe(true);
    });
    expect(conn.send({ type: 'state', state: 'ready' })).toBe(true);
    await vi.waitFor(() => {
      expect(received.find((m) => m.type === 'state')).toMatchObject({ state: 'ready' });
    });
  });

  it('reconnects after the connection drops', async () => {
    const onConnected = vi.fn();
    connect({ onConnected });
    await vi.waitFor(() => {
      expect(sockets).toHaveLength(1);
    });
    sockets[0]?.terminate();
    await vi.waitFor(
      () => {
        expect(onConnected).toHaveBeenCalledTimes(2);
      },
      { timeout: 3000 },
    );
  });

  it('gives up when the token is rejected', async () => {
    const onFatal = vi.fn();
    connect({ onFatal });
    await vi.waitFor(() => {
      expect(sockets).toHaveLength(1);
    });
    sockets[0]?.close(CLOSE_UNAUTHORIZED, 'bad token');
    await vi.waitFor(() => {
      expect(onFatal).toHaveBeenCalledWith(CLOSE_UNAUTHORIZED, 'bad token');
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(sockets).toHaveLength(1);
  });
});
