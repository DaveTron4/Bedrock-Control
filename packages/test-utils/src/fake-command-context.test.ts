import { describe, expect, it } from 'vitest';
import { createFakeCommandContext } from './fake-command-context.js';

describe('createFakeCommandContext', () => {
  it('has sensible defaults', () => {
    const ctx = createFakeCommandContext();
    expect(ctx).toMatchObject({ guildId: 'guild-1', userId: 'user-1', subcommand: null });
    expect(ctx.member).toEqual({ roleIds: [], hasManageGuild: false });
    expect(ctx.last).toBeUndefined();
    expect(ctx.lastText()).toBe('');
  });

  it('returns options only with the right type', () => {
    const ctx = createFakeCommandContext({ options: { name: 'Steve', count: 3, on: true } });
    expect(ctx.options.getString('name')).toBe('Steve');
    expect(ctx.options.getString('count')).toBeNull();
    expect(ctx.options.getInteger('count')).toBe(3);
    expect(ctx.options.getBoolean('on')).toBe(true);
    expect(ctx.options.getRoleId('missing')).toBeNull();
    expect(ctx.options.getChannelId('name')).toBe('Steve');
  });

  it('records responses, follow-ups and confirmations', async () => {
    const ctx = createFakeCommandContext({ confirm: false });
    await ctx.defer({ ephemeral: true });
    expect(ctx.deferred).toEqual({ ephemeral: true });
    expect(await ctx.confirm({ content: 'Sure?', confirmLabel: 'Yes' })).toBe(false);
    await ctx.respond({
      content: 'Hello',
      embeds: [
        {
          title: 'T',
          description: 'D',
          fields: [{ name: 'F', value: 'V' }],
          footer: { text: 'Foot' },
        },
      ],
    });
    await ctx.followUp({ content: 'More' });
    expect(ctx.lastText()).toBe('Hello\nT\nD\nFoot\nF\nV');
    expect(ctx.allText()).toContain('Sure?');
    expect(ctx.allText()).toContain('More');
  });
});
