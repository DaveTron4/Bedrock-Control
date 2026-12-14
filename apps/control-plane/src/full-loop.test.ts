/**
 * End to end, minus Discord and Docker: the real control plane (HTTP, hub,
 * services, commands) and the real agent (pairing, WebSocket, controller),
 * with a fake container runtime and a fake RCON server standing in for Minecraft.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentConnection,
  FakeRuntime,
  RconClient,
  ServerController,
  StateStore,
} from '@craftctl/agent';
import { Repository } from '@craftctl/db';
import { createTestDatabase } from '@craftctl/db/testing';
import { PairResponseSchema } from '@craftctl/protocol';
import {
  createFakeCommandContext,
  startFakeRconServer,
  type FakeRconServer,
} from '@craftctl/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createControlPlane, type ControlPlane } from './app.js';
import type { Notifier } from './core/notifications.js';

const GUILD = 'guild-1';

let dir: string;
let closeDb: () => Promise<void>;
let repo: Repository;
let cp: ControlPlane;
let baseUrl: string;
let rcon: FakeRconServer | undefined;
let connection: AgentConnection | undefined;
const notify = vi.fn<Notifier['notify']>(() => Promise.resolve());

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'craftctl-loop-'));
  const database = await createTestDatabase();
  closeDb = database.close;
  repo = new Repository(database.db);
  cp = await createControlPlane({
    repo,
    notifier: { notify },
    log: () => undefined,
    agentControlPlaneUrl: 'http://control-plane:8080',
    connectAddress: 'localhost',
    agentImage: 'ghcr.io/owner/craftctl-agent:stable',
  });
  await cp.http.listen({ port: 0, host: '127.0.0.1' });
  baseUrl = `http://127.0.0.1:${(cp.http.server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  connection?.stop();
  await rcon?.close();
  await cp.http.close();
  await closeDb();
  await rm(dir, { recursive: true, force: true });
});

async function admin(commandName: string, subcommand: string) {
  const ctx = createFakeCommandContext({
    commandName,
    subcommand,
    manageGuild: true,
    channelId: 'chan-1',
  });
  await cp.registry.dispatch(ctx, cp.services);
  return ctx;
}

describe('full loop', () => {
  it('pairs, starts from Discord, and stops itself when idle', async () => {
    // 1. /setup start in Discord gives a pairing code
    const setup = await admin('setup', 'start');
    const code = /Pairing code: (\S+)/.exec(setup.lastText())?.[1] ?? '';

    // 2. The agent pairs with it
    const store = await StateStore.open(join(dir, 'agent.json'));
    const res = await fetch(`${baseUrl}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, agentVersion: '0.1.0' }),
    });
    const { token } = PairResponseSchema.parse(await res.json());
    await store.update({ token });

    // 3. "Minecraft": a fake runtime and an RCON server that reports nobody online
    rcon = await startFakeRconServer({
      password: store.get().rconPassword,
      handler: (cmd) => (cmd === 'list' ? 'There are 0 of a max of 10 players online: ' : ''),
    });
    const rconPort = rcon.port;
    const runtime = new FakeRuntime();
    let clock = 0;
    let conn: AgentConnection | null = null;
    const controller = new ServerController({
      runtime,
      rcon: () =>
        RconClient.connect({
          host: '127.0.0.1',
          port: rconPort,
          password: store.get().rconPassword,
        }),
      store,
      container: { name: 'craftctl-mc', dataVolume: 'mc', network: 'net', hostPort: 25565 },
      backup: () => Promise.resolve(null),
      emit: (message) => conn?.send(message),
      sleep: () => Promise.resolve(),
      now: () => clock,
    });
    conn = new AgentConnection({
      url: `${baseUrl.replace('http', 'ws')}/agent`,
      token,
      agentVersion: '0.1.0',
      onCommand: (command) => controller.handle(command),
      onConnected: () => {
        controller.emitState();
      },
      onFatal: () => undefined,
    });
    connection = conn;
    conn.start();

    // 4. On connect, the control plane delivers the config
    await expect.poll(() => store.get().configVersion).toBe(1);
    expect(store.get().eulaAccepted).toBe(true);
    const status = await admin('setup', 'status');
    expect(status.lastText()).toContain('All set');

    // 5. /server start (as a regular player) → ready
    const start = createFakeCommandContext({ commandName: 'server', subcommand: 'start' });
    await cp.registry.dispatch(start, cp.services);
    expect(start.lastText()).toContain('Join in Minecraft at **localhost**');
    expect(runtime.running).toBe(true);
    expect(runtime.spec?.env.MOTD).toBe('A Minecraft server');
    await expect.poll(async () => (await repo.getServer(GUILD))?.state).toBe('ready');

    // 6. Nobody joins: after the idle timeout the agent stops the server and Discord hears about it
    await controller.poll();
    clock += 30 * 60_000;
    await controller.poll();
    expect(controller.state).toBe('stopped');
    expect(runtime.running).toBe(false);
    await expect
      .poll(() => notify.mock.calls.map(([, text]) => text))
      .toContainEqual(expect.stringContaining('💤 Stopped the server after 30 minutes'));
    expect(notify.mock.calls[0]?.[0]).toBe('chan-1');
    await expect.poll(async () => (await repo.getServer(GUILD))?.state).toBe('stopped');
  });
});
