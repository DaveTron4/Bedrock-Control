import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureToken, type PairFn } from './bootstrap.js';
import { StateStore } from './state/state-store.js';

let dir: string;
let store: StateStore;
const hostId = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'craftctl-boot-'));
  store = await StateStore.open(join(dir, 'agent.json'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const base = { controlPlaneUrl: 'http://cp', agentVersion: '0.1.0' };

describe('ensureToken', () => {
  it('reuses a saved token without pairing', async () => {
    await store.update({ token: 'saved' });
    const pair = vi.fn<PairFn>();
    expect(await ensureToken({ ...base, store, pairCode: 'ABCD-EFGH', pair })).toBe('saved');
    expect(pair).not.toHaveBeenCalled();
  });

  it('pairs with the code and saves the token', async () => {
    const pair = vi.fn<PairFn>(() => Promise.resolve({ token: 'fresh', hostId }));
    expect(await ensureToken({ ...base, store, pairCode: 'ABCD-EFGH', pair })).toBe('fresh');
    expect(pair).toHaveBeenCalledWith('http://cp', { code: 'ABCD-EFGH', agentVersion: '0.1.0' });
    expect(store.get().token).toBe('fresh');
  });

  it('returns null when unpaired without a code', async () => {
    expect(
      await ensureToken({ ...base, store, pairCode: undefined, pair: vi.fn<PairFn>() }),
    ).toBeNull();
  });
});
