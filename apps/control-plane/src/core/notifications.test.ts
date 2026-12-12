import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { createEventHandler, type Notifier } from './notifications.js';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(async () => {
  await h.close();
});

describe('createEventHandler', () => {
  it('posts events to the notification channel', async () => {
    const send = vi.fn<Notifier['send']>(() => Promise.resolve());
    const handle = createEventHandler(h.repo, { send });
    const { hostId } = await h.pairAgent();
    const event = { type: 'event', id: 'e', kind: 'crashed', message: 'It broke' } as const;

    expect(await handle(hostId, event)).toBe(false);
    await h.repo.setNotificationChannel(GUILD, 'chan-1');
    expect(await handle(hostId, event)).toBe(true);
    expect(send).toHaveBeenCalledWith('chan-1', '⚠️ It broke');
    expect(await handle('00000000-0000-4000-8000-000000000000', event)).toBe(false);
  });
});
