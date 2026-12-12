import { createServer, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { startFakeRconServer, type FakeRconServer } from '@craftctl/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { RconClient, RconError, runRcon } from './client.js';

let server: FakeRconServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('RconClient', () => {
  it('authenticates and runs commands', async () => {
    server = await startFakeRconServer({
      password: 'secret',
      handler: (command) => `ran ${command}`,
    });
    const client = await RconClient.connect({
      host: '127.0.0.1',
      port: server.port,
      password: 'secret',
    });
    expect(await client.send('list')).toBe('ran list');
    expect(await client.send('say hi')).toBe('ran say hi');
    client.close();
    expect(server.commands).toEqual(['list', 'say hi']);
  });

  it('rejects a wrong password', async () => {
    server = await startFakeRconServer({ password: 'secret' });
    await expect(
      RconClient.connect({ host: '127.0.0.1', port: server.port, password: 'wrong' }),
    ).rejects.toThrow('authentication failed');
  });

  it('fails when nothing listens', async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      probe.close(() => {
        resolve();
      });
    });
    await expect(RconClient.connect({ host: '127.0.0.1', port, password: 'x' })).rejects.toThrow(
      RconError,
    );
  });

  it('times out when the server never answers', async () => {
    const sockets: Socket[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    try {
      await expect(
        RconClient.connect({ host: '127.0.0.1', port, password: 'x', timeoutMs: 100 }),
      ).rejects.toThrow('timed out');
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => {
        silent.close(() => {
          resolve();
        });
      });
    }
  });

  it('rejects requests after the connection closes', async () => {
    server = await startFakeRconServer({ password: 'secret' });
    const client = await RconClient.connect({
      host: '127.0.0.1',
      port: server.port,
      password: 'secret',
    });
    await server.close();
    server = undefined;
    await expect(client.send('list')).rejects.toThrow('closed');
  });

  it('runRcon opens, runs and closes', async () => {
    server = await startFakeRconServer({ password: 'p', handler: () => 'ok' });
    const port = server.port;
    const output = await runRcon(
      () => RconClient.connect({ host: '127.0.0.1', port, password: 'p' }),
      'save-all flush',
    );
    expect(output).toBe('ok');
  });
});
