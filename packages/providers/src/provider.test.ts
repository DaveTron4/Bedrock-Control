import { describe, expect, it } from 'vitest';
import { createSelfManagedProvider } from './provider.js';

describe('createSelfManagedProvider', () => {
  it('reports "on" while the agent is connected and "unknown" otherwise', async () => {
    let connected = true;
    const provider = createSelfManagedProvider(() => connected);

    expect(provider.kind).toBe('self');
    expect(await provider.status()).toBe('on');

    connected = false;
    expect(await provider.status()).toBe('unknown');
  });

  it('treats power on/off as no-ops', async () => {
    const provider = createSelfManagedProvider(() => false);
    await expect(provider.powerOn()).resolves.toBeUndefined();
    await expect(provider.powerOff()).resolves.toBeUndefined();
  });
});
