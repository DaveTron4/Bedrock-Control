import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { createEventHandler, formatEventText, type Notifier } from './notifications.js';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(async () => {
  await h.close();
});

const event = (message: string) => ({ type: 'event', id: 'e', kind: 'crashed', message }) as const;

describe('createEventHandler', () => {
  it('posts events to the notification channel', async () => {
    const notify = vi.fn<Notifier['notify']>(() => Promise.resolve());
    const handle = createEventHandler(h.repo, { notify });
    const { hostId } = await h.pairAgent();

    expect(await handle(hostId, event('It broke'))).toBe(false);
    await h.repo.setNotificationChannel(GUILD, 'chan-1');
    expect(await handle(hostId, event('It broke'))).toBe(true);
    expect(notify).toHaveBeenCalledWith('chan-1', '⚠️ It broke');
    expect(await handle('00000000-0000-4000-8000-000000000000', event('x'))).toBe(false);
  });
});

describe('formatEventText', () => {
  it('neutralises mentions and markdown from the agent', () => {
    const text = formatEventText(event('@everyone <@123> **bold** [link](http://x)'));
    expect(text).not.toContain('@everyone');
    expect(text).not.toContain('<@123>');
    expect(text).toContain('\\*\\*bold\\*\\*');
    expect(text).toContain('\\[link\\]\\(http://x\\)');
  });

  it('caps the length', () => {
    expect(formatEventText(event('a'.repeat(5000))).length).toBeLessThan(1510);
  });
});
