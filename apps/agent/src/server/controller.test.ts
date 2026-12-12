import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG, type ServerConfig } from '@craftctl/config';
import { startFakeRconServer, type FakeRconServer } from '@craftctl/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackupResult } from '../backup/backup.js';
import { FakeRuntime } from '../docker/fake-runtime.js';
import { RconClient, type RconConnector } from '../rcon/client.js';
import { StateStore } from '../state/state-store.js';
import { APPLY_RESULT, BusyError, ServerController, type Outbound } from './controller.js';

let dir: string;
let store: StateStore;
let runtime: FakeRuntime;
let rconServer: FakeRconServer;
let listReply: string;
let rconDown: boolean;
let outbound: Outbound[];
let clock: number;
let backup: ReturnType<typeof vi.fn<() => Promise<BackupResult | null>>>;

const container = {
  name: 'craftctl-mc',
  dataVolume: 'mc-data',
  network: 'net',
  hostPort: 25565,
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'craftctl-ctl-'));
  store = await StateStore.open(join(dir, 'agent.json'));
  await store.update({ config: DEFAULT_CONFIG, configVersion: 1, eulaAccepted: true });
  runtime = new FakeRuntime();
  listReply = 'There are 0 of a max of 10 players online: ';
  rconDown = false;
  rconServer = await startFakeRconServer({
    password: store.get().rconPassword,
    handler: (command) => (command === 'list' ? listReply : ''),
  });
  outbound = [];
  clock = 0;
  backup = vi.fn<() => Promise<BackupResult | null>>(() =>
    Promise.resolve({ file: 'b.tar.gz', bytes: 2 * 1024 ** 2, deleted: [] }),
  );
});

afterEach(async () => {
  await rconServer.close();
  await rm(dir, { recursive: true, force: true });
});

function makeController(overrides: { rcon?: RconConnector; readyTimeoutMs?: number } = {}) {
  const port = rconServer.port;
  const password = store.get().rconPassword;
  const rcon: RconConnector =
    overrides.rcon ??
    (() =>
      rconDown
        ? Promise.reject(new Error('connection refused'))
        : RconClient.connect({ host: '127.0.0.1', port, password }));
  return new ServerController({
    runtime,
    rcon,
    store,
    container,
    backup,
    emit: (message) => outbound.push(message),
    sleep: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
    readyPollMs: 5000,
    readyTimeoutMs: overrides.readyTimeoutMs ?? 60_000,
  });
}

const states = () => outbound.flatMap((m) => (m.type === 'state' ? [m.state] : []));
const events = () => outbound.flatMap((m) => (m.type === 'event' ? [m] : []));

async function startReady(controller: ServerController) {
  await controller.handle({ type: 'start', id: '1' });
  await controller.whenSettled();
  expect(controller.state).toBe('ready');
}

describe('start', () => {
  it('pulls, creates and starts the container, then becomes ready', async () => {
    const controller = makeController();
    const output = await controller.handle({ type: 'start', id: '1' });
    expect(output).toMatch(/Starting/);
    await controller.whenSettled();
    expect(states()).toEqual(['starting', 'ready']);
    expect(runtime.calls.slice(0, 3)).toEqual(['pullImage', 'recreate', 'start']);
    expect(runtime.spec?.env.RCON_PASSWORD).toBe(store.get().rconPassword);
  });

  it('waits until RCON answers', async () => {
    let failures = 3;
    const port = rconServer.port;
    const password = store.get().rconPassword;
    const controller = makeController({
      rcon: () =>
        failures-- > 0
          ? Promise.reject(new Error('not yet'))
          : RconClient.connect({ host: '127.0.0.1', port, password }),
    });
    await startReady(controller);
    expect(clock).toBe(15_000);
  });

  it('reports a crash when the container exits while starting', async () => {
    const controller = makeController({ rcon: () => Promise.reject(new Error('down')) });
    await controller.start();
    runtime.running = false;
    await controller.whenSettled();
    expect(controller.state).toBe('stopped');
    expect(events()[0]?.kind).toBe('crashed');
  });

  it('gives up after the ready timeout and stops the container', async () => {
    const controller = makeController({
      rcon: () => Promise.reject(new Error('down')),
      readyTimeoutMs: 20_000,
    });
    await controller.start();
    await controller.whenSettled();
    expect(controller.state).toBe('stopped');
    expect(events()[0]?.message).toMatch(/did not finish starting/);
    expect(runtime.calls).toContain('stop');
  });

  it('is a no-op when already running and busy while starting', async () => {
    const controller = makeController({ rcon: () => new Promise(() => undefined) });
    await controller.start();
    await expect(controller.start()).rejects.toBeInstanceOf(BusyError);

    const ready = makeController();
    await startReady(ready);
    expect(await ready.start()).toMatch(/already running/);
  });

  it('needs a config and an accepted EULA', async () => {
    await store.update({ eulaAccepted: false });
    await expect(makeController().start()).rejects.toThrow('EULA');
    await store.update({ config: null });
    await expect(makeController().start()).rejects.toThrow('No configuration');
  });

  it('returns to stopped when Docker fails', async () => {
    runtime.failOn = 'pullImage';
    const controller = makeController();
    await expect(controller.start()).rejects.toThrow('pullImage failed');
    expect(controller.state).toBe('stopped');
  });
});

describe('stop', () => {
  it('warns, saves, stops and backs up', async () => {
    const controller = makeController();
    await startReady(controller);
    const output = await controller.handle({ type: 'stop', id: '2', warnSeconds: 10 });
    expect(output).toBe('Stopped. Backup saved (2.0 MB).');
    expect(rconServer.commands).toContain('say The server is stopping in 10 seconds.');
    expect(rconServer.commands).toContain('save-all flush');
    expect(clock).toBe(10_000);
    expect(states()).toEqual(['starting', 'ready', 'stopping', 'backing_up', 'stopped']);
    expect(runtime.running).toBe(false);
  });

  it('reports a missing world or a failed backup without failing the stop', async () => {
    const controller = makeController();
    await startReady(controller);
    backup.mockResolvedValueOnce(null);
    expect(await controller.stop(0)).toBe('Stopped. No world to back up yet.');
    await startReady(controller);
    backup.mockRejectedValueOnce(new Error('disk full'));
    expect(await controller.stop(0)).toMatch(/backup failed/);
  });

  it('is a no-op when stopped', async () => {
    expect(await makeController().stop(0)).toMatch(/already stopped/);
  });

  it('goes back to ready when Docker cannot stop the container', async () => {
    const controller = makeController();
    await startReady(controller);
    runtime.failOn = 'stop';
    await expect(controller.stop(0)).rejects.toThrow('stop failed');
    expect(controller.state).toBe('ready');
  });

  it('can abort a start that is still loading', async () => {
    const controller = makeController({ rcon: () => Promise.reject(new Error('down')) });
    await controller.start();
    expect(await controller.stop(30)).toMatch(/Stopped/);
    await controller.whenSettled();
    expect(controller.state).toBe('stopped');
  });

  it('is busy while already stopping', async () => {
    const controller = makeController();
    await startReady(controller);
    backup.mockImplementationOnce(() => new Promise(() => undefined));
    void controller.stop(0);
    await vi.waitFor(() => {
      expect(controller.state).toBe('backing_up');
    });
    await expect(controller.stop(0)).rejects.toBeInstanceOf(BusyError);
  });
});

describe('restart, backup, rcon and logs', () => {
  it('restarts a running server', async () => {
    const controller = makeController();
    await startReady(controller);
    await controller.handle({ type: 'restart', id: '3' });
    await controller.whenSettled();
    expect(states()).toEqual([
      'starting',
      'ready',
      'stopping',
      'backing_up',
      'stopped',
      'starting',
      'ready',
    ]);
  });

  it('backs up a running server with autosave paused', async () => {
    const controller = makeController();
    await startReady(controller);
    expect(await controller.handle({ type: 'backup', id: '4' })).toMatch(/Backup saved/);
    expect(rconServer.commands.slice(-3)).toEqual(['save-off', 'save-all flush', 'save-on']);
  });

  it('backs up a stopped server directly and refuses while busy', async () => {
    const controller = makeController({ rcon: () => new Promise(() => undefined) });
    expect(await controller.backup()).toMatch(/Backup saved/);
    await controller.start();
    await expect(controller.backup()).rejects.toBeInstanceOf(BusyError);
  });

  it('runs RCON commands only while ready', async () => {
    const controller = makeController();
    await expect(
      controller.handle({ type: 'rcon', id: '5', command: 'time set day' }),
    ).rejects.toThrow('not running');
    await startReady(controller);
    await controller.handle({ type: 'rcon', id: '5', command: 'time set day' });
    expect(rconServer.commands).toContain('time set day');
  });

  it('tails logs', async () => {
    runtime.logs = 'a\nb\nc';
    expect(await makeController().handle({ type: 'logs_tail', id: '6', lines: 2 })).toBe('b\nc');
  });
});

describe('apply_config', () => {
  const changed: ServerConfig = { ...DEFAULT_CONFIG, motd: 'New MOTD' };

  it('stores the config while stopped', async () => {
    const controller = makeController();
    const output = await controller.handle({
      type: 'apply_config',
      id: '7',
      configVersion: 2,
      config: changed,
      eulaAccepted: true,
    });
    expect(output).toBe(APPLY_RESULT.applied);
    expect(store.get()).toMatchObject({ configVersion: 2, config: { motd: 'New MOTD' } });
  });

  it('ignores stale versions and rejects invalid configs', async () => {
    const controller = makeController();
    await store.update({ configVersion: 5 });
    expect(await controller.applyConfig(4, changed, true)).toBe(APPLY_RESULT.stale);
    expect(store.get().config?.motd).toBe(DEFAULT_CONFIG.motd);
    await expect(controller.applyConfig(6, { motd: 1 }, true)).rejects.toThrow();
  });

  it('says when the running server needs a restart', async () => {
    const controller = makeController();
    await startReady(controller);
    expect(await controller.applyConfig(2, DEFAULT_CONFIG, true)).toBe(APPLY_RESULT.applied);
    expect(await controller.applyConfig(3, changed, true)).toBe(APPLY_RESULT.restartRequired);
  });

  it('applies a new idle timeout without a restart', async () => {
    const controller = makeController();
    await startReady(controller);
    const output = await controller.applyConfig(
      2,
      { ...DEFAULT_CONFIG, idleTimeoutMinutes: 5 },
      true,
    );
    expect(output).toBe(APPLY_RESULT.applied);
    await controller.poll();
    clock += 5 * 60_000;
    await controller.poll();
    expect(controller.state).toBe('stopped');
  });
});

describe('poll', () => {
  it('does nothing unless ready', async () => {
    await makeController().poll();
    expect(runtime.calls).toEqual([]);
  });

  it('reports players only when they change', async () => {
    const controller = makeController();
    await startReady(controller);
    listReply = 'There are 2 of a max of 10 players online: Alice, Bob';
    await controller.poll();
    await controller.poll();
    const players = outbound.filter((m) => m.type === 'players');
    expect(players).toEqual([{ type: 'players', online: 2, max: 10, names: ['Alice', 'Bob'] }]);
  });

  it('warns, then stops an empty server after the idle timeout', async () => {
    const controller = makeController();
    await startReady(controller);
    await controller.poll(); // idle timer starts
    clock += 26 * 60_000;
    await controller.poll();
    expect(events().map((e) => e.kind)).toEqual(['idle_warning']);
    expect(rconServer.commands).toContain('say Nobody is online. The server stops in 4 minutes.');
    clock += 4 * 60_000;
    await controller.poll();
    expect(events().map((e) => e.kind)).toEqual(['idle_warning', 'idle_stop']);
    expect(controller.state).toBe('stopped');
  });

  it('never stops when the player count is unknown', async () => {
    const controller = makeController();
    await startReady(controller);
    rconDown = true;
    await controller.poll();
    clock += 120 * 60_000;
    await controller.poll();
    expect(controller.state).toBe('ready');
  });

  it('detects a crashed server', async () => {
    const controller = makeController();
    await startReady(controller);
    runtime.running = false;
    await controller.poll();
    expect(controller.state).toBe('stopped');
    expect(events()[0]?.kind).toBe('crashed');
  });
});

describe('recover', () => {
  it('adopts a container that is already running', async () => {
    runtime.running = true;
    const controller = makeController();
    await controller.recover();
    await controller.whenSettled();
    expect(controller.state).toBe('ready');
  });

  it('reports stopped otherwise', async () => {
    await makeController().recover();
    expect(states()).toEqual(['stopped']);
  });
});
