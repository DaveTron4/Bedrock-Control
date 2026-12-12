import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG } from '@craftctl/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StateStore } from './state-store.js';

let dir: string;
let path: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'craftctl-state-'));
  path = join(dir, 'nested', 'agent.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('StateStore', () => {
  it('creates a fresh state with a random RCON password', async () => {
    const store = await StateStore.open(path);
    const state = store.get();
    expect(state.token).toBeUndefined();
    expect(state.config).toBeNull();
    expect(state.rconPassword.length).toBeGreaterThanOrEqual(16);
    const mode = (await stat(path)).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('persists updates across reopen', async () => {
    const store = await StateStore.open(path);
    await store.update({
      token: 'tok',
      config: DEFAULT_CONFIG,
      configVersion: 3,
      eulaAccepted: true,
    });
    const reopened = await StateStore.open(path);
    expect(reopened.get()).toMatchObject({ token: 'tok', configVersion: 3, eulaAccepted: true });
    expect(reopened.get().rconPassword).toBe(store.get().rconPassword);
  });

  it('clears the token', async () => {
    const store = await StateStore.open(path);
    await store.update({ token: 'tok' });
    await store.clearToken();
    expect(store.get().token).toBeUndefined();
    expect(JSON.parse(await readFile(path, 'utf8'))).not.toHaveProperty('token');
  });

  it('refuses an invalid state file', async () => {
    const store = await StateStore.open(path);
    expect(store.get().token).toBeUndefined();
    await writeFile(path, JSON.stringify({ rconPassword: 'short' }));
    await expect(StateStore.open(path)).rejects.toThrow('invalid');
  });

  it('rejects an invalid update', async () => {
    const store = await StateStore.open(path);
    await expect(store.update({ configVersion: -1 })).rejects.toThrow();
  });
});
